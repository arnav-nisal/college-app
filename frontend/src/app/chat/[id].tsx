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
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import ReanimatedSwipeable, {
  type SwipeableMethods,
} from "react-native-gesture-handler/ReanimatedSwipeable";
import ConversationInfoModal from "../../components/ConversationInfoModal";
import { useAuth } from "../../context/AuthContext";
import { CardElevation, Colors, Radii } from "../../constants/theme";
import {
  ApiError,
  deleteChatMessage,
  fetchConversations,
  fetchMessages,
  markConversationRead,
  reportChatMessage,
  sendChatMessage,
  toggleMessageReaction,
} from "../../services/api";
import {
  clearCachedDecryptedTextForMessage,
  decryptMessageWithCache,
  encryptDirectMessagePayload,
  getCachedDecryptedText,
  getLocalPrivateKey,
  getOrFetchPeerPublicKey,
  prepareSingleMessageReportDisclosure,
  setCachedDecryptedText,
} from "../../services/chatCrypto";
import {
  deleteCachedMessage,
  getCachedConversations,
  getCachedMessages,
  markCachedMessageDeleted,
  removeCachedConversation,
  updateCachedMessageReactions,
  updatePeerDmStatusInCache,
  upsertMessages,
} from "../../services/chatDb";
import { setActiveConversationId } from "../../services/chatPush";
import { chatSocket } from "../../services/chatSocket";
import type {
  ChatMessage,
  ConversationType,
  ReactionSummary,
} from "../../types/chat";

const QUICK_REACTIONS = ["👍", "❤️", "🙏", "😂", "😮"] as const;

function formatMsgTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function getDateDayKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function formatDateDivider(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const msgStart = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const diffDays = Math.round(
    (todayStart.getTime() - msgStart.getTime()) / (24 * 60 * 60 * 1000)
  );
  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  if (d.getFullYear() === now.getFullYear()) {
    return d.toLocaleDateString([], { month: "short", day: "numeric" });
  }
  return d.toLocaleDateString([], {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export type DeliveryStatus = "sending" | "sent" | "delivered" | "read";

interface MessageBubbleProps {
  item: ChatMessage;
  isMine: boolean;
  parentBody: string | null;
  parentIsMine: boolean;
  hasParent: boolean;
  swipeEnabled: boolean;
  deliveryStatus?: DeliveryStatus | null;
  dateLabel?: string | null;
  onLongPress: (msg: ChatMessage) => void;
  onSwipeReply: (msg: ChatMessage) => void;
  onToggleReaction: (messageId: string, emoji: string) => void;
}

const MessageBubble = React.memo(function MessageBubble({
  item,
  isMine,
  parentBody,
  parentIsMine,
  hasParent,
  swipeEnabled,
  deliveryStatus,
  dateLabel,
  onLongPress,
  onSwipeReply,
  onToggleReaction,
}: MessageBubbleProps) {
  const swipeableRef = useRef<SwipeableMethods | null>(null);
  const isDeleted = Boolean(item.deleted_at);

  const displayText = isDeleted
    ? "This message was deleted"
    : item.body !== null
      ? item.body
      : item.is_e2ee
        ? "Encrypted message (unlock DMs to read)"
        : "";

  const renderLeftActions = useCallback(
    () => (
      <View style={styles.swipeReplyAction}>
        <View style={styles.swipeReplyBadge}>
          <Ionicons name="return-up-back" size={16} color="#38BDF8" />
        </View>
      </View>
    ),
    []
  );

  const handleSwipeWillOpen = useCallback(
    (direction: "left" | "right") => {
      if (direction === "right") {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(
          () => {}
        );
        onSwipeReply(item);
      }
      swipeableRef.current?.close();
    },
    [item, onSwipeReply]
  );

  const reactions = !isDeleted && item.reactions ? item.reactions : [];

  const bubbleContent = (
    <Pressable
      onLongPress={() => {
        if (!isDeleted) onLongPress(item);
      }}
      delayLongPress={250}
      style={[
        styles.bubbleRow,
        isMine ? styles.bubbleRowMine : styles.bubbleRowOther,
      ]}
    >
      <View
        style={[
          styles.bubbleStack,
          isMine ? styles.bubbleStackMine : styles.bubbleStackOther,
        ]}
      >
        <View
          style={[
            styles.bubble,
            isMine ? styles.bubbleMine : styles.bubbleOther,
            isDeleted && styles.bubbleDeleted,
          ]}
        >
          {!isDeleted && hasParent && (
            <View style={styles.replyQuote}>
              <Text style={styles.replyQuoteLabel}>
                {parentIsMine ? "You" : "Reply"}
              </Text>
              <Text style={styles.replyQuoteText} numberOfLines={1}>
                {parentBody || "Encrypted message"}
              </Text>
            </View>
          )}

          <Text
            style={[
              styles.bubbleText,
              isMine && styles.bubbleTextMine,
              item.body === null && item.is_e2ee && styles.encryptedPlaceholder,
              isDeleted && styles.deletedMessageText,
            ]}
          >
            {displayText}
          </Text>

          <View style={styles.bubbleMetaRow}>
            {!isDeleted && item.is_e2ee && (
              <Ionicons
                name="lock-closed"
                size={10}
                color={isMine ? "#BAE6FD" : "#64748B"}
              />
            )}
            <Text style={[styles.bubbleTime, isMine && styles.bubbleTimeMine]}>
              {formatMsgTime(item.created_at)}
            </Text>
            {isMine && !isDeleted && deliveryStatus && (
              <Ionicons
                name={
                  deliveryStatus === "sending"
                    ? "time-outline"
                    : deliveryStatus === "sent"
                      ? "checkmark"
                      : "checkmark-done"
                }
                size={13}
                color={deliveryStatus === "read" ? "#38BDF8" : "#94A3B8"}
              />
            )}
          </View>
        </View>

        {reactions.length > 0 && (
          <View
            style={[
              styles.reactionsRow,
              isMine ? styles.reactionsRowMine : styles.reactionsRowOther,
            ]}
          >
            {reactions.map((r) => (
              <Pressable
                key={r.emoji}
                style={[
                  styles.reactionChip,
                  r.reacted_by_me && styles.reactionChipActive,
                ]}
                onPress={() => onToggleReaction(item.id, r.emoji)}
                hitSlop={4}
              >
                <Text style={styles.reactionEmoji}>{r.emoji}</Text>
                <Text
                  style={[
                    styles.reactionCount,
                    r.reacted_by_me && styles.reactionCountActive,
                  ]}
                >
                  {r.count}
                </Text>
              </Pressable>
            ))}
          </View>
        )}
      </View>
    </Pressable>
  );

  const rowWithSwipe =
    !swipeEnabled || isDeleted ? (
      bubbleContent
    ) : (
      <ReanimatedSwipeable
        ref={swipeableRef}
        friction={2}
        leftThreshold={44}
        overshootLeft={false}
        renderLeftActions={renderLeftActions}
        onSwipeableWillOpen={handleSwipeWillOpen}
      >
        {bubbleContent}
      </ReanimatedSwipeable>
    );

  if (!dateLabel) {
    return rowWithSwipe;
  }

  return (
    <View>
      <View style={styles.dateDividerWrap}>
        <View style={styles.dateDividerLine} />
        <View style={styles.dateDividerPill}>
          <Text style={styles.dateDividerText}>{dateLabel}</Text>
        </View>
        <View style={styles.dateDividerLine} />
      </View>
      {rowWithSwipe}
    </View>
  );
});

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
    peer_role?: string;
    peer_account_type?: string;
    peer_dm_enabled?: string;
    peer_is_online?: string;
    peer_last_read_at?: string;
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
  const [peerAccountType, setPeerAccountType] = useState<
    "student" | "faculty" | null
  >(
    params.peer_account_type === "faculty"
      ? "faculty"
      : params.peer_account_type === "student"
        ? "student"
        : params.peer_role && params.peer_role !== "student"
          ? "faculty"
          : null
  );
  const [peerDmEnabled, setPeerDmEnabled] = useState<boolean>(
    params.peer_dm_enabled !== "0"
  );
  const [peerIsOnline, setPeerIsOnline] = useState<boolean>(
    params.peer_is_online === "1"
  );
  const [peerLastReadAt, setPeerLastReadAt] = useState<string | null>(
    params.peer_last_read_at || null
  );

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
  const composerInputRef = useRef<React.ComponentRef<typeof TextInput> | null>(
    null
  );

  // Reply, Delete & Report states
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [actionMsg, setActionMsg] = useState<ChatMessage | null>(null);
  const [deletingAction, setDeletingAction] = useState(false);
  const [reportTarget, setReportTarget] = useState<ChatMessage | null>(null);
  const [reportReason, setReportReason] = useState("");
  const [reportSubmitting, setReportSubmitting] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);
  const [isMuted, setIsMuted] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [infoRefreshTick, setInfoRefreshTick] = useState(0);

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

  const isStudentDmDisabled =
    user?.account_type === "student" &&
    convType === "dm" &&
    peerAccountType === "faculty" &&
    peerDmEnabled === false;

  // Hydrate conversation metadata from SQLite cache & sync peer DM state if needed
  useEffect(() => {
    if (!conversationId) return;
    let active = true;
    void (async () => {
      const [cachedGroups, cachedDms] = await Promise.all([
        getCachedConversations("groups"),
        getCachedConversations("dms"),
      ]);
      if (!active) return;
      const match = [...cachedGroups, ...cachedDms].find(
        (c) => c.id === conversationId
      );
      if (match) {
        setTitle(match.peer?.full_name || match.title || "Conversation");
        setConvType(match.type);
        setIsE2ee(match.is_e2ee);
        setMyRole(match.my_role);
        setIsMuted(Boolean(match.is_muted));
        if (match.peer?.id || match.peer_user_id) {
          setPeerId(match.peer?.id || match.peer_user_id || "");
        }
        if (match.peer_account_type) {
          setPeerAccountType(match.peer_account_type);
        } else if (match.peer?.role) {
          setPeerAccountType(
            match.peer.role !== "student" ? "faculty" : "student"
          );
        }
        if (match.peer_dm_enabled !== undefined) {
          setPeerDmEnabled(match.peer_dm_enabled);
        } else if (match.peer?.dm_enabled !== undefined) {
          setPeerDmEnabled(match.peer.dm_enabled);
        }
        if (match.peer_is_online !== undefined) {
          setPeerIsOnline(Boolean(match.peer_is_online));
        }
        if (match.peer_last_read_at !== undefined) {
          setPeerLastReadAt(match.peer_last_read_at ?? null);
        }
      }

      if ((match?.type ?? convType) === "dm") {
        try {
          const res = await fetchConversations("dms");
          if (!active) return;
          const live = res.conversations.find((c) => c.id === conversationId);
          if (live) {
            if (live.peer_account_type) {
              setPeerAccountType(live.peer_account_type);
            }
            if (live.peer_dm_enabled !== undefined) {
              setPeerDmEnabled(live.peer_dm_enabled);
            }
            if (live.peer_is_online !== undefined) {
              setPeerIsOnline(Boolean(live.peer_is_online));
            }
            if (live.peer_last_read_at !== undefined) {
              setPeerLastReadAt(live.peer_last_read_at ?? null);
            }
          }
        } catch {
          // Best-effort metadata sync
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [conversationId, convType]);

  const decryptMessageBatch = useCallback(
    async (
      rawList: ChatMessage[],
      e2eeFlag: boolean,
      targetPeerId: string
    ): Promise<ChatMessage[]> => {
      if (!e2eeFlag || !user || !targetPeerId) return rawList;

      // Fast-path: hydrate from memory cache without touching SecureStore or NaCl
      let needsCrypto = false;
      const preHydrated = rawList.map((msg) => {
        if (!msg.is_e2ee) return msg;
        if (msg.body !== null) {
          setCachedDecryptedText(msg.id, msg.body);
          return msg;
        }
        const cachedText = getCachedDecryptedText(msg.id);
        if (cachedText !== null) {
          return { ...msg, body: cachedText };
        }
        needsCrypto = true;
        return msg;
      });
      if (!needsCrypto) return preHydrated;

      const myPriv = await getLocalPrivateKey(user.id);
      if (!myPriv) return preHydrated;
      const peerPub = await getOrFetchPeerPublicKey(targetPeerId);
      if (!peerPub) return preHydrated;

      return preHydrated.map((msg) =>
        decryptMessageWithCache({
          message: msg,
          peerPublicKeyB64: peerPub,
          myPrivateKey: myPriv,
        })
      );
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
    router,
  ]);

  // Live WebSocket subscription + active conversation tracking for foreground push suppression
  useEffect(() => {
    if (!conversationId) return;
    setActiveConversationId(conversationId);
    chatSocket.joinConversation(conversationId);

    const unsubReconnect = chatSocket.subscribeReconnect(() => {
      chatSocket.joinConversation(conversationId);
      void (async () => {
        try {
          const res = await fetchMessages(conversationId, null, 30);
          const decrypted = await decryptMessageBatch(
            res.messages,
            isE2ee,
            peerId
          );
          await upsertMessages(decrypted);
          setMessages((prev) => mergeMessagesDesc(prev, decrypted));
          if (isE2ee) {
            const dmsRes = await fetchConversations("dms");
            const live = dmsRes.conversations.find(
              (c) => c.id === conversationId
            );
            if (live) {
              if (live.peer_account_type) {
                setPeerAccountType(live.peer_account_type);
              }
              if (live.peer_dm_enabled !== undefined) {
                setPeerDmEnabled(live.peer_dm_enabled);
              }
              if (live.peer_is_online !== undefined) {
                setPeerIsOnline(Boolean(live.peer_is_online));
              }
              if (live.peer_last_read_at !== undefined) {
                setPeerLastReadAt(live.peer_last_read_at ?? null);
              }
            }
          }
        } catch {
          // Best-effort foreground sync
        }
      })();
    });

    const unsubGlobal = chatSocket.subscribe((event) => {
      if (event.type === "user_dm_status") {
        if (
          event.conversation_id === conversationId ||
          (peerId && event.user_id === peerId)
        ) {
          setPeerAccountType("faculty");
          setPeerDmEnabled(event.dm_enabled);
          if (!event.dm_enabled) {
            setReplyTo(null);
          }
        }
        return;
      }

      if (event.type === "presence_update") {
        if (
          event.conversation_id === conversationId ||
          (peerId && event.user_id === peerId)
        ) {
          setPeerIsOnline(event.is_online);
        }
        return;
      }

      if (
        event.type === "conversation_read" &&
        event.conversation_id === conversationId &&
        event.user_id !== user?.id
      ) {
        setPeerLastReadAt(event.last_read_at);
      }
    });

    const unsub = chatSocket.subscribeConversation(conversationId, (event) => {
      if (event.type === "user_dm_status") {
        setPeerAccountType("faculty");
        setPeerDmEnabled(event.dm_enabled);
        if (!event.dm_enabled) {
          setReplyTo(null);
        }
        return;
      }

      if (event.type === "presence_update") {
        setPeerIsOnline(event.is_online);
        return;
      }

      if (event.type === "conversation_read") {
        if (event.user_id !== user?.id) {
          setPeerLastReadAt(event.last_read_at);
        }
        return;
      }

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

      if (event.type === "message_deleted") {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === event.message_id
              ? {
                  ...m,
                  body: null,
                  body_ciphertext: "",
                  wrapped_msg_key: null,
                  key_nonce: null,
                  body_nonce: null,
                  franking_tag: null,
                  attachments: [],
                  reactions: [],
                  deleted_at: event.deleted_at,
                  deleted_by: event.deleted_by,
                }
              : m
          )
        );
        return;
      }

      if (event.type === "message_reaction") {
        setMessages((prev) =>
          prev.map((m) => {
            if (m.id !== event.message_id) return m;
            const prevMine = new Set(
              (m.reactions ?? [])
                .filter((r) => r.reacted_by_me)
                .map((r) => r.emoji)
            );
            const nextReactions: ReactionSummary[] = event.reactions.map(
              (item) => ({
                emoji: item.emoji,
                count: item.count,
                reacted_by_me:
                  event.user_id === user?.id
                    ? event.user_emoji === item.emoji
                    : prevMine.has(item.emoji),
              })
            );
            return { ...m, reactions: nextReactions };
          })
        );
        return;
      }

      if (event.type === "conversation_members_updated") {
        setInfoRefreshTick((t) => t + 1);
        return;
      }

      if (event.type === "member_removed") {
        if (event.user_id === user?.id) {
          setInfoOpen(false);
          void removeCachedConversation(conversationId);
          router.replace("/(tabs)/messages");
        } else {
          setInfoRefreshTick((t) => t + 1);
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
      setActiveConversationId(null);
      unsubReconnect();
      unsubGlobal();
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
    router,
  ]);

  useEffect(() => {
    if (!statusBanner) return;
    const t = setTimeout(() => setStatusBanner(null), 3000);
    return () => clearTimeout(t);
  }, [statusBanner]);

  const handleLoadOlder = useCallback(async () => {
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
  }, [
    nextCursor,
    loadingOlder,
    conversationId,
    decryptMessageBatch,
    isE2ee,
    peerId,
    mergeMessagesDesc,
  ]);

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
        setCachedDecryptedText(serverMsg.id, trimmed);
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
      if (
        err instanceof ApiError &&
        err.status === 403 &&
        convType === "dm" &&
        user?.account_type === "student"
      ) {
        setPeerAccountType("faculty");
        setPeerDmEnabled(false);
        setReplyTo(null);
        if (peerId) {
          void updatePeerDmStatusInCache(peerId, false);
        }
        return;
      }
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

  const dayHeaderMap = useMemo(() => {
    const map = new Map<string, string>();
    for (let i = 0; i < messages.length; i++) {
      const cur = messages[i];
      const older = messages[i + 1];
      if (
        i === messages.length - 1 ||
        (older &&
          getDateDayKey(cur.created_at) !== getDateDayKey(older.created_at))
      ) {
        const label = formatDateDivider(cur.created_at);
        if (label) map.set(cur.id, label);
      }
    }
    return map;
  }, [messages]);

  const handleToggleReaction = useCallback(
    (messageId: string, emoji: string) => {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(
        () => {}
      );
      void (async () => {
        try {
          const res = await toggleMessageReaction(messageId, emoji);
          await updateCachedMessageReactions(messageId, res.reactions);
          setMessages((prev) =>
            prev.map((m) =>
              m.id === messageId ? { ...m, reactions: res.reactions } : m
            )
          );
        } catch (err) {
          setErrorBanner(
            err instanceof Error ? err.message : "Failed to update reaction."
          );
        }
      })();
    },
    []
  );

  const handleCopyMessage = useCallback(async (msg: ChatMessage) => {
    if (!msg.body) return;
    await Clipboard.setStringAsync(msg.body);
    void Haptics.notificationAsync(
      Haptics.NotificationFeedbackType.Success
    ).catch(() => {});
    setStatusBanner("Copied to clipboard");
  }, []);

  const handleLongPressMessage = useCallback((msg: ChatMessage) => {
    setActionMsg(msg);
  }, []);

  const handleSwipeToReply = useCallback((msg: ChatMessage) => {
    setReplyTo(msg);
    setTimeout(() => {
      composerInputRef.current?.focus();
    }, 50);
  }, []);

  const canDeleteForEveryone = useCallback(
    (msg: ChatMessage | null): boolean => {
      if (!msg || !user || msg.deleted_at) return false;
      if (myRole === "admin" || user.role === "super_admin") return true;
      if (msg.sender_id !== user.id) return false;
      const createdMs = new Date(msg.created_at).getTime();
      if (Number.isNaN(createdMs)) return false;
      return Date.now() - createdMs <= 24 * 60 * 60 * 1000;
    },
    [user, myRole]
  );

  const handleDeleteMessage = async (scope: "me" | "everyone") => {
    if (!actionMsg || !user || deletingAction) return;
    const target = actionMsg;
    setDeletingAction(true);
    setErrorBanner(null);

    try {
      const res = await deleteChatMessage(target.id, scope);
      clearCachedDecryptedTextForMessage(target.id);

      if (scope === "me") {
        await deleteCachedMessage(target.id);
        setMessages((prev) => prev.filter((m) => m.id !== target.id));
        if (replyTo?.id === target.id) setReplyTo(null);
      } else {
        const deletedAt = res.deleted_at || new Date().toISOString();
        await markCachedMessageDeleted(target.id, deletedAt, user.id);
        setMessages((prev) =>
          prev.map((m) =>
            m.id === target.id
              ? {
                  ...m,
                  body: null,
                  body_ciphertext: "",
                  wrapped_msg_key: null,
                  key_nonce: null,
                  body_nonce: null,
                  franking_tag: null,
                  attachments: [],
                  deleted_at: deletedAt,
                  deleted_by: user.id,
                }
              : m
          )
        );
      }
      setActionMsg(null);
    } catch (err) {
      setActionMsg(null);
      setErrorBanner(
        err instanceof Error ? err.message : "Failed to delete message."
      );
    } finally {
      setDeletingAction(false);
    }
  };

  const msgKeyExtractor = useCallback((item: ChatMessage) => item.id, []);

  const renderMessageItem = useCallback(
    ({ item }: { item: ChatMessage }) => {
      const isMine = item.sender_id === user?.id;
      const parentMsg = item.reply_to_id
        ? messagesById.get(item.reply_to_id)
        : undefined;

      let deliveryStatus: DeliveryStatus | null = null;
      if (isMine && !item.deleted_at) {
        if (
          convType === "dm" &&
          peerLastReadAt &&
          new Date(item.created_at).getTime() <=
            new Date(peerLastReadAt).getTime()
        ) {
          deliveryStatus = "read";
        } else if (item.delivered_at) {
          deliveryStatus = "delivered";
        } else {
          deliveryStatus = "sent";
        }
      }

      return (
        <MessageBubble
          item={item}
          isMine={isMine}
          hasParent={Boolean(parentMsg)}
          parentIsMine={parentMsg?.sender_id === user?.id}
          parentBody={
            parentMsg?.deleted_at
              ? "This message was deleted"
              : (parentMsg?.body ?? null)
          }
          swipeEnabled={!isBroadcastReadOnly && !isStudentDmDisabled}
          deliveryStatus={deliveryStatus}
          dateLabel={dayHeaderMap.get(item.id) ?? null}
          onLongPress={handleLongPressMessage}
          onSwipeReply={handleSwipeToReply}
          onToggleReaction={handleToggleReaction}
        />
      );
    },
    [
      user?.id,
      convType,
      peerLastReadAt,
      messagesById,
      dayHeaderMap,
      isBroadcastReadOnly,
      isStudentDmDisabled,
      handleLongPressMessage,
      handleSwipeToReply,
      handleToggleReaction,
    ]
  );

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

        <Pressable
          style={styles.headerCenter}
          disabled={convType === "dm"}
          onPress={() => setInfoOpen(true)}
        >
          <Text style={styles.headerTitle} numberOfLines={1}>
            {title}
          </Text>
          <View style={styles.headerSubRow}>
            {typingName ? (
              <Text style={[styles.headerSubtitle, styles.headerSubtitleTyping]}>
                {convType === "dm" ? "Typing..." : `${typingName} is typing...`}
              </Text>
            ) : convType === "dm" && peerIsOnline ? (
              <>
                <View style={styles.headerOnlineDot} />
                <Text style={[styles.headerSubtitle, styles.headerSubtitleOnline]}>
                  Online
                </Text>
              </>
            ) : (
              <>
                {isE2ee && (
                  <Ionicons name="shield-checkmark" size={12} color="#10B981" />
                )}
                {isMuted && (
                  <Ionicons
                    name="notifications-off"
                    size={12}
                    color={Colors.gold}
                  />
                )}
                <Text style={styles.headerSubtitle}>
                  {isE2ee
                    ? "End-to-End Encrypted"
                    : convType === "broadcast"
                      ? "Broadcast Channel • Tap for info"
                      : "Group Chat • Tap for info"}
                </Text>
              </>
            )}
          </View>
        </Pressable>

        {convType === "dm" ? (
          <View style={{ width: 38 }} />
        ) : (
          <Pressable
            style={styles.backButton}
            onPress={() => setInfoOpen(true)}
            hitSlop={8}
          >
            <Ionicons
              name="information-circle-outline"
              size={20}
              color="#F8FAFC"
            />
          </Pressable>
        )}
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
            keyExtractor={msgKeyExtractor}
            renderItem={renderMessageItem}
            inverted
            removeClippedSubviews={Platform.OS !== "web"}
            maxToRenderPerBatch={15}
            windowSize={7}
            initialNumToRender={20}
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

        {replyTo && !isStudentDmDisabled && (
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
        ) : isStudentDmDisabled ? (
          <View style={styles.dmLockedBar}>
            <Ionicons name="lock-closed-outline" size={16} color={Colors.textSecondary} />
            <Text style={styles.dmLockedText}>
              This faculty member has disabled student DMs at this time.
            </Text>
          </View>
        ) : (
          <View style={styles.composerRow}>
            <TextInput
              ref={composerInputRef}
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
            {actionMsg && !actionMsg.deleted_at && (
              <>
                <View style={styles.reactionBarRow}>
                  {QUICK_REACTIONS.map((emoji) => {
                    const isActive = Boolean(
                      actionMsg.reactions?.some(
                        (r) => r.emoji === emoji && r.reacted_by_me
                      )
                    );
                    return (
                      <Pressable
                        key={emoji}
                        style={[
                          styles.reactionBarBtn,
                          isActive && styles.reactionBarBtnActive,
                        ]}
                        onPress={() => {
                          const msgId = actionMsg.id;
                          setActionMsg(null);
                          handleToggleReaction(msgId, emoji);
                        }}
                      >
                        <Text style={styles.reactionBarEmoji}>{emoji}</Text>
                      </Pressable>
                    );
                  })}
                </View>
                <View style={styles.sheetDivider} />
              </>
            )}

            {actionMsg && !actionMsg.deleted_at && actionMsg.body && (
              <>
                <Pressable
                  style={styles.sheetAction}
                  onPress={() => {
                    const target = actionMsg;
                    setActionMsg(null);
                    void handleCopyMessage(target);
                  }}
                >
                  <Ionicons name="copy-outline" size={19} color="#38BDF8" />
                  <Text style={styles.sheetActionText}>Copy Text</Text>
                </Pressable>
                <View style={styles.sheetDivider} />
              </>
            )}

            {!isBroadcastReadOnly && !isStudentDmDisabled && (
              <>
                <Pressable
                  style={styles.sheetAction}
                  onPress={() => {
                    if (actionMsg) {
                      handleSwipeToReply(actionMsg);
                    }
                    setActionMsg(null);
                  }}
                >
                  <Ionicons name="return-up-back" size={19} color="#38BDF8" />
                  <Text style={styles.sheetActionText}>Reply</Text>
                </Pressable>
                <View style={styles.sheetDivider} />
              </>
            )}

            <Pressable
              style={styles.sheetAction}
              disabled={deletingAction}
              onPress={() => void handleDeleteMessage("me")}
            >
              <Ionicons name="trash-outline" size={19} color="#F59E0B" />
              <Text style={[styles.sheetActionText, { color: "#F59E0B" }]}>
                Delete for me
              </Text>
            </Pressable>

            {canDeleteForEveryone(actionMsg) && (
              <>
                <View style={styles.sheetDivider} />
                <Pressable
                  style={styles.sheetAction}
                  disabled={deletingAction}
                  onPress={() => void handleDeleteMessage("everyone")}
                >
                  <Ionicons name="trash-bin-outline" size={19} color="#EF4444" />
                  <Text style={[styles.sheetActionText, { color: "#EF4444" }]}>
                    Delete for everyone
                  </Text>
                </Pressable>
              </>
            )}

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
        <KeyboardAvoidingView
          style={styles.sheetOverlay}
          behavior={Platform.OS === "ios" ? "padding" : "height"}
        >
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
        </KeyboardAvoidingView>
      </Modal>
      {/* Group / Broadcast Info Drawer */}
      {convType !== "dm" && (
        <ConversationInfoModal
          visible={infoOpen}
          onClose={() => setInfoOpen(false)}
          conversationId={conversationId}
          title={title}
          convType={convType}
          initialIsMuted={isMuted}
          initialMyRole={myRole}
          currentUser={user}
          refreshTrigger={infoRefreshTick}
          onMutedChanged={setIsMuted}
          onRoleChanged={setMyRole}
          onLeftConversation={() => router.replace("/(tabs)/messages")}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: Colors.bg,
  },
  flexOne: {
    flex: 1,
  },
  pressed: {
    opacity: 0.82,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: Colors.bgElevated,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  backButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.border,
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
  headerOnlineDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: "#10B981",
  },
  headerSubtitleOnline: {
    color: "#10B981",
    fontWeight: "600",
  },
  headerSubtitleTyping: {
    color: "#38BDF8",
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
  bubbleStack: {
    maxWidth: "80%",
    gap: 4,
  },
  bubbleStackMine: {
    alignItems: "flex-end",
  },
  bubbleStackOther: {
    alignItems: "flex-start",
  },
  bubble: {
    borderRadius: 16,
    paddingHorizontal: 13,
    paddingVertical: 9,
  },
  dateDividerWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginVertical: 10,
  },
  dateDividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: Colors.borderSubtle,
  },
  dateDividerPill: {
    backgroundColor: Colors.bgElevated,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radii.pill,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  dateDividerText: {
    fontSize: 11,
    fontWeight: "600",
    color: Colors.textMuted,
  },
  reactionsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 5,
  },
  reactionsRowMine: {
    justifyContent: "flex-end",
  },
  reactionsRowOther: {
    justifyContent: "flex-start",
  },
  reactionChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radii.pill,
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  reactionChipActive: {
    backgroundColor: Colors.primarySoft,
    borderColor: Colors.primaryBorder,
  },
  reactionEmoji: {
    fontSize: 13,
  },
  reactionCount: {
    fontSize: 11,
    fontWeight: "700",
    color: Colors.textSecondary,
  },
  reactionCountActive: {
    color: Colors.primary,
  },
  reactionBarRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-around",
    paddingVertical: 12,
    paddingHorizontal: 12,
    backgroundColor: Colors.bgElevated,
  },
  reactionBarBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  reactionBarBtnActive: {
    backgroundColor: Colors.primarySoft,
    borderColor: Colors.primary,
  },
  reactionBarEmoji: {
    fontSize: 22,
  },
  bubbleMine: {
    backgroundColor: Colors.primaryDeep,
    borderBottomRightRadius: 4,
    ...CardElevation,
  },
  bubbleOther: {
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.border,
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
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 5,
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
  dmLockedBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: Colors.card,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    paddingHorizontal: 16,
    paddingVertical: 15,
  },
  dmLockedText: {
    fontSize: 13,
    color: Colors.textSecondary,
    fontWeight: "500",
    textAlign: "center",
    flexShrink: 1,
  },
  composerRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    backgroundColor: Colors.bgElevated,
  },
  composerInput: {
    flex: 1,
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radii.xl,
    paddingHorizontal: 16,
    paddingVertical: 10,
    fontSize: 14,
    color: Colors.textPrimary,
    maxHeight: 110,
  },
  sendButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: Colors.primary,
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
  swipeReplyAction: {
    justifyContent: "center",
    alignItems: "center",
    paddingLeft: 12,
    paddingRight: 8,
  },
  swipeReplyBadge: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "rgba(56, 189, 248, 0.14)",
    borderWidth: 1,
    borderColor: "rgba(56, 189, 248, 0.3)",
    alignItems: "center",
    justifyContent: "center",
  },
  bubbleDeleted: {
    opacity: 0.72,
  },
  deletedMessageText: {
    fontStyle: "italic",
    color: "#94A3B8",
  },
});
