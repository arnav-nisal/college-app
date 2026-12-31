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
import Animated, {
  Easing,
  FadeInDown,
  FadeOutUp,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import ConversationInfoModal from "../../components/ConversationInfoModal";
import { useAuth } from "../../context/AuthContext";
import { CardElevation, Colors, Radii } from "../../constants/theme";
import {
  ApiError,
  deleteChatMessage,
  fetchConversationMembers,
  fetchConversations,
  fetchMessages,
  markConversationRead,
  sendChatMessage,
  toggleMessageReaction,
} from "../../services/api";
import {
  deleteCachedMessage,
  getCachedConversations,
  getCachedMessages,
  markCachedMessageDeleted,
  removeCachedConversation,
  updateCachedMessageReactions,
  upsertConversations,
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

const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);
const ENTER_BANNER = FadeInDown.duration(180).reduceMotion(ReduceMotion.System);
const EXIT_BANNER = FadeOutUp.duration(140).reduceMotion(ReduceMotion.System);

const OUTGOING_META_COLOR = "rgba(251, 247, 240, 0.70)";
const OUTGOING_TICK_MUTED = "rgba(251, 247, 240, 0.68)";
const OUTGOING_QUOTE_BG = "rgba(251, 247, 240, 0.12)";
const OUTGOING_QUOTE_TEXT = "rgba(251, 247, 240, 0.86)";
const OUTGOING_DELETED_TEXT = "rgba(251, 247, 240, 0.72)";

const SENDER_ACCENTS = [
  Colors.faculty,
  Colors.primaryDeep,
  Colors.gold,
  Colors.rose,
  Colors.emerald,
] as const;

function getSenderColor(senderId: string): string {
  let hash = 0;
  for (let i = 0; i < senderId.length; i++) {
    hash = (hash * 31 + senderId.charCodeAt(i)) >>> 0;
  }
  return SENDER_ACCENTS[hash % SENDER_ACCENTS.length];
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function triggerLightHaptic(): void {
  if (Platform.OS !== "web") {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  }
}

function triggerMediumHaptic(): void {
  if (Platform.OS !== "web") {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(
      () => {}
    );
  }
}

function triggerSuccessHaptic(): void {
  if (Platform.OS !== "web") {
    void Haptics.notificationAsync(
      Haptics.NotificationFeedbackType.Success
    ).catch(() => {});
  }
}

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
  showSenderName: boolean;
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
  showSenderName,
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
  const isDeleted = Boolean(
    item.is_deleted || item.deleted_for_everyone_at
  );

  const displayText = isDeleted
    ? "This message was deleted"
    : (item.plaintext ?? "");

  const renderLeftActions = useCallback(
    () => (
      <View style={styles.swipeReplyAction}>
        <View style={styles.swipeReplyBadge}>
          <Ionicons name="return-up-back" size={16} color={Colors.primary} />
        </View>
      </View>
    ),
    []
  );

  const handleSwipeWillOpen = useCallback(
    (direction: "left" | "right") => {
      if (direction === "right") {
        triggerLightHaptic();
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
          {showSenderName && item.sender_name && (
            <Text
              style={[
                styles.senderName,
                { color: getSenderColor(item.sender_id) },
              ]}
              numberOfLines={1}
            >
              {item.sender_name}
            </Text>
          )}

          {!isDeleted && hasParent && (
            <View
              style={[
                styles.replyQuote,
                isMine ? styles.replyQuoteMine : styles.replyQuoteOther,
              ]}
            >
              <Text
                style={[
                  styles.replyQuoteLabel,
                  isMine
                    ? styles.replyQuoteLabelMine
                    : styles.replyQuoteLabelOther,
                ]}
              >
                {parentIsMine ? "You" : "Reply"}
              </Text>
              <Text
                style={[
                  styles.replyQuoteText,
                  isMine
                    ? styles.replyQuoteTextMine
                    : styles.replyQuoteTextOther,
                ]}
                numberOfLines={1}
              >
                {parentBody || "Message"}
              </Text>
            </View>
          )}

          <Text
            style={[
              styles.bubbleText,
              isMine && styles.bubbleTextMine,
              isDeleted &&
                (isMine
                  ? styles.deletedMessageTextMine
                  : styles.deletedMessageText),
            ]}
          >
            {displayText}
          </Text>

          <View style={styles.bubbleMetaRow}>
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
                color={
                  deliveryStatus === "read"
                    ? Colors.primaryBright
                    : OUTGOING_TICK_MUTED
                }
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
    my_role?: string;
    peer_id?: string;
    peer_name?: string;
    peer_role?: string;
    peer_account_type?: string;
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

  // Reply & Delete states
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [actionMsg, setActionMsg] = useState<ChatMessage | null>(null);
  const [deletingAction, setDeletingAction] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [infoRefreshTick, setInfoRefreshTick] = useState(0);

  const sendScale = useSharedValue(1);
  const sendAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: sendScale.value }],
  }));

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

  // Hydrate conversation metadata from SQLite cache & sync peer state if needed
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
        if (match.peer_is_online !== undefined) {
          setPeerIsOnline(Boolean(match.peer_is_online));
        }
        if (match.peer_last_read_at !== undefined) {
          setPeerLastReadAt(match.peer_last_read_at ?? null);
        }
      }

      if (!match) {
        try {
          const [groupsRes, dmsRes] = await Promise.all([
            fetchConversations("groups"),
            fetchConversations("dms"),
          ]);
          if (!active) return;
          await Promise.all([
            upsertConversations("groups", groupsRes.conversations),
            upsertConversations("dms", dmsRes.conversations),
          ]);
          const liveMatch = [
            ...groupsRes.conversations,
            ...dmsRes.conversations,
          ].find((c) => c.id === conversationId);
          if (liveMatch) {
            setTitle(
              liveMatch.peer?.full_name || liveMatch.title || "Conversation"
            );
            setConvType(liveMatch.type);
            setMyRole(liveMatch.my_role);
            setIsMuted(Boolean(liveMatch.is_muted));
            if (liveMatch.peer?.id || liveMatch.peer_user_id) {
              setPeerId(liveMatch.peer?.id || liveMatch.peer_user_id || "");
            }
            if (liveMatch.peer_account_type) {
              setPeerAccountType(liveMatch.peer_account_type);
            } else if (liveMatch.peer?.role) {
              setPeerAccountType(
                liveMatch.peer.role !== "student" ? "faculty" : "student"
              );
            }
            if (liveMatch.peer_is_online !== undefined) {
              setPeerIsOnline(Boolean(liveMatch.peer_is_online));
            }
            if (liveMatch.peer_last_read_at !== undefined) {
              setPeerLastReadAt(liveMatch.peer_last_read_at ?? null);
            }
          } else {
            const membersRes = await fetchConversationMembers(conversationId);
            if (!active) return;
            setConvType(membersRes.type);
            if (membersRes.title) setTitle(membersRes.title);
            setIsMuted(Boolean(membersRes.is_muted));
            setMyRole(membersRes.my_role);
          }
        } catch {
          // Best-effort metadata hydration on cold deep-link
        }
      } else if (match.type === "dm") {
        try {
          const res = await fetchConversations("dms");
          if (!active) return;
          const live = res.conversations.find((c) => c.id === conversationId);
          if (live) {
            if (live.peer_account_type) {
              setPeerAccountType(live.peer_account_type);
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
  }, [conversationId]);

  const mergeMessagesDesc = useCallback(
    (existing: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] => {
      const map = new Map<string, ChatMessage>();
      for (const m of existing) map.set(m.id, m);
      for (const m of incoming) {
        const prev = map.get(m.id);
        map.set(m.id, {
          ...m,
          plaintext: m.plaintext ?? prev?.plaintext ?? null,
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
        setMessages(cached);
        setLoadingInitial(false);
      }

      try {
        const res = await fetchMessages(conversationId, null, 50);
        if (!active) return;
        await upsertMessages(res.messages);
        setMessages((prev) => mergeMessagesDesc(prev, res.messages));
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
  }, [conversationId, mergeMessagesDesc, router]);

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
          await upsertMessages(res.messages);
          setMessages((prev) => mergeMessagesDesc(prev, res.messages));
          if (convType === "dm") {
            const dmsRes = await fetchConversations("dms");
            const live = dmsRes.conversations.find(
              (c) => c.id === conversationId
            );
            if (live) {
              if (live.peer_account_type) {
                setPeerAccountType(live.peer_account_type);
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
                  plaintext: null,
                  is_deleted: true,
                  deleted_for_everyone_at: event.deleted_at,
                  reactions: [],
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
          await upsertMessages([event.message]);
          setMessages((prev) => mergeMessagesDesc(prev, [event.message]));
          if (event.message.sender_id !== user?.id) {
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
    convType,
    peerId,
    user?.id,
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
      await upsertMessages(res.messages);
      setMessages((prev) => mergeMessagesDesc(prev, res.messages));
      setNextCursor(res.next_cursor);
    } catch {
      // Ignore transient pagination error
    } finally {
      setLoadingOlder(false);
    }
  }, [nextCursor, loadingOlder, conversationId, mergeMessagesDesc]);

  const handleDraftChange = (text: string) => {
    setDraft(text);
    if (text.trim().length > 0 && !isBroadcastReadOnly) {
      chatSocket.sendTyping(conversationId);
    }
  };

  const handleSend = async () => {
    const trimmed = draft.trim();
    if (!trimmed || sending || !user || !conversationId) return;

    triggerLightHaptic();
    setErrorBanner(null);
    setSending(true);

    try {
      const sent = await sendChatMessage(conversationId, {
        plaintext: trimmed,
        reply_to_id: replyTo?.id ?? null,
      });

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
      triggerLightHaptic();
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
    if (!msg.plaintext) return;
    await Clipboard.setStringAsync(msg.plaintext);
    triggerSuccessHaptic();
    setStatusBanner("Copied to clipboard");
  }, []);

  const handleLongPressMessage = useCallback((msg: ChatMessage) => {
    triggerMediumHaptic();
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
      if (!msg || !user || msg.is_deleted || msg.deleted_for_everyone_at) {
        return false;
      }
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
    triggerMediumHaptic();
    const target = actionMsg;
    setDeletingAction(true);
    setErrorBanner(null);

    try {
      const res = await deleteChatMessage(target.id, scope);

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
                  plaintext: null,
                  is_deleted: true,
                  deleted_for_everyone_at: deletedAt,
                  reactions: [],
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
      const isDeleted = Boolean(
        item.is_deleted || item.deleted_for_everyone_at
      );
      const parentMsg = item.reply_to_id
        ? messagesById.get(item.reply_to_id)
        : undefined;

      let deliveryStatus: DeliveryStatus | null = null;
      if (isMine && !isDeleted) {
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

      const resolvedParentBody = parentMsg
        ? parentMsg.is_deleted || parentMsg.deleted_for_everyone_at
          ? "This message was deleted"
          : (parentMsg.plaintext ?? null)
        : item.reply_to
          ? item.reply_to.is_deleted
            ? "This message was deleted"
            : item.reply_to.plaintext
          : null;

      return (
        <MessageBubble
          item={item}
          isMine={isMine}
          showSenderName={
            convType !== "dm" &&
            !isMine &&
            !isDeleted &&
            Boolean(item.sender_name)
          }
          hasParent={Boolean(parentMsg || item.reply_to)}
          parentIsMine={
            (parentMsg?.sender_id ?? item.reply_to?.sender_id) === user?.id
          }
          parentBody={resolvedParentBody}
          swipeEnabled={!isBroadcastReadOnly}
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
      handleLongPressMessage,
      handleSwipeToReply,
      handleToggleReaction,
    ]
  );

  const avatarToneStyle =
    convType === "broadcast"
      ? styles.headerAvatarBroadcast
      : convType === "group" || peerAccountType === "faculty"
        ? styles.headerAvatarFaculty
        : styles.headerAvatarStudent;

  const canSend = draft.trim().length > 0 && !sending;

  return (
    <SafeAreaView style={styles.safeArea}>
      {/* Thread Header */}
      <View style={styles.header}>
        <Pressable
          style={({ pressed }) => [
            styles.backButton,
            pressed && styles.iconButtonPressed,
          ]}
          onPress={() => router.back()}
          hitSlop={8}
        >
          <Ionicons name="arrow-back" size={20} color={Colors.textPrimary} />
        </Pressable>

        <Pressable
          style={styles.headerCenter}
          onPress={() => setInfoOpen(true)}
        >
          <View style={styles.headerAvatarWrap}>
            <View style={[styles.headerAvatar, avatarToneStyle]}>
              {convType === "broadcast" ? (
                <Ionicons name="megaphone" size={16} color={Colors.gold} />
              ) : convType === "group" ? (
                <Ionicons name="people" size={16} color={Colors.faculty} />
              ) : (
                <Text
                  style={[
                    styles.headerAvatarText,
                    peerAccountType === "faculty"
                      ? styles.headerAvatarTextFaculty
                      : styles.headerAvatarTextStudent,
                  ]}
                >
                  {getInitials(title)}
                </Text>
              )}
            </View>
            {convType === "dm" && peerIsOnline && (
              <View style={styles.headerAvatarOnlineDot} />
            )}
          </View>

          <View style={styles.headerTextCol}>
            <Text style={styles.headerTitle} numberOfLines={1}>
              {title}
            </Text>
            <View style={styles.headerSubRow}>
              {typingName ? (
                <Text
                  style={[styles.headerSubtitle, styles.headerSubtitleTyping]}
                  numberOfLines={1}
                >
                  {convType === "dm"
                    ? "Typing..."
                    : `${typingName} is typing...`}
                </Text>
              ) : convType === "dm" && peerIsOnline ? (
                <>
                  <View style={styles.headerOnlineDot} />
                  <Text
                    style={[styles.headerSubtitle, styles.headerSubtitleOnline]}
                  >
                    Online
                  </Text>
                </>
              ) : (
                <>
                  {convType === "dm" && (
                    <Ionicons
                      name="shield-checkmark"
                      size={12}
                      color={Colors.emerald}
                    />
                  )}
                  {isMuted && (
                    <Ionicons
                      name="notifications-off"
                      size={12}
                      color={Colors.gold}
                    />
                  )}
                  <Text style={styles.headerSubtitle} numberOfLines={1}>
                    {convType === "dm"
                      ? peerAccountType === "faculty"
                        ? "Faculty • Direct Message"
                        : "Direct Message"
                      : convType === "broadcast"
                        ? "Broadcast Channel • Tap for info"
                        : "Group Chat • Tap for info"}
                  </Text>
                </>
              )}
            </View>
          </View>
        </Pressable>

        <Pressable
          style={({ pressed }) => [
            styles.backButton,
            pressed && styles.iconButtonPressed,
          ]}
          onPress={() => setInfoOpen(true)}
          hitSlop={8}
        >
          <Ionicons
            name="information-circle-outline"
            size={20}
            color={Colors.textPrimary}
          />
        </Pressable>
      </View>

      {errorBanner && (
        <Animated.View
          entering={ENTER_BANNER}
          exiting={EXIT_BANNER}
          style={styles.errorBanner}
        >
          <Ionicons name="alert-circle" size={16} color={Colors.danger} />
          <Text style={styles.errorBannerText} selectable>
            {errorBanner}
          </Text>
          <Pressable onPress={() => setErrorBanner(null)} hitSlop={8}>
            <Ionicons name="close" size={16} color={Colors.textMuted} />
          </Pressable>
        </Animated.View>
      )}

      {statusBanner && (
        <Animated.View
          entering={ENTER_BANNER}
          exiting={EXIT_BANNER}
          style={styles.statusBanner}
        >
          <Ionicons name="checkmark-circle" size={16} color={Colors.emerald} />
          <Text style={styles.statusBannerText} selectable>
            {statusBanner}
          </Text>
        </Animated.View>
      )}

      <KeyboardAvoidingView
        style={styles.flexOne}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        {loadingInitial && messages.length === 0 ? (
          <View style={styles.centeredBox}>
            <ActivityIndicator size="small" color={Colors.primary} />
            <Text style={styles.loadingText}>Loading conversation...</Text>
          </View>
        ) : (
          <FlatList
            data={messages}
            keyExtractor={msgKeyExtractor}
            renderItem={renderMessageItem}
            inverted
            keyboardShouldPersistTaps="handled"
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
                  color={Colors.primary}
                  style={{ marginVertical: 12 }}
                />
              ) : undefined
            }
            ListEmptyComponent={
              <View style={styles.emptyThread}>
                <View style={styles.emptyIconWell}>
                  <Ionicons
                    name={
                      convType === "dm"
                        ? "lock-closed-outline"
                        : "chatbubbles-outline"
                    }
                    size={26}
                    color={Colors.textMuted}
                  />
                </View>
                <Text style={styles.emptyThreadText}>
                  No messages yet. Start the conversation!
                </Text>
              </View>
            }
          />
        )}

        {typingName && (
          <Animated.View
            entering={ENTER_BANNER}
            exiting={EXIT_BANNER}
            style={styles.typingBar}
          >
            <Text style={styles.typingText}>{typingName} is typing...</Text>
          </Animated.View>
        )}

        {replyTo && (
          <Animated.View
            entering={ENTER_BANNER}
            exiting={EXIT_BANNER}
            style={styles.replyPreviewBar}
          >
            <View style={styles.replyPreviewContent}>
              <Text style={styles.replyPreviewTitle}>
                Replying to{" "}
                {replyTo.sender_id === user?.id ? "yourself" : "message"}
              </Text>
              <Text style={styles.replyPreviewBody} numberOfLines={1}>
                {replyTo.plaintext || "Message"}
              </Text>
            </View>
            <Pressable onPress={() => setReplyTo(null)} hitSlop={8}>
              <Ionicons
                name="close-circle"
                size={20}
                color={Colors.textMuted}
              />
            </Pressable>
          </Animated.View>
        )}

        {isBroadcastReadOnly ? (
          <View style={styles.readOnlyBar}>
            <Ionicons name="megaphone-outline" size={16} color={Colors.gold} />
            <Text style={styles.readOnlyText}>
              Only faculty & admins can post in this broadcast
            </Text>
          </View>
        ) : (
          <View style={styles.composerRow}>
            <TextInput
              ref={composerInputRef}
              style={styles.composerInput}
              placeholder="Write a message..."
              placeholderTextColor={Colors.textMuted}
              value={draft}
              onChangeText={handleDraftChange}
              multiline
              maxLength={4000}
            />
            <Animated.View style={sendAnimatedStyle}>
              <Pressable
                style={[
                  styles.sendButton,
                  !canSend && styles.sendButtonDisabled,
                ]}
                onPress={handleSend}
                onPressIn={() => {
                  if (!canSend) return;
                  sendScale.set(
                    withTiming(0.94, {
                      duration: 100,
                      easing: EASE_OUT,
                      reduceMotion: ReduceMotion.System,
                    })
                  );
                }}
                onPressOut={() => {
                  sendScale.set(
                    withTiming(1, {
                      duration: 140,
                      easing: EASE_OUT,
                      reduceMotion: ReduceMotion.System,
                    })
                  );
                }}
                disabled={!canSend}
              >
                {sending ? (
                  <ActivityIndicator
                    size="small"
                    color={Colors.primaryBright}
                  />
                ) : (
                  <Ionicons
                    name="send"
                    size={17}
                    color={canSend ? Colors.primaryBright : Colors.textMuted}
                  />
                )}
              </Pressable>
            </Animated.View>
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
            {actionMsg &&
              !actionMsg.is_deleted &&
              !actionMsg.deleted_for_everyone_at && (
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

            {actionMsg &&
              !actionMsg.is_deleted &&
              !actionMsg.deleted_for_everyone_at &&
              actionMsg.plaintext && (
              <>
                <Pressable
                  style={({ pressed }) => [
                    styles.sheetAction,
                    pressed && styles.sheetActionPressed,
                  ]}
                  onPress={() => {
                    const target = actionMsg;
                    setActionMsg(null);
                    void handleCopyMessage(target);
                  }}
                >
                  <Ionicons
                    name="copy-outline"
                    size={19}
                    color={Colors.faculty}
                  />
                  <Text style={styles.sheetActionText}>Copy Text</Text>
                </Pressable>
                <View style={styles.sheetDivider} />
              </>
            )}

            {!isBroadcastReadOnly && (
              <>
                <Pressable
                  style={({ pressed }) => [
                    styles.sheetAction,
                    pressed && styles.sheetActionPressed,
                  ]}
                  onPress={() => {
                    if (actionMsg) {
                      handleSwipeToReply(actionMsg);
                    }
                    setActionMsg(null);
                  }}
                >
                  <Ionicons
                    name="return-up-back"
                    size={19}
                    color={Colors.primary}
                  />
                  <Text style={styles.sheetActionText}>Reply</Text>
                </Pressable>
                <View style={styles.sheetDivider} />
              </>
            )}

            <Pressable
              style={({ pressed }) => [
                styles.sheetAction,
                pressed && styles.sheetActionPressed,
              ]}
              disabled={deletingAction}
              onPress={() => void handleDeleteMessage("me")}
            >
              <Ionicons name="trash-outline" size={19} color={Colors.gold} />
              <Text style={[styles.sheetActionText, { color: Colors.gold }]}>
                Delete for me
              </Text>
            </Pressable>

            {canDeleteForEveryone(actionMsg) && (
              <>
                <View style={styles.sheetDivider} />
                <Pressable
                  style={({ pressed }) => [
                    styles.sheetAction,
                    pressed && styles.sheetActionPressed,
                  ]}
                  disabled={deletingAction}
                  onPress={() => void handleDeleteMessage("everyone")}
                >
                  <Ionicons
                    name="trash-bin-outline"
                    size={19}
                    color={Colors.danger}
                  />
                  <Text
                    style={[styles.sheetActionText, { color: Colors.danger }]}
                  >
                    Delete for everyone
                  </Text>
                </Pressable>
              </>
            )}
          </View>
        </Pressable>
      </Modal>

      {/* Conversation Info Drawer */}
      <ConversationInfoModal
        visible={infoOpen}
        onClose={() => setInfoOpen(false)}
        conversationId={conversationId}
        title={title}
        convType={convType}
        initialIsMuted={isMuted}
        initialMyRole={myRole}
        peerIsOnline={peerIsOnline}
        peerAccountType={peerAccountType}
        currentUser={user}
        messages={messages}
        refreshTrigger={infoRefreshTick}
        onMutedChanged={setIsMuted}
        onRoleChanged={setMyRole}
        onLeftConversation={() => router.replace("/(tabs)/messages")}
        onSafetyReportSubmitted={(bannerText) => setStatusBanner(bannerText)}
      />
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
  iconButtonPressed: {
    backgroundColor: Colors.cardHover,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 10,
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
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  headerAvatarWrap: {
    position: "relative",
  },
  headerAvatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  headerAvatarStudent: {
    backgroundColor: Colors.primarySoft,
    borderColor: Colors.primaryBorder,
  },
  headerAvatarFaculty: {
    backgroundColor: Colors.facultySoft,
    borderColor: Colors.facultyBorder,
  },
  headerAvatarBroadcast: {
    backgroundColor: Colors.goldSoft,
    borderColor: Colors.goldBorder,
  },
  headerAvatarText: {
    fontSize: 13,
    fontWeight: "700",
    letterSpacing: 0.3,
  },
  headerAvatarTextStudent: {
    color: Colors.primaryDeep,
  },
  headerAvatarTextFaculty: {
    color: Colors.faculty,
  },
  headerAvatarOnlineDot: {
    position: "absolute",
    right: -1,
    bottom: -1,
    width: 11,
    height: 11,
    borderRadius: 6,
    backgroundColor: Colors.emerald,
    borderWidth: 2,
    borderColor: Colors.bgElevated,
  },
  headerTextCol: {
    flex: 1,
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: "700",
    color: Colors.textPrimary,
  },
  headerSubRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 1,
  },
  headerSubtitle: {
    fontSize: 11,
    color: Colors.textSecondary,
    fontWeight: "500",
    flexShrink: 1,
  },
  headerOnlineDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: Colors.emerald,
  },
  headerSubtitleOnline: {
    color: Colors.emerald,
    fontWeight: "600",
  },
  headerSubtitleTyping: {
    color: Colors.primary,
    fontWeight: "600",
  },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: Colors.dangerSoft,
    borderBottomWidth: 1,
    borderBottomColor: Colors.dangerBorder,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  errorBannerText: {
    flex: 1,
    fontSize: 12,
    fontWeight: "500",
    color: Colors.dangerLight,
  },
  statusBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: Colors.emeraldSoft,
    borderBottomWidth: 1,
    borderBottomColor: Colors.emeraldBorder,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  statusBannerText: {
    flex: 1,
    fontSize: 12,
    fontWeight: "600",
    color: Colors.emerald,
  },
  centeredBox: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  loadingText: {
    fontSize: 13,
    color: Colors.textSecondary,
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
    gap: 12,
    transform: [{ scaleY: -1 }],
  },
  emptyIconWell: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: Colors.cardMuted,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyThreadText: {
    fontSize: 13,
    color: Colors.textSecondary,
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
  senderName: {
    fontSize: 12,
    fontWeight: "700",
    marginBottom: 3,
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
    backgroundColor: Colors.cardMuted,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radii.pill,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  dateDividerText: {
    fontSize: 11,
    fontWeight: "600",
    color: Colors.textSecondary,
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
    color: Colors.primaryDeep,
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
    borderColor: Colors.primaryBorder,
  },
  reactionBarEmoji: {
    fontSize: 22,
  },
  bubbleMine: {
    backgroundColor: Colors.faculty,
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
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 5,
    marginBottom: 6,
  },
  replyQuoteMine: {
    backgroundColor: OUTGOING_QUOTE_BG,
    borderLeftColor: Colors.primaryBright,
  },
  replyQuoteOther: {
    backgroundColor: Colors.cardMuted,
    borderLeftColor: Colors.primary,
  },
  replyQuoteLabel: {
    fontSize: 10,
    fontWeight: "700",
  },
  replyQuoteLabelMine: {
    color: Colors.primaryBright,
  },
  replyQuoteLabelOther: {
    color: Colors.primaryDeep,
  },
  replyQuoteText: {
    fontSize: 11,
  },
  replyQuoteTextMine: {
    color: OUTGOING_QUOTE_TEXT,
  },
  replyQuoteTextOther: {
    color: Colors.textSecondary,
  },
  bubbleText: {
    fontSize: 14,
    color: Colors.textPrimary,
    lineHeight: 20,
  },
  bubbleTextMine: {
    color: Colors.inkOnDark,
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
    color: Colors.textMuted,
  },
  bubbleTimeMine: {
    color: OUTGOING_META_COLOR,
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
    color: Colors.primary,
    fontStyle: "italic",
    fontWeight: "500",
  },
  replyPreviewBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: Colors.bgElevated,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    paddingHorizontal: 14,
    paddingVertical: 8,
    gap: 10,
  },
  replyPreviewContent: {
    flex: 1,
    backgroundColor: Colors.cardMuted,
    borderLeftWidth: 3,
    borderLeftColor: Colors.primary,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  replyPreviewTitle: {
    fontSize: 11,
    fontWeight: "700",
    color: Colors.primaryDeep,
  },
  replyPreviewBody: {
    fontSize: 12,
    color: Colors.textSecondary,
    marginTop: 1,
  },
  readOnlyBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: Colors.goldSoft,
    borderTopWidth: 1,
    borderTopColor: Colors.goldBorder,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  readOnlyText: {
    fontSize: 13,
    color: Colors.textPrimary,
    fontWeight: "500",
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
    backgroundColor: Colors.faculty,
    alignItems: "center",
    justifyContent: "center",
  },
  sendButtonDisabled: {
    backgroundColor: Colors.cardMuted,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  sheetOverlay: {
    flex: 1,
    backgroundColor: Colors.scrim,
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
  },
  sheetCard: {
    width: "100%",
    maxWidth: 340,
    backgroundColor: Colors.card,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: Colors.border,
    overflow: "hidden",
    ...CardElevation,
  },
  sheetAction: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 18,
    paddingVertical: 16,
  },
  sheetActionPressed: {
    backgroundColor: Colors.cardHover,
  },
  sheetActionText: {
    fontSize: 15,
    fontWeight: "600",
    color: Colors.textPrimary,
  },
  sheetDivider: {
    height: 1,
    backgroundColor: Colors.borderSubtle,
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
    backgroundColor: Colors.primarySoft,
    borderWidth: 1,
    borderColor: Colors.primaryBorder,
    alignItems: "center",
    justifyContent: "center",
  },
  bubbleDeleted: {
    opacity: 0.78,
  },
  deletedMessageText: {
    fontStyle: "italic",
    color: Colors.textMuted,
  },
  deletedMessageTextMine: {
    fontStyle: "italic",
    color: OUTGOING_DELETED_TEXT,
  },
});
