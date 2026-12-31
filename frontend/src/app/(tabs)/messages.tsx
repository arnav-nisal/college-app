import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import { Ionicons } from "@expo/vector-icons";
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  FadeOutUp,
  ReduceMotion,
} from "react-native-reanimated";
import { useAuth } from "../../context/AuthContext";
import {
  CardElevation,
  Colors,
  Radii,
  SERIF_FONT,
} from "../../constants/theme";
import {
  ApiError,
  createGroupOrBroadcast,
  fetchConversations,
  getOrCreateDm,
  searchChatUsers,
  updateChatPrivacySettings,
} from "../../services/api";
import {
  getCachedConversations,
  upsertConversations,
} from "../../services/chatDb";
import { chatSocket } from "../../services/chatSocket";
import type { ConversationItem, UserSearchResult } from "../../types/chat";

type InboxTab = "groups" | "dms";
type ComposeMode = "dm" | "group" | "broadcast";

const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);

const bannerEnter = FadeInDown.duration(240)
  .easing(EASE_OUT)
  .withInitialValues({ opacity: 0, transform: [{ translateY: -6 }] })
  .reduceMotion(ReduceMotion.System);

const bannerExit = FadeOutUp.duration(180)
  .easing(EASE_OUT)
  .reduceMotion(ReduceMotion.System);

const emptyEnter = FadeIn.duration(320)
  .easing(EASE_OUT)
  .reduceMotion(ReduceMotion.System);

function triggerSelectionHaptic(): void {
  if (Platform.OS !== "web") {
    Haptics.selectionAsync().catch(() => {});
  }
}

function triggerLightHaptic(): void {
  if (Platform.OS !== "web") {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  }
}

function showAlert(title: string, message: string): void {
  if (Platform.OS === "web") {
    window.alert(`${title}\n\n${message}`);
  } else {
    Alert.alert(title, message);
  }
}

