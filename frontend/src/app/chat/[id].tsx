import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "../../context/AuthContext";
import {
  ApiError,
  fetchMessages,
  markConversationRead,
  reportChatMessage,
  sendChatMessage,
} from "../../services/api";
import {
  decryptDirectMessagePayload,
  encryptDirectMessagePayload,
  getLocalPrivateKey,
  getOrFetchPeerPublicKey,
  prepareSingleMessageReportDisclosure,
} from "../../services/chatCrypto";
import {
  getCachedConversations,
  getCachedMessages,
  upsertMessages,
} from "../../services/chatDb";
import { chatSocket } from "../../services/chatSocket";
import type { ChatMessage, ConversationType } from "../../types/chat";

export default function ChatThreadScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const params = useLocalSearchParams<{
    id: string;
    title?: string;
    type?: string;
    is_e2ee?: string;
    my_role?: string;
    peer_id?: string;
    peer_name?: string;
  }>();

  const conversationId = String(params.id || "");
  const [title, setTitle] = useState(
    params.peer_name || params.title || "Conversation"
  );
  const [convType, setConvType] = useState<ConversationType>(
    (params.type as ConversationType) || "group"
  );
  const [isE2ee, setIsE2ee] = useState(params.is_e2ee === "1");
  const [myRole, setMyRole] = useState(params.my_role || "member");
  const [peerId, setPeerId] = useState(params.peer_id || "");

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingInitial, setLoadingInitial] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);

  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  const [typingName, setTypingName] = useState<string | null>(null);
  const typingClearTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Reply & Report states
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [actionMsg, setActionMsg] = useState<ChatMessage | null>(null);
  const [reportTarget, setReportTarget] = useState<ChatMessage | null>(null);
  const [reportReason, setReportReason] = useState("");
  const [reportSubmitting, setReportSubmitting] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);

  const isFacultyOrAdmin =
    user?.role === "staff" ||
    user?.role === "head" ||
    user?.role === "admin" ||
    user?.role === "super_admin";

  const isBroadcastReadOnly =
    convType === "broadcast" &&
    myRole !== "poster" &&
    myRole !== "admin" &&
    !isFacultyOrAdmin;

  // Hydrate conversation metadata from SQLite cache if opened directly
  useEffect(() => {
    if (!conversationId) return;
    void (async () => {
      const [cachedGroups, cachedDms] = await Promise.all([
        getCachedConversations("groups"),
        getCachedConversations("dms"),
      ]);
      const match = [...cachedGroups, ...cachedDms].find(
        (c) => c.id === conversationId
      );
      if (match) {
        setTitle(match.peer?.full_name || match.title || "Conversation");
        setConvType(match.type);
        setIsE2ee(match.is_e2ee);
        setMyRole(match.my_role);
        if (match.peer?.id) setPeerId(match.peer.id);
      }
    })();
  }, [conversationId]);

  const decryptMessageBatch = useCallback(
    async (
      rawList: ChatMessage[],
      e2eeFlag: boolean,
      targetPeerId: string
    ): Promise<ChatMessage[]> => {
      if (!e2eeFlag || !user || !targetPeerId) return rawList;
      const myPriv = await getLocalPrivateKey(user.id);
      if (!myPriv) return rawList;
      const peerPub = await getOrFetchPeerPublicKey(targetPeerId);
      if (!peerPub) return rawList;

      return rawList.map((msg) => {
        if (!msg.is_e2ee || msg.body !== null) return msg;
        const res = decryptDirectMessagePayload({
          message: msg,
          peerPublicKeyB64: peerPub,
          myPrivateKey: myPriv,
        });
        return res ? { ...msg, body: res.plaintext } : msg;
      });
    },
    [user]
  );

  const mergeMessagesDesc = useCallback(
    (existing: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] => {
      const map = new Map<string, ChatMessage>();
      for (const m of existing) map.set(m.id, m);
      for (const m of incoming) {
        const prev = map.get(m.id);
        map.set(m.id, {
          ...m,
          body: m.body ?? prev?.body ?? null,
        });
      }
      return Array.from(map.values()).sort((a, b) =>
        a.created_at < b.created_at ? 1 : -1
      );
    },
    []
  );

  // Instant SQLite load + network sync
  useEffect(() => {
    if (!conversationId) return;
    let active = true;

    void (async () => {
      const cached = await getCachedMessages(conversationId, 50);
      if (active && cached.length > 0) {
        const decryptedCached = await decryptMessageBatch(
          cached,
          isE2ee,
          peerId
        );
        setMessages(decryptedCached);
        setLoadingInitial(false);
      }

      try {
        const res = await fetchMessages(conversationId, null, 50);
        if (!active) return;
        const decrypted = await decryptMessageBatch(
          res.messages,
          isE2ee,
          peerId
        );
        await upsertMessages(decrypted);
        setMessages((prev) => mergeMessagesDesc(prev, decrypted));
        setNextCursor(res.next_cursor);
        void markConversationRead(conversationId).catch(() => {});
      } catch (err) {
        if (active) {
          setErrorBanner(
            err instanceof Error ? err.message : "Unable to load messages."
          );
        }
      } finally {
        if (active) setLoadingInitial(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [
    conversationId,
    isE2ee,
    peerId,
    decryptMessageBatch,
    mergeMessagesDesc,
  ]);

  // Live WebSocket subscription
  useEffect(() => {
    if (!conversationId) return;
    chatSocket.joinConversation(conversationId);

    const unsub = chatSocket.subscribe((event) => {
      if (event.conversation_id !== conversationId) return;

      if (event.type === "typing") {
        if (event.user_id !== user?.id) {
          setTypingName(event.full_name || "Someone");
          if (typingClearTimer.current) {
            clearTimeout(typingClearTimer.current);
          }
          typingClearTimer.current = setTimeout(() => {
            setTypingName(null);
          }, 3500);
        }
        return;
      }

      if (event.type === "new_message") {
        void (async () => {
          const [decrypted] = await decryptMessageBatch(
            [event.message],
            isE2ee,
            peerId
          );
          await upsertMessages([decrypted]);
          setMessages((prev) => mergeMessagesDesc(prev, [decrypted]));
          if (decrypted.sender_id !== user?.id) {
            void markConversationRead(conversationId).catch(() => {});
          }
        })();
      }
    });

    return () => {
      unsub();
      if (typingClearTimer.current) {
        clearTimeout(typingClearTimer.current);
      }
    };
  }, [
    conversationId,
    user?.id,
    isE2ee,
    peerId,
    decryptMessageBatch,
    mergeMessagesDesc,
  ]);

  useEffect(() => {
    if (!statusBanner) return;
    const t = setTimeout(() => setStatusBanner(null), 3000);
    return () => clearTimeout(t);
  }, [statusBanner]);

  const handleLoadOlder = async () => {
    if (!nextCursor || loadingOlder || !conversationId) return;
    setLoadingOlder(true);
    try {
      const res = await fetchMessages(conversationId, nextCursor, 50);
      const decrypted = await decryptMessageBatch(
        res.messages,
        isE2ee,
        peerId
      );
      await upsertMessages(decrypted);
      setMessages((prev) => mergeMessagesDesc(prev, decrypted));
      setNextCursor(res.next_cursor);
    } catch {
      // Ignore transient pagination error
    } finally {
      setLoadingOlder(false);
    }
  };

  const handleDraftChange = (text: string) => {
    setDraft(text);
    if (text.trim().length > 0 && !isBroadcastReadOnly) {
      chatSocket.sendTyping(conversationId);
    }
  };

  const handleSend = async () => {
    const trimmed = draft.trim();
    if (!trimmed || sending || !user || !conversationId) return;

    setErrorBanner(null);
    setSending(true);

    try {
      let sent: ChatMessage;
      if (isE2ee) {
        const myPriv = await getLocalPrivateKey(user.id);
        if (!myPriv) {
          setErrorBanner(
            "Unlock your E2EE DM key from the Messages tab before sending."
          );
          return;
        }
        const peerPub = peerId
          ? await getOrFetchPeerPublicKey(peerId)
          : null;
        if (!peerPub) {
          setErrorBanner(
            "Recipient has not enabled E2EE keys yet. Ask them to open Direct Messages first."
          );
          return;
        }

        const encrypted = encryptDirectMessagePayload({
          plaintext: trimmed,
          conversationId,
          senderId: user.id,
          peerPublicKeyB64: peerPub,
          myPrivateKey: myPriv,
        });
        const serverMsg = await sendChatMessage(conversationId, {
          ...encrypted,
          reply_to_id: replyTo?.id ?? null,
        });
        sent = { ...serverMsg, body: trimmed };
      } else {
        sent = await sendChatMessage(conversationId, {
          plaintext: trimmed,
          reply_to_id: replyTo?.id ?? null,
        });
      }

      await upsertMessages([sent]);
      setMessages((prev) => mergeMessagesDesc(prev, [sent]));
      setDraft("");
      setReplyTo(null);
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorBanner(err.message);
      } else if (err instanceof Error) {
        setErrorBanner(err.message);
      } else {
        setErrorBanner("Failed to send message.");
      }
    } finally {
      setSending(false);
    }
  };

  const handleSubmitReport = async () => {
    if (!reportTarget || !user) return;
    const reason = reportReason.trim();
    if (!reason) {
      setReportError("Please provide a reason for reporting this message.");
      return;
    }

    setReportError(null);
    setReportSubmitting(true);
    try {
      if (reportTarget.is_e2ee) {
        const myPriv = await getLocalPrivateKey(user.id);
        const peerPub = peerId
          ? await getOrFetchPeerPublicKey(peerId)
          : null;
        if (!myPriv || !peerPub) {
          setReportError(
            "Unable to verify message key on this device. Unlock DMs first."
          );
          return;
        }
        const disclosure = prepareSingleMessageReportDisclosure({
          message: reportTarget,
          peerPublicKeyB64: peerPub,
          myPrivateKey: myPriv,
        });
        if (!disclosure) {
          setReportError("Could not decrypt this message for verification.");
          return;
        }
        await reportChatMessage({
          message_id: reportTarget.id,
          reason,
          revealed_plaintext: disclosure.revealed_plaintext,
          reveal_key_b64: disclosure.reveal_key_b64,
        });
      } else {
        await reportChatMessage({
          message_id: reportTarget.id,
          reason,
        });
      }

      setReportTarget(null);
      setReportReason("");
      setStatusBanner("Report submitted for moderation review");
    } catch (err) {
      setReportError(
        err instanceof Error ? err.message : "Failed to submit report."
      );
    } finally {
      setReportSubmitting(false);
    }
  };

  const messagesById = useMemo(() => {
    const map = new Map<string, ChatMessage>();
    for (const m of messages) map.set(m.id, m);
    return map;
  }, [messages]);

  const formatMsgTime = (iso: string) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  };

  const renderMessageItem = ({ item }: { item: ChatMessage }) => {
    const isMine = item.sender_id === user?.id;
    const parentMsg = item.reply_to_id
      ? messagesById.get(item.reply_to_id)
      : undefined;

    const displayText =
      item.body !== null
        ? item.body
        : item.is_e2ee
          ? "Encrypted message (unlock DMs to read)"
          : "";

    return (
      <Pressable
        onLongPress={() => setActionMsg(item)}
        delayLongPress={250}
        style={[
          styles.bubbleRow,
          isMine ? styles.bubbleRowMine : styles.bubbleRowOther,
        ]}
      >
        <View
          style={[
            styles.bubble,
            isMine ? styles.bubbleMine : styles.bubbleOther,
          ]}
        >
          {parentMsg && (
            <View style={styles.replyQuote}>
              <Text style={styles.replyQuoteLabel}>
                {parentMsg.sender_id === user?.id ? "You" : "Reply"}
              </Text>
              <Text style={styles.replyQuoteText} numberOfLines={1}>
                {parentMsg.body || "Encrypted message"}
              </Text>
            </View>
          )}

          <Text
            style={[
              styles.bubbleText,
              isMine && styles.bubbleTextMine,
              item.body === null && item.is_e2ee && styles.encryptedPlaceholder,
            ]}
          >
            {displayText}
          </Text>

          <View style={styles.bubbleMetaRow}>
            {item.is_e2ee && (
              <Ionicons
                name="lock-closed"
                size={10}
                color={isMine ? "#BAE6FD" : "#64748B"}
              />
            )}
            <Text
              style={[
                styles.bubbleTime,
                isMine && styles.bubbleTimeMine,
              ]}
            >
              {formatMsgTime(item.created_at)}
            </Text>
          </View>
        </View>
      </Pressable>
    );
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      {/* Thread Header */}
      <View style={styles.header}>
        <Pressable
          style={styles.backButton}
          onPress={() => router.back()}
          hitSlop={8}
        >
          <Ionicons name="arrow-back" size={20} color="#F8FAFC" />
        </Pressable>

        <View style={styles.headerCenter}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            {title}
          </Text>
          <View style={styles.headerSubRow}>
            {isE2ee && (
              <Ionicons name="shield-checkmark" size={12} color="#10B981" />
            )}
            <Text style={styles.headerSubtitle}>
              {isE2ee
                ? "End-to-End Encrypted"
                : convType === "broadcast"
                  ? "Broadcast Channel"
                  : "Group Chat"}
            </Text>
          </View>
        </View>

        <View style={{ width: 36 }} />
      </View>

      {errorBanner && (
        <View style={styles.errorBanner}>
          <Ionicons name="alert-circle" size={16} color="#EF4444" />
          <Text style={styles.errorBannerText}>{errorBanner}</Text>
          <Pressable onPress={() => setErrorBanner(null)} hitSlop={8}>
            <Ionicons name="close" size={16} color="#94A3B8" />
          </Pressable>
        </View>
      )}

      {statusBanner && (
        <View style={styles.statusBanner}>
          <Ionicons name="checkmark-circle" size={16} color="#10B981" />
          <Text style={styles.statusBannerText}>{statusBanner}</Text>
        </View>
      )}

      <KeyboardAvoidingView
        style={styles.flexOne}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        {loadingInitial && messages.length === 0 ? (
          <View style={styles.centeredBox}>
            <ActivityIndicator size="small" color="#38BDF8" />
            <Text style={styles.loadingText}>Loading conversation...</Text>
          </View>
        ) : (
          <FlatList
            data={messages}
            keyExtractor={(item) => item.id}
            renderItem={renderMessageItem}
            inverted
            contentContainerStyle={styles.listContent}
            onEndReached={handleLoadOlder}
            onEndReachedThreshold={0.25}
            ListFooterComponent={
              loadingOlder ? (
                <ActivityIndicator
                  size="small"
                  color="#38BDF8"
                  style={{ marginVertical: 12 }}
                />
              ) : undefined
            }
            ListEmptyComponent={
              <View style={styles.emptyThread}>
                <Ionicons
                  name={isE2ee ? "lock-closed-outline" : "chatbubbles-outline"}
                  size={30}
                  color="#64748B"
                />
                <Text style={styles.emptyThreadText}>
                  {isE2ee
                    ? "Messages here are end-to-end encrypted."
                    : "No messages yet. Start the conversation!"}
                </Text>
              </View>
            }
          />
        )}

        {typingName && (
          <View style={styles.typingBar}>
            <Text style={styles.typingText}>{typingName} is typing...</Text>
          </View>
        )}

        {replyTo && (
          <View style={styles.replyPreviewBar}>
            <View style={styles.replyPreviewContent}>
              <Text style={styles.replyPreviewTitle}>
                Replying to {replyTo.sender_id === user?.id ? "yourself" : "message"}
              </Text>
              <Text style={styles.replyPreviewBody} numberOfLines={1}>
                {replyTo.body || "Encrypted message"}
              </Text>
            </View>
            <Pressable onPress={() => setReplyTo(null)} hitSlop={8}>
              <Ionicons name="close-circle" size={18} color="#94A3B8" />
            </Pressable>
          </View>
        )}

        {isBroadcastReadOnly ? (
          <View style={styles.readOnlyBar}>
            <Ionicons name="megaphone-outline" size={16} color="#F59E0B" />
            <Text style={styles.readOnlyText}>
              Only faculty & admins can post in this broadcast
            </Text>
          </View>
        ) : (
          <View style={styles.composerRow}>
            <TextInput
              style={styles.composerInput}
              placeholder={
                isE2ee ? "Encrypted message..." : "Write a message..."
              }
              placeholderTextColor="#64748B"
              value={draft}
              onChangeText={handleDraftChange}
              multiline
              maxLength={4000}
            />
            <Pressable
              style={({ pressed }) => [
                styles.sendButton,
                (!draft.trim() || sending) && styles.sendButtonDisabled,
                pressed && styles.pressed,
              ]}
              onPress={handleSend}
              disabled={!draft.trim() || sending}
            >
              {sending ? (
                <ActivityIndicator size="small" color="#0A0F1D" />
              ) : (
                <Ionicons name="send" size={18} color="#0A0F1D" />
              )}
            </Pressable>
          </View>
        )}
      </KeyboardAvoidingView>

      {/* Long-Press Action Sheet Modal */}
      <Modal
        visible={actionMsg !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setActionMsg(null)}
      >
        <Pressable
          style={styles.sheetOverlay}
          onPress={() => setActionMsg(null)}
        >
          <View style={styles.sheetCard}>
            <Pressable
              style={styles.sheetAction}
              onPress={() => {
                setReplyTo(actionMsg);
                setActionMsg(null);
              }}
            >
              <Ionicons name="return-up-back" size={19} color="#38BDF8" />
              <Text style={styles.sheetActionText}>Reply</Text>
            </Pressable>

            <View style={styles.sheetDivider} />

            <Pressable
              style={styles.sheetAction}
              onPress={() => {
                setReportTarget(actionMsg);
                setReportReason("");
                setReportError(null);
                setActionMsg(null);
              }}
            >
              <Ionicons name="flag-outline" size={19} color="#EF4444" />
              <Text style={[styles.sheetActionText, { color: "#EF4444" }]}>
                Report Message
              </Text>
            </Pressable>
          </View>
        </Pressable>
      </Modal>

      {/* Report Reason Modal */}
      <Modal
        visible={reportTarget !== null}
        transparent
        animationType="slide"
        onRequestClose={() => setReportTarget(null)}
      >
        <View style={styles.sheetOverlay}>
          <View style={styles.reportCard}>
            <Text style={styles.reportTitle}>Report Message</Text>
            <Text style={styles.reportSubtitle}>
              {reportTarget?.is_e2ee
                ? "Only this specific message and its franking proof will be shared with campus moderation."
                : "This message excerpt will be submitted to campus moderation."}
            </Text>

            {reportError && (
              <View style={styles.errorBanner}>
                <Ionicons name="alert-circle" size={16} color="#EF4444" />
                <Text style={styles.errorBannerText}>{reportError}</Text>
              </View>
            )}

            <TextInput
              style={styles.reportInput}
              placeholder="Describe the issue (e.g. harassment, spam, impersonation)..."
              placeholderTextColor="#64748B"
              value={reportReason}
              onChangeText={setReportReason}
              multiline
              maxLength={1000}
            />

            <View style={styles.reportActions}>
              <Pressable
                style={styles.reportCancelBtn}
                onPress={() => setReportTarget(null)}
              >
                <Text style={styles.reportCancelText}>Cancel</Text>
              </Pressable>
              <Pressable
                style={[
                  styles.reportSubmitBtn,
                  reportSubmitting && styles.sendButtonDisabled,
                ]}
                onPress={handleSubmitReport}
                disabled={reportSubmitting}
              >
                {reportSubmitting ? (
                  <ActivityIndicator size="small" color="#F8FAFC" />
                ) : (
                  <Text style={styles.reportSubmitText}>Submit Report</Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: "#0A0F1D",
  },
  flexOne: {
    flex: 1,
  },
  pressed: {
    opacity: 0.8,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#1E293B",
  },
  backButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "#111827",
    borderWidth: 1,
    borderColor: "#1E293B",
    alignItems: "center",
    justifyContent: "center",
  },
  headerCenter: {
    flex: 1,
    alignItems: "center",
    paddingHorizontal: 10,
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: "700",
    color: "#F8FAFC",
  },
  headerSubRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 2,
  },
  headerSubtitle: {
    fontSize: 11,
    color: "#94A3B8",
    fontWeight: "500",
  },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "rgba(239, 68, 68, 0.12)",
    borderBottomWidth: 1,
    borderBottomColor: "rgba(239, 68, 68, 0.3)",
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  errorBannerText: {
    flex: 1,
    fontSize: 12,
    color: "#FCA5A5",
  },
  statusBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "rgba(16, 185, 129, 0.12)",
    borderBottomWidth: 1,
    borderBottomColor: "rgba(16, 185, 129, 0.3)",
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  statusBannerText: {
    flex: 1,
    fontSize: 12,
    fontWeight: "600",
    color: "#10B981",
  },
  centeredBox: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  loadingText: {
    fontSize: 13,
    color: "#94A3B8",
  },
  listContent: {
    paddingHorizontal: 14,
    paddingVertical: 14,
    gap: 8,
  },
  emptyThread: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 60,
    gap: 10,
    transform: [{ scaleY: -1 }],
  },
  emptyThreadText: {
    fontSize: 13,
    color: "#64748B",
    textAlign: "center",
  },
  bubbleRow: {
    flexDirection: "row",
    marginVertical: 2,
  },
  bubbleRowMine: {
    justifyContent: "flex-end",
  },
  bubbleRowOther: {
    justifyContent: "flex-start",
  },
  bubble: {
    maxWidth: "80%",
    borderRadius: 16,
    paddingHorizontal: 13,
    paddingVertical: 9,
  },
  bubbleMine: {
    backgroundColor: "#0284C7",
    borderBottomRightRadius: 4,
  },
  bubbleOther: {
    backgroundColor: "#111827",
    borderWidth: 1,
    borderColor: "#1E293B",
    borderBottomLeftRadius: 4,
  },
  replyQuote: {
    borderLeftWidth: 2,
    borderLeftColor: "#38BDF8",
    paddingLeft: 8,
    marginBottom: 6,
    opacity: 0.9,
  },
  replyQuoteLabel: {
    fontSize: 10,
    fontWeight: "700",
    color: "#BAE6FD",
  },
  replyQuoteText: {
    fontSize: 11,
    color: "#E2E8F0",
  },
  bubbleText: {
    fontSize: 14,
    color: "#F1F5F9",
    lineHeight: 20,
  },
  bubbleTextMine: {
    color: "#FFFFFF",
  },
  encryptedPlaceholder: {
    fontStyle: "italic",
    color: "#94A3B8",
  },
  bubbleMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 4,
    marginTop: 4,
  },
  bubbleTime: {
    fontSize: 10,
    color: "#64748B",
  },
  bubbleTimeMine: {
    color: "#BAE6FD",
  },
  typingBar: {
    paddingHorizontal: 16,
    paddingVertical: 4,
  },
  typingText: {
    fontSize: 12,
    color: "#38BDF8",
    fontStyle: "italic",
  },
  replyPreviewBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#111827",
    borderTopWidth: 1,
    borderTopColor: "#1E293B",
    paddingHorizontal: 14,
    paddingVertical: 8,
    gap: 10,
  },
  replyPreviewContent: {
    flex: 1,
    borderLeftWidth: 2,
    borderLeftColor: "#38BDF8",
    paddingLeft: 8,
  },
  replyPreviewTitle: {
    fontSize: 11,
    fontWeight: "600",
    color: "#38BDF8",
  },
  replyPreviewBody: {
    fontSize: 12,
    color: "#CBD5E1",
  },
  readOnlyBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "#111827",
    borderTopWidth: 1,
    borderTopColor: "#1E293B",
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  readOnlyText: {
    fontSize: 13,
    color: "#FDE68A",
    fontWeight: "500",
  },
  composerRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: "#1E293B",
    backgroundColor: "#0A0F1D",
  },
  composerInput: {
    flex: 1,
    backgroundColor: "#111827",
    borderWidth: 1,
    borderColor: "#1E293B",
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14,
    color: "#F8FAFC",
    maxHeight: 110,
  },
  sendButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: "#38BDF8",
    alignItems: "center",
    justifyContent: "center",
  },
  sendButtonDisabled: {
    opacity: 0.45,
  },
  sheetOverlay: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.6)",
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
  },
  sheetCard: {
    width: "100%",
    maxWidth: 340,
    backgroundColor: "#111827",
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "#1E293B",
    overflow: "hidden",
  },
  sheetAction: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 18,
    paddingVertical: 16,
  },
  sheetActionText: {
    fontSize: 15,
    fontWeight: "600",
    color: "#F8FAFC",
  },
  sheetDivider: {
    height: 1,
    backgroundColor: "#1E293B",
  },
  reportCard: {
    width: "100%",
    maxWidth: 400,
    backgroundColor: "#111827",
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "#1E293B",
    padding: 18,
    gap: 12,
  },
  reportTitle: {
    fontSize: 17,
    fontWeight: "700",
    color: "#F8FAFC",
  },
  reportSubtitle: {
    fontSize: 12,
    color: "#94A3B8",
    lineHeight: 18,
  },
  reportInput: {
    backgroundColor: "#0A0F1D",
    borderWidth: 1,
    borderColor: "#1E293B",
    borderRadius: 12,
    padding: 12,
    minHeight: 84,
    textAlignVertical: "top",
    color: "#F8FAFC",
    fontSize: 14,
  },
  reportActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 10,
    marginTop: 4,
  },
  reportCancelBtn: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
  },
  reportCancelText: {
    fontSize: 13,
    fontWeight: "600",
    color: "#94A3B8",
  },
  reportSubmitBtn: {
    backgroundColor: "#EF4444",
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 10,
    minWidth: 112,
    alignItems: "center",
  },
  reportSubmitText: {
    fontSize: 13,
    fontWeight: "700",
    color: "#FFFFFF",
  },
});