function formatConversationTime(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function getConversationPreview(conv: ConversationItem): string {
  if (conv.last_message_preview) {
    return conv.last_message_preview;
  }
  if (!conv.latest_message) {
    return conv.type === "broadcast"
      ? "Official announcement channel"
      : "No messages yet";
  }
  if (
    conv.latest_message.is_deleted ||
    conv.latest_message.deleted_for_everyone_at
  ) {
    return "This message was deleted";
  }
  return conv.latest_message.plaintext || "Message";
}

function getRoleAccent(role?: string | null): {
  bg: string;
  border: string;
  fg: string;
} {
  if (role === "super_admin" || role === "admin") {
    return {
      bg: Colors.roseSoft,
      border: Colors.roseBorder,
      fg: Colors.rose,
    };
  }
  if (role === "head") {
    return {
      bg: Colors.goldSoft,
      border: Colors.goldBorder,
      fg: Colors.gold,
    };
  }
  if (role === "staff") {
    return {
      bg: Colors.facultySoft,
      border: Colors.facultyBorder,
      fg: Colors.faculty,
    };
  }
  return {
    bg: Colors.primarySoft,
    border: Colors.primaryBorder,
    fg: Colors.primaryDeep,
  };
}

interface ConversationRowProps {
  conv: ConversationItem;
  latestTickStatus: "sent" | "delivered" | "read" | null;
  onPress: (conv: ConversationItem) => void;
}

const ConversationRow = React.memo(function ConversationRow({
  conv,
  latestTickStatus,
  onPress,
}: ConversationRowProps) {
  const isBroadcast = conv.type === "broadcast";
  const isDm = conv.type === "dm";
  const isOnlineDm = isDm && Boolean(conv.peer_is_online);
  const displayTitle = conv.peer?.full_name || conv.title || "Conversation";
  const timestamp = formatConversationTime(
    conv.latest_message?.created_at || conv.created_at
  );

  const avatarTheme = isBroadcast
    ? {
        bg: Colors.goldSoft,
        border: Colors.goldBorder,
        fg: Colors.gold,
      }
    : isDm
      ? getRoleAccent(
          conv.peer?.role ??
            (conv.peer_account_type === "faculty" ? "staff" : "student")
        )
      : {
          bg: Colors.primarySoft,
          border: Colors.primaryBorder,
          fg: Colors.primaryDeep,
        };

  return (
    <Pressable
      style={({ pressed }) => [
        styles.convCard,
        pressed && styles.convCardPressed,
      ]}
      onPress={() => onPress(conv)}
    >
      <View
        style={[
          styles.convIconBox,
          {
            backgroundColor: avatarTheme.bg,
            borderColor: avatarTheme.border,
          },
        ]}
      >
        <Ionicons
          name={isBroadcast ? "megaphone" : isDm ? "lock-closed" : "people"}
          size={20}
          color={avatarTheme.fg}
        />
        {isOnlineDm && <View style={styles.onlineDot} />}
      </View>

      <View style={styles.convBody}>
        <View style={styles.convTopRow}>
          <Text
            style={[
              styles.convTitle,
              conv.unread_count > 0 && styles.convTitleUnread,
            ]}
            numberOfLines={1}
          >
            {displayTitle}
          </Text>
          {conv.is_muted && (
            <Ionicons
              name="notifications-off-outline"
              size={13}
              color={Colors.textMuted}
            />
          )}
          <Text
            style={[
              styles.convTime,
              conv.unread_count > 0 && styles.convTimeUnread,
            ]}
          >
            {timestamp}
          </Text>
        </View>

        <View style={styles.convBottomRow}>
          <View style={styles.convPreviewWrap}>
            {latestTickStatus && (
              <Ionicons
                name={
                  latestTickStatus === "sent" ? "checkmark" : "checkmark-done"
                }
                size={14}
                color={
                  latestTickStatus === "read"
                    ? Colors.emerald
                    : Colors.textMuted
                }
              />
            )}
            <Text
              style={[
                styles.convPreview,
                conv.unread_count > 0 && styles.convPreviewUnread,
              ]}
              numberOfLines={1}
            >
              {getConversationPreview(conv)}
            </Text>
          </View>
          {conv.unread_count > 0 && (
            <View style={styles.unreadBadge}>
              <Text style={styles.unreadBadgeText}>
                {conv.unread_count > 99 ? "99+" : conv.unread_count}
              </Text>
            </View>
          )}
        </View>
      </View>
    </Pressable>
  );
});

export default function MessagesScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user, setSilenceStudentNotificationsLocal } = useAuth();

  const [activeTab, setActiveTab] = useState<InboxTab>("groups");
  const [groups, setGroups] = useState<ConversationItem[]>([]);
  const [dms, setDms] = useState<ConversationItem[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Faculty quiet-hours toggle state
  const [isTogglingQuietHours, setIsTogglingQuietHours] = useState(false);

  // Compose Modal state
  const [composeOpen, setComposeOpen] = useState(false);
  const [composeMode, setComposeMode] = useState<ComposeMode>("dm");
  const [groupTitle, setGroupTitle] = useState("");
  const [userSearchText, setUserSearchText] = useState("");
  const [userResults, setUserResults] = useState<UserSearchResult[]>([]);
  const [searchingUsers, setSearchingUsers] = useState(false);
  const [selectedMembers, setSelectedMembers] = useState<UserSearchResult[]>(
    []
  );
  const [composeError, setComposeError] = useState<string | null>(null);
  const [composeSubmitting, setComposeSubmitting] = useState(false);

  const searchRequestSeq = useRef(0);
  const groupsRef = useRef<ConversationItem[]>([]);
  const dmsRef = useRef<ConversationItem[]>([]);
  useEffect(() => {
    groupsRef.current = groups;
    dmsRef.current = dms;
  }, [groups, dms]);

  const canCreateGroups =
    user?.role === "staff" ||
    user?.role === "head" ||
    user?.role === "admin" ||
    user?.role === "super_admin";

  const isSuperAdmin = user?.role === "super_admin";

  const loadConversations = useCallback(
    async (tab: InboxTab, showLoader = false) => {
      if (!user) return;
      if (showLoader) setIsLoading(true);

      try {
        const cached = await getCachedConversations(tab);
        if (cached.length > 0) {
          if (tab === "groups") setGroups(cached);
          else setDms(cached);
          setIsLoading(false);
          // Yield a frame after cached hydration so tab switch renders smoothly
          await new Promise<void>((resolve) =>
            requestAnimationFrame(() => resolve())
          );
        }

        const res = await fetchConversations(tab);
        if (tab === "groups") setGroups(res.conversations);
        else setDms(res.conversations);
        await upsertConversations(tab, res.conversations);
      } catch (err) {
        console.warn(`Failed to load ${tab} conversations:`, err);
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [user]
  );

  useFocusEffect(
    useCallback(() => {
      void loadConversations(activeTab, true);
    }, [activeTab, loadConversations])
  );

  useEffect(() => {
    const unsub = chatSocket.subscribe((event) => {
      if (event.type === "presence_update") {
        setDms((prev) =>
          prev.map((c) => {
            if ((c.peer_user_id ?? c.peer?.id) !== event.user_id) return c;
            return {
              ...c,
              peer_is_online: event.is_online,
            };
          })
        );
        return;
      }

      if (event.type === "conversation_read") {
        const applyRead = (prev: ConversationItem[]) =>
          prev.map((c) => {
            if (c.id !== event.conversation_id) return c;
            if (event.user_id === user?.id) {
              return { ...c, unread_count: 0 };
            }
            return {
              ...c,
              peer_last_read_at: event.last_read_at,
            };
          });
        setDms(applyRead);
        setGroups(applyRead);
        return;
      }

      if (event.type === "message_deleted") {
        const markDeletedInList = (
          tab: InboxTab,
          prev: ConversationItem[]
        ) => {
          let changed = false;
          const next = prev.map((c) => {
            if (
              c.id !== event.conversation_id ||
              !c.latest_message ||
              c.latest_message.id !== event.message_id
            ) {
              return c;
            }
            changed = true;
            return {
              ...c,
              last_message_preview: "This message was deleted",
              latest_message: {
                ...c.latest_message,
                plaintext: null,
                is_deleted: true,
                deleted_for_everyone_at: event.deleted_at,
                reactions: [],
              },
            };
          });
          if (changed) {
            void upsertConversations(tab, next);
          }
          return next;
        };
        setGroups((prev) => markDeletedInList("groups", prev));
        setDms((prev) => markDeletedInList("dms", prev));
        return;
      }

      if (event.type === "message_reaction") {
        const applyReaction = (prev: ConversationItem[]) =>
          prev.map((c) => {
            if (
              c.id !== event.conversation_id ||
              !c.latest_message ||
              c.latest_message.id !== event.message_id
            ) {
              return c;
            }
            const prevMine = new Set(
              (c.latest_message.reactions ?? [])
                .filter((r) => r.reacted_by_me)
                .map((r) => r.emoji)
            );
            return {
              ...c,
              latest_message: {
                ...c.latest_message,
                reactions: event.reactions.map((item) => ({
                  emoji: item.emoji,
                  count: item.count,
                  reacted_by_me:
                    event.user_id === user?.id
                      ? event.user_emoji === item.emoji
                      : prevMine.has(item.emoji),
                })),
              },
            };
          });
        setGroups(applyReaction);
        setDms(applyReaction);
        return;
      }

      if (event.type === "conversation_members_updated") {
        void loadConversations("groups", false);
        return;
      }

      if (event.type === "member_removed") {
        if (event.user_id === user?.id) {
          setGroups((prev) =>
            prev.filter((c) => c.id !== event.conversation_id)
          );
          setDms((prev) => prev.filter((c) => c.id !== event.conversation_id));
        } else {
          void loadConversations("groups", false);
        }
        return;
      }

      if (event.type !== "new_message") return;
      const incoming = event.message;
      const inDms = dmsRef.current.some((c) => c.id === incoming.conversation_id);
      const inGroups = groupsRef.current.some(
        (c) => c.id === incoming.conversation_id
      );

      if (!inDms && !inGroups) {
        void loadConversations("groups", false);
        void loadConversations("dms", false);
        return;
      }

      const targetTab: InboxTab = inDms ? "dms" : "groups";
      const updateList = (prev: ConversationItem[]) => {
        const idx = prev.findIndex((c) => c.id === incoming.conversation_id);
        if (idx < 0) {
          void loadConversations(targetTab, false);
          return prev;
        }
        const existing = prev[idx];
        const isDuplicateLatest = existing.latest_message?.id === incoming.id;
        const isFromOther = incoming.sender_id !== user?.id;
        const preview = incoming.is_deleted
          ? "This message was deleted"
          : (incoming.plaintext ?? existing.last_message_preview ?? null);
        const updated: ConversationItem = {
          ...existing,
          unread_count:
            isFromOther && !isDuplicateLatest
              ? existing.unread_count + 1
              : existing.unread_count,
          latest_message: {
            ...incoming,
            plaintext:
              incoming.plaintext ?? existing.latest_message?.plaintext ?? null,
          },
          last_message_preview: preview,
        };
        const next = [updated, ...prev.filter((_, i) => i !== idx)];
        void upsertConversations(targetTab, next);
        return next;
      };

      if (targetTab === "groups") {
        setGroups(updateList);
      } else {
        setDms(updateList);
      }
    });

    return unsub;
  }, [user?.id, loadConversations]);

  // Debounced user search inside compose modal
  useEffect(() => {
    if (!composeOpen) return;
    const seq = ++searchRequestSeq.current;
    const timer = setTimeout(async () => {
      setSearchingUsers(true);
      try {
        const res = await searchChatUsers(userSearchText.trim(), 20);
        if (seq === searchRequestSeq.current) {
          setUserResults(res.users);
        }
      } catch (err) {
        if (seq === searchRequestSeq.current) {
          setComposeError(
            err instanceof Error ? err.message : "Failed to search users."
          );
        }
      } finally {
        if (seq === searchRequestSeq.current) {
          setSearchingUsers(false);
        }
      }
    }, 280);

    return () => clearTimeout(timer);
  }, [composeOpen, userSearchText]);

  const handleToggleQuietHours = async (nextVal: boolean) => {
    if (isTogglingQuietHours) return;
    triggerSelectionHaptic();
    setIsTogglingQuietHours(true);
    setSilenceStudentNotificationsLocal(nextVal);
    try {
      const res = await updateChatPrivacySettings({
        silence_student_notifications_after_hours: nextVal,
      });
      setSilenceStudentNotificationsLocal(
        res.silence_student_notifications_after_hours
      );
    } catch (err) {
      setSilenceStudentNotificationsLocal(!nextVal);
      showAlert(
        "Could Not Update Setting",
        err instanceof Error
          ? err.message
          : "Unable to update after-hours quiet mode right now."
      );
    } finally {
      setIsTogglingQuietHours(false);
    }
  };

  const handleTabSwitch = (nextTab: InboxTab) => {
    if (nextTab === activeTab) return;
    triggerSelectionHaptic();
    setActiveTab(nextTab);
  };

  const openComposeModal = () => {
    triggerLightHaptic();
    setComposeMode(!canCreateGroups || activeTab === "dms" ? "dm" : "group");
    setGroupTitle("");
    setUserSearchText("");
    setSelectedMembers([]);
    setComposeError(null);
    setComposeOpen(true);
  };

  const handleComposeModeSwitch = (mode: ComposeMode) => {
    if (!canCreateGroups && mode !== "dm") return;
    if (mode === composeMode) return;
    triggerSelectionHaptic();
    setComposeMode(mode);
    setComposeError(null);
  };

  const navigateToConversation = useCallback(
    (conv: ConversationItem) => {
      router.push({
        pathname: "/chat/[id]",
        params: {
          id: conv.id,
          title: conv.peer?.full_name || conv.title || "Conversation",
          type: conv.type,
          my_role: conv.my_role,
          peer_id: conv.peer?.id || conv.peer_user_id || "",
          peer_name: conv.peer?.full_name || "",
          peer_role: conv.peer?.role || "",
          peer_account_type:
            conv.peer_account_type ||
            (conv.peer?.role && conv.peer.role !== "student"
              ? "faculty"
              : "student"),
          peer_is_online: conv.peer_is_online ? "1" : "0",
          peer_last_read_at: conv.peer_last_read_at || "",
        },
      });
    },
    [router]
  );

  const handleSelectDmUser = async (target: UserSearchResult) => {
    setComposeError(null);
    setComposeSubmitting(true);
    try {
      const conv = await getOrCreateDm(target.id);
      chatSocket.joinConversation(conv.id);
      setComposeOpen(false);
      setActiveTab("dms");
      navigateToConversation(conv);
    } catch (err) {
      if (err instanceof ApiError) {
        setComposeError(err.message);
      } else {
        setComposeError("Unable to start direct message.");
      }
    } finally {
      setComposeSubmitting(false);
    }
  };

  const toggleMemberSelection = (target: UserSearchResult) => {
    triggerSelectionHaptic();
    setSelectedMembers((prev) =>
      prev.some((m) => m.id === target.id)
        ? prev.filter((m) => m.id !== target.id)
        : [...prev, target]
    );
  };

  const handleCreateGroupOrBroadcast = async () => {
    if (!canCreateGroups) return;
    triggerLightHaptic();
    setComposeError(null);
    const trimmedTitle = groupTitle.trim();
    if (!trimmedTitle) {
      setComposeError("Please enter a title.");
      return;
    }

    setComposeSubmitting(true);
    try {
      const conv = await createGroupOrBroadcast({
        type: composeMode === "broadcast" ? "broadcast" : "group",
        title: trimmedTitle,
        member_ids: selectedMembers.map((m) => m.id),
      });
      chatSocket.joinConversation(conv.id);
      setComposeOpen(false);
      setActiveTab("groups");
      navigateToConversation(conv);
    } catch (err) {
      setComposeError(
        err instanceof Error ? err.message : "Failed to create conversation."
      );
    } finally {
      setComposeSubmitting(false);
    }
  };

  const activeList = activeTab === "groups" ? groups : dms;
  const filteredList = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return activeList;
    return activeList.filter((conv) => {
      const name = (
        conv.peer?.full_name ||
        conv.peer?.email ||
        conv.title ||
        ""
      ).toLowerCase();
      return name.includes(q);
    });
  }, [activeList, searchQuery]);

  const convKeyExtractor = useCallback((item: ConversationItem) => item.id, []);

  const renderConversationRow = useCallback(
    ({ item }: { item: ConversationItem }) => {
      let latestTickStatus: "sent" | "delivered" | "read" | null = null;
      const latest = item.latest_message;
      if (
        latest &&
        !latest.is_deleted &&
        !latest.deleted_for_everyone_at &&
        latest.sender_id === user?.id
      ) {
        if (
          item.type === "dm" &&
          item.peer_last_read_at &&
          new Date(latest.created_at).getTime() <=
            new Date(item.peer_last_read_at).getTime()
        ) {
          latestTickStatus = "read";
        } else if (latest.delivered_at) {
          latestTickStatus = "delivered";
        } else {
          latestTickStatus = "sent";
        }
      }

      return (
        <ConversationRow
          conv={item}
          latestTickStatus={latestTickStatus}
          onPress={navigateToConversation}
        />
      );
    },
    [user?.id, navigateToConversation]
  );

  const handleRefresh = useCallback(() => {
    setIsRefreshing(true);
    void loadConversations(activeTab, false);
  }, [activeTab, loadConversations]);

  return (
    <SafeAreaView style={styles.safeArea} edges={["top"]}>
      {/* Header */}
      <View style={styles.header}>
        <View style={styles.headerTitleRow}>
          <Text style={styles.headerTitle}>Messages</Text>
          <View style={styles.headerDot} />
        </View>
        <View style={styles.headerActions}>
          {isSuperAdmin && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Moderation reports"
              style={({ pressed }) => [
                styles.reportsButton,
                pressed && styles.reportsButtonPressed,
              ]}
              onPress={() => {
                triggerLightHaptic();
                router.push("/moderation-reports");
              }}
              hitSlop={8}
            >
              <Ionicons name="shield-half" size={14} color={Colors.rose} />
              <Text style={styles.reportsButtonText}>Reports</Text>
            </Pressable>
          )}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="New conversation"
            style={({ pressed }) => [
              styles.composeButton,
              pressed && styles.composeButtonPressed,
            ]}
            onPress={openComposeModal}
            hitSlop={8}
          >
            <Ionicons
              name="create-outline"
              size={19}
              color={Colors.textPrimary}
            />
          </Pressable>
        </View>
      </View>

      {/* Top Segmented Control */}
      <View style={styles.segmentedWrapper}>
        <Pressable
          accessibilityRole="tab"
          accessibilityState={{ selected: activeTab === "groups" }}
          style={({ pressed }) => [
            styles.segmentButton,
            activeTab === "groups" && styles.segmentButtonActive,
            pressed && activeTab !== "groups" && styles.segmentButtonPressed,
          ]}
          onPress={() => handleTabSwitch("groups")}
        >
          <Ionicons
            name="people-outline"
            size={15}
            color={
              activeTab === "groups" ? Colors.textPrimary : Colors.textSecondary
            }
          />
          <Text
            style={[
              styles.segmentText,
              activeTab === "groups" && styles.segmentTextActive,
            ]}
            numberOfLines={1}
          >
            Groups & Broadcasts
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="tab"
          accessibilityState={{ selected: activeTab === "dms" }}
          style={({ pressed }) => [
            styles.segmentButton,
            activeTab === "dms" && styles.segmentButtonActive,
            pressed && activeTab !== "dms" && styles.segmentButtonPressed,
          ]}
          onPress={() => handleTabSwitch("dms")}
        >
          <Ionicons
            name="lock-closed-outline"
            size={14}
            color={
              activeTab === "dms" ? Colors.textPrimary : Colors.textSecondary
            }
          />
          <Text
            style={[
              styles.segmentText,
              activeTab === "dms" && styles.segmentTextActive,
            ]}
            numberOfLines={1}
          >
            Direct Messages
          </Text>
        </Pressable>
      </View>

      {/* Faculty After-Hours Quiet Mode Bar */}
      {activeTab === "dms" && canCreateGroups && (
        <Animated.View
          entering={bannerEnter}
          exiting={bannerExit}
          style={styles.facultyToggleBar}
        >
          <View
            style={[
              styles.facultyToggleIconTile,
              user?.silence_student_notifications_after_hours &&
                styles.facultyToggleIconTileActive,
            ]}
          >
            <Ionicons
              name={
                user?.silence_student_notifications_after_hours
                  ? "moon-outline"
                  : "notifications-outline"
              }
              size={18}
              color={
                user?.silence_student_notifications_after_hours
                  ? Colors.faculty
                  : Colors.primary
              }
            />
          </View>
          <View style={styles.facultyToggleTextWrap}>
            <Text style={styles.facultyToggleTitle}>
              After-Hours Quiet Mode
            </Text>
            <Text style={styles.facultyToggleSub}>
              {user?.silence_student_notifications_after_hours
                ? "Student alerts silenced outside Mon–Fri, 9 AM – 5 PM IST"
                : "Student notifications delivered anytime"}
            </Text>
          </View>
          <Switch
            accessibilityLabel="After-Hours Quiet Mode"
            value={Boolean(user?.silence_student_notifications_after_hours)}
            onValueChange={handleToggleQuietHours}
            disabled={isTogglingQuietHours}
            trackColor={{ false: Colors.border, true: Colors.faculty }}
            thumbColor={Colors.card}
            ios_backgroundColor={Colors.border}
          />
        </Animated.View>
      )}

      {/* Search Bar */}
      <View style={styles.searchContainer}>
        <Ionicons name="search-outline" size={17} color={Colors.textMuted} />
        <TextInput
          style={styles.searchInput}
          placeholder={
            activeTab === "groups"
              ? "Filter groups or broadcasts..."
              : "Filter direct messages..."
          }
          placeholderTextColor={Colors.textMuted}
          value={searchQuery}
          onChangeText={setSearchQuery}
          returnKeyType="search"
        />
        {searchQuery.length > 0 && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Clear search"
            onPress={() => setSearchQuery("")}
            hitSlop={8}
          >
            <Ionicons name="close-circle" size={16} color={Colors.textMuted} />
          </Pressable>
        )}
      </View>

      {/* Conversations List */}
      {isLoading && filteredList.length === 0 ? (
        <View style={styles.centeredBox}>
          <ActivityIndicator size="small" color={Colors.primary} />
          <Text style={styles.loadingText}>Syncing conversations...</Text>
        </View>
      ) : (
        <FlatList
          data={filteredList}
          keyExtractor={convKeyExtractor}
          renderItem={renderConversationRow}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          removeClippedSubviews={Platform.OS !== "web"}
          maxToRenderPerBatch={15}
          windowSize={7}
          initialNumToRender={12}
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={handleRefresh}
              tintColor={Colors.primary}
              colors={[Colors.primary]}
              progressBackgroundColor={Colors.card}
            />
          }
          ListEmptyComponent={
            <Animated.View entering={emptyEnter} style={styles.emptyContainer}>
              <View style={styles.emptyHalo}>
                <View style={styles.emptyIconTile}>
                  <Ionicons
                    name={
                      activeTab === "groups"
                        ? "megaphone-outline"
                        : "lock-closed-outline"
                    }
                    size={30}
                    color={Colors.primary}
                  />
                </View>
              </View>
              <Text style={styles.emptyTitle}>
                {activeTab === "groups"
                  ? "No Groups or Broadcasts"
                  : "No Direct Messages"}
              </Text>
              <Text style={styles.emptySubtitle}>
                {activeTab === "groups"
                  ? canCreateGroups
                    ? "Create a class group or official broadcast to get started."
                    : "Faculty-created groups and official broadcasts will appear here."
                  : "Tap the compose button above to start a cloud-synced direct message."}
              </Text>
            </Animated.View>
          }
        />
      )}

      {/* New Chat / New Group Sheet */}
      <Modal
        visible={composeOpen}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => setComposeOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <Pressable
            style={styles.modalScrimPress}
            onPress={() => setComposeOpen(false)}
          />
          <KeyboardAvoidingView
            style={styles.modalSheetWrap}
            behavior={Platform.OS === "ios" ? "padding" : "height"}
          >
            <View
              style={[
                styles.modalSheet,
                { paddingBottom: Math.max(insets.bottom, 14) },
              ]}
            >
              <View style={styles.sheetHandle} />

              <View style={styles.modalHeader}>
                <Pressable
                  onPress={() => setComposeOpen(false)}
                  hitSlop={8}
                  style={styles.modalHeaderSide}
                >
                  <Text style={styles.modalCancelText}>Cancel</Text>
                </Pressable>
                <Text style={styles.modalTitle}>
                  {canCreateGroups ? "New Conversation" : "New Direct Message"}
                </Text>
                {canCreateGroups && composeMode !== "dm" ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Create conversation"
                    onPress={handleCreateGroupOrBroadcast}
                    disabled={composeSubmitting}
                    style={({ pressed }) => [
                      styles.createPillBtn,
                      pressed && styles.createPillBtnPressed,
                      composeSubmitting && styles.btnDisabled,
                    ]}
                  >
                    {composeSubmitting ? (
                      <ActivityIndicator
                        size="small"
                        color={Colors.inkOnDark}
                      />
                    ) : (
                      <Text style={styles.createPillText}>Create</Text>
                    )}
                  </Pressable>
                ) : (
                  <View style={styles.modalHeaderSpacer} />
                )}
              </View>

              {canCreateGroups && (
                <View style={styles.composeModeRow}>
                  <Pressable
                    style={({ pressed }) => [
                      styles.modeChip,
                      composeMode === "dm" && styles.modeChipActive,
                      pressed && composeMode !== "dm" && styles.chipPressed,
                    ]}
                    onPress={() => handleComposeModeSwitch("dm")}
                  >
                    <Text
                      style={[
                        styles.modeChipText,
                        composeMode === "dm" && styles.modeChipTextActive,
                      ]}
                    >
                      Direct Message
                    </Text>
                  </Pressable>

                  <Pressable
                    style={({ pressed }) => [
                      styles.modeChip,
                      composeMode === "group" && styles.modeChipActive,
                      pressed && composeMode !== "group" && styles.chipPressed,
                    ]}
                    onPress={() => handleComposeModeSwitch("group")}
                  >
                    <Text
                      style={[
                        styles.modeChipText,
                        composeMode === "group" && styles.modeChipTextActive,
                      ]}
                    >
                      Group
                    </Text>
                  </Pressable>

                  <Pressable
                    style={({ pressed }) => [
                      styles.modeChip,
                      composeMode === "broadcast" && styles.modeChipActive,
                      pressed &&
                        composeMode !== "broadcast" &&
                        styles.chipPressed,
                    ]}
                    onPress={() => handleComposeModeSwitch("broadcast")}
                  >
                    <Text
                      style={[
                        styles.modeChipText,
                        composeMode === "broadcast" &&
                          styles.modeChipTextActive,
                      ]}
                    >
                      Broadcast
                    </Text>
                  </Pressable>
                </View>
              )}

              {composeError && (
                <Animated.View
                  entering={bannerEnter}
                  exiting={bannerExit}
                  style={styles.errorBanner}
                >
                  <Ionicons
                    name="alert-circle"
                    size={16}
                    color={Colors.danger}
                  />
                  <Text selectable style={styles.errorBannerText}>
                    {composeError}
                  </Text>
                </Animated.View>
              )}

              {canCreateGroups && composeMode !== "dm" && (
                <View style={styles.groupTitleSection}>
                  <TextInput
                    style={styles.modalInput}
                    placeholder={
                      composeMode === "broadcast"
                        ? "Broadcast channel title (e.g. SOET Notices)"
                        : "Group name (e.g. TY CSE Project)"
                    }
                    placeholderTextColor={Colors.textMuted}
                    value={groupTitle}
                    onChangeText={setGroupTitle}
                  />
                  {selectedMembers.length > 0 && (
                    <Text style={styles.selectedCountText}>
                      {selectedMembers.length} member
                      {selectedMembers.length === 1 ? "" : "s"} selected
                    </Text>
                  )}
                </View>
              )}

              <View style={styles.modalSearchContainer}>
                <Ionicons
                  name="search-outline"
                  size={17}
                  color={Colors.textMuted}
                />
                <TextInput
                  style={styles.searchInput}
                  placeholder="Search by name, email, or PRN..."
                  placeholderTextColor={Colors.textMuted}
                  value={userSearchText}
                  onChangeText={setUserSearchText}
                  returnKeyType="search"
                />
                {userSearchText.length > 0 && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Clear member search"
                    onPress={() => setUserSearchText("")}
                    hitSlop={8}
                  >
                    <Ionicons
                      name="close-circle"
                      size={16}
                      color={Colors.textMuted}
                    />
                  </Pressable>
                )}
              </View>

              <ScrollView
                style={styles.userListScroll}
                contentContainerStyle={styles.userListContent}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
              >
                {searchingUsers ? (
                  <ActivityIndicator
                    size="small"
                    color={Colors.primary}
                    style={styles.searchSpinner}
                  />
                ) : userResults.length === 0 ? (
                  <Text style={styles.emptySearchText}>
                    No matching campus members found.
                  </Text>
                ) : (
                  userResults.map((target) => {
                    const isSelected = selectedMembers.some(
                      (m) => m.id === target.id
                    );
                    const roleAccent = getRoleAccent(target.role);

                    return (
                      <Pressable
                        key={target.id}
                        style={({ pressed }) => [
                          styles.userRow,
                          isSelected && styles.userRowSelected,
                          pressed && styles.userRowPressed,
                        ]}
                        disabled={composeSubmitting}
                        onPress={() => {
                          if (!canCreateGroups || composeMode === "dm") {
                            void handleSelectDmUser(target);
                          } else {
                            toggleMemberSelection(target);
                          }
                        }}
                      >
                        <View
                          style={[
                            styles.userAvatar,
                            {
                              backgroundColor: roleAccent.bg,
                              borderColor: roleAccent.border,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.userAvatarInitial,
                              { color: roleAccent.fg },
                            ]}
                          >
                            {(target.name || target.email || "?")
                              .trim()
                              .charAt(0)
                              .toUpperCase()}
                          </Text>
                        </View>

                        <View style={styles.userRowLeft}>
                          <Text style={styles.userRowName} numberOfLines={1}>
                            {target.name}
                          </Text>
                          <View style={styles.userMetaRow}>
                            <Text
                              selectable
                              style={styles.userRowEmail}
                              numberOfLines={1}
                            >
                              {target.email}
                            </Text>
                            <View
                              style={[
                                styles.roleBadge,
                                {
                                  backgroundColor: roleAccent.bg,
                                  borderColor: roleAccent.border,
                                },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.roleBadgeText,
                                  { color: roleAccent.fg },
                                ]}
                              >
                                {target.role.replace("_", " ").toUpperCase()}
                              </Text>
                            </View>
                          </View>
                        </View>

                        <View style={styles.userRowRight}>
                          {!canCreateGroups || composeMode === "dm" ? (
                            <Ionicons
                              name="chatbubble-outline"
                              size={18}
                              color={Colors.primary}
                            />
                          ) : (
                            <Ionicons
                              name={
                                isSelected
                                  ? "checkmark-circle"
                                  : "ellipse-outline"
                              }
                              size={22}
                              color={
                                isSelected ? Colors.faculty : Colors.textMuted
                              }
                            />
                          )}
                        </View>
                      </Pressable>
                    );
                  })
                )}
              </ScrollView>
            </View>
          </KeyboardAvoidingView>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: Colors.bg,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 12,
  },
  headerTitleRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 4,
    flex: 1,
  },
  headerTitle: {
    fontSize: 26,
    fontWeight: "800",
    color: Colors.textPrimary,
    letterSpacing: -0.5,
  },
  headerDot: {
    width: 6,
    height: 6,
    borderRadius: 1.5,
    backgroundColor: Colors.primaryBright,
    marginBottom: 6,
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  reportsButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: Colors.roseSoft,
    borderWidth: 1,
    borderColor: Colors.roseBorder,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: Radii.pill,
    borderCurve: "continuous",
  },
  reportsButtonPressed: {
    opacity: 0.78,
  },
  reportsButtonText: {
    fontSize: 12,
    fontWeight: "700",
    color: Colors.rose,
  },
  composeButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: Colors.card,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: Colors.border,
    boxShadow:
      "0 4px 12px rgba(66, 27, 14, 0.08), 0 1px 3px rgba(66, 27, 14, 0.05)",
  },
  composeButtonPressed: {
    backgroundColor: Colors.cardHover,
    opacity: 0.9,
  },
  segmentedWrapper: {
    flexDirection: "row",
    backgroundColor: Colors.cardMuted,
    borderRadius: Radii.md,
    borderCurve: "continuous",
    padding: 4,
    marginHorizontal: 18,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
    gap: 4,
  },
  segmentButton: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 9,
    paddingHorizontal: 8,
    borderRadius: Radii.sm,
    borderCurve: "continuous",
  },
  segmentButtonActive: {
    backgroundColor: Colors.card,
    boxShadow:
      "0 2px 6px rgba(66, 27, 14, 0.08), 0 1px 2px rgba(66, 27, 14, 0.04)",
  },
  segmentButtonPressed: {
    opacity: 0.72,
  },
  segmentText: {
    fontSize: 12,
    fontWeight: "600",
    color: Colors.textSecondary,
  },
  segmentTextActive: {
    color: Colors.textPrimary,
    fontWeight: "700",
  },
  facultyToggleBar: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radii.lg,
    borderCurve: "continuous",
    marginHorizontal: 18,
    marginBottom: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 10,
    ...CardElevation,
  },
  facultyToggleIconTile: {
    width: 34,
    height: 34,
    borderRadius: Radii.sm,
    borderCurve: "continuous",
    backgroundColor: Colors.primarySoft,
    borderWidth: 1,
    borderColor: Colors.primaryBorder,
    alignItems: "center",
    justifyContent: "center",
  },
  facultyToggleIconTileActive: {
    backgroundColor: Colors.facultySoft,
    borderColor: Colors.facultyBorder,
  },
  facultyToggleTextWrap: {
    flex: 1,
    marginRight: 4,
  },
  facultyToggleTitle: {
    fontSize: 13,
    fontWeight: "700",
    color: Colors.textPrimary,
  },
  facultyToggleSub: {
    fontSize: 11,
    color: Colors.textSecondary,
    marginTop: 1,
  },
  searchContainer: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: Colors.cardMuted,
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
    marginHorizontal: 18,
    borderRadius: Radii.md,
    borderCurve: "continuous",
    paddingHorizontal: 12,
    height: 44,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    color: Colors.textPrimary,
    fontSize: 14,
  },
  listContent: {
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 32,
    gap: 10,
    flexGrow: 1,
  },
  centeredBox: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingTop: 60,
    gap: 10,
  },
  loadingText: {
    fontSize: 13,
    color: Colors.textSecondary,
    fontFamily: SERIF_FONT,
    fontStyle: "italic",
  },
  emptyContainer: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 32,
    paddingTop: 48,
  },
  emptyHalo: {
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: Colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
  },
  emptyIconTile: {
    width: 62,
    height: 62,
    borderRadius: 20,
    borderCurve: "continuous",
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.primaryBorder,
    alignItems: "center",
    justifyContent: "center",
    ...CardElevation,
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: "700",
    color: Colors.textPrimary,
    marginBottom: 6,
    letterSpacing: -0.2,
  },
  emptySubtitle: {
    fontSize: 13.5,
    color: Colors.textSecondary,
    textAlign: "center",
    lineHeight: 20,
    fontFamily: SERIF_FONT,
    fontStyle: "italic",
  },
  convCard: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
    borderRadius: Radii.lg,
    borderCurve: "continuous",
    padding: 13,
    gap: 12,
    ...CardElevation,
  },
  convCardPressed: {
    backgroundColor: Colors.cardHover,
  },
  convIconBox: {
    width: 46,
    height: 46,
    borderRadius: Radii.md,
    borderCurve: "continuous",
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  onlineDot: {
    position: "absolute",
    right: -3,
    bottom: -3,
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: Colors.emerald,
    borderWidth: 2,
    borderColor: Colors.card,
  },
  convBody: {
    flex: 1,
    gap: 4,
  },
  convTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  convTitle: {
    flex: 1,
    fontSize: 15,
    fontWeight: "600",
    color: Colors.textPrimary,
  },
  convTitleUnread: {
    fontWeight: "800",
  },
  convTime: {
    fontSize: 11,
    color: Colors.textMuted,
  },
  convTimeUnread: {
    color: Colors.primaryDeep,
    fontWeight: "700",
  },
  convBottomRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  convPreviewWrap: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  convPreview: {
    flex: 1,
    fontSize: 13,
    color: Colors.textSecondary,
  },
  convPreviewUnread: {
    color: Colors.textPrimary,
    fontWeight: "600",
  },
  unreadBadge: {
    backgroundColor: Colors.primaryBright,
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    paddingHorizontal: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  unreadBadgeText: {
    fontSize: 11,
    fontWeight: "800",
    color: Colors.inkOnAccent,
  },
  // Compose sheet modal
  modalBackdrop: {
    flex: 1,
    backgroundColor: Colors.scrim,
    justifyContent: "flex-end",
  },
  modalScrimPress: {
    flex: 1,
  },
  modalSheetWrap: {
    width: "100%",
    maxHeight: "88%",
  },
  modalSheet: {
    backgroundColor: Colors.bgElevated,
    borderTopLeftRadius: Radii.xl + 4,
    borderTopRightRadius: Radii.xl + 4,
    borderCurve: "continuous",
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: Colors.border,
    maxHeight: "100%",
    overflow: "hidden",
    boxShadow: "0 -10px 30px rgba(66, 27, 14, 0.14)",
  },
  sheetHandle: {
    alignSelf: "center",
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: Colors.border,
    marginTop: 10,
    marginBottom: 4,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: Colors.borderSubtle,
  },
  modalHeaderSide: {
    minWidth: 64,
  },
  modalHeaderSpacer: {
    width: 64,
  },
  modalCancelText: {
    fontSize: 15,
    color: Colors.textSecondary,
    fontWeight: "600",
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: "800",
    color: Colors.textPrimary,
    letterSpacing: -0.2,
  },
  createPillBtn: {
    backgroundColor: Colors.faculty,
    paddingHorizontal: 15,
    paddingVertical: 8,
    borderRadius: Radii.pill,
    borderCurve: "continuous",
    minWidth: 68,
    alignItems: "center",
    justifyContent: "center",
  },
  createPillBtnPressed: {
    backgroundColor: Colors.espressoPressed,
  },
  btnDisabled: {
    opacity: 0.6,
  },
  createPillText: {
    fontSize: 13,
    fontWeight: "700",
    color: Colors.inkOnDark,
  },
  composeModeRow: {
    flexDirection: "row",
    paddingHorizontal: 18,
    paddingTop: 12,
    gap: 8,
  },
  modeChip: {
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: Radii.pill,
    borderCurve: "continuous",
    backgroundColor: Colors.cardMuted,
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
  },
  modeChipActive: {
    backgroundColor: Colors.faculty,
    borderColor: Colors.faculty,
  },
  chipPressed: {
    opacity: 0.78,
  },
  modeChipText: {
    fontSize: 12,
    fontWeight: "600",
    color: Colors.textSecondary,
  },
  modeChipTextActive: {
    color: Colors.inkOnDark,
    fontWeight: "700",
  },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: Colors.dangerSoft,
    borderWidth: 1,
    borderColor: Colors.dangerBorder,
    borderRadius: Radii.md,
    borderCurve: "continuous",
    padding: 12,
    marginHorizontal: 18,
    marginTop: 10,
  },
  errorBannerText: {
    flex: 1,
    fontSize: 13,
    color: Colors.danger,
    fontWeight: "500",
  },
  groupTitleSection: {
    paddingHorizontal: 18,
    paddingTop: 12,
    gap: 8,
  },
  modalInput: {
    backgroundColor: Colors.cardMuted,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radii.md,
    borderCurve: "continuous",
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 14,
    color: Colors.textPrimary,
  },
  selectedCountText: {
    fontSize: 12,
    color: Colors.primaryDeep,
    fontWeight: "700",
  },
  modalSearchContainer: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: Colors.cardMuted,
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
    marginHorizontal: 18,
    marginTop: 12,
    borderRadius: Radii.md,
    borderCurve: "continuous",
    paddingHorizontal: 12,
    height: 44,
    gap: 8,
  },
  userListScroll: {
    maxHeight: 380,
  },
  userListContent: {
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 16,
    gap: 8,
  },
  searchSpinner: {
    marginTop: 24,
  },
  emptySearchText: {
    fontSize: 13.5,
    color: Colors.textMuted,
    textAlign: "center",
    marginTop: 24,
    fontFamily: SERIF_FONT,
    fontStyle: "italic",
  },
  userRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
    borderRadius: Radii.lg,
    borderCurve: "continuous",
    padding: 12,
    gap: 11,
  },
  userRowSelected: {
    borderColor: Colors.primaryBorder,
    backgroundColor: Colors.primarySoft,
  },
  userRowPressed: {
    backgroundColor: Colors.cardHover,
  },
  userAvatar: {
    width: 38,
    height: 38,
    borderRadius: Radii.md,
    borderCurve: "continuous",
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  userAvatarInitial: {
    fontSize: 15,
    fontWeight: "800",
  },
  userRowLeft: {
    flex: 1,
    gap: 3,
  },
  userRowName: {
    fontSize: 14,
    fontWeight: "700",
    color: Colors.textPrimary,
  },
  userMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexWrap: "wrap",
  },
  userRowEmail: {
    fontSize: 12,
    color: Colors.textSecondary,
    flexShrink: 1,
  },
  roleBadge: {
    borderWidth: 1,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: Radii.pill,
    borderCurve: "continuous",
  },
  roleBadgeText: {
    fontSize: 9.5,
    fontWeight: "700",
    letterSpacing: 0.3,
  },
  userRowRight: {
    alignItems: "center",
    justifyContent: "center",
  },
});
