import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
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
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "../../context/AuthContext";
import { CardElevation, Colors, Radii } from "../../constants/theme";
import {
  ApiError,
  createGroupOrBroadcast,
  fetchConversations,
  fetchKeyBackups,
  getOrCreateDm,
  searchChatUsers,
  updateDmSettings,
} from "../../services/api";
import {
  decryptMessageWithCache,
  getKeyBackupUiStatus,
  getLocalPrivateKey,
  getOrFetchPeerPublicKey,
  hasLocalPrivateKey,
  isValidBackupSecret,
  setupNewDeviceE2EE,
  subscribeBackupStatus,
  unlockDeviceFromBackup,
  type KeyBackupUiStatus,
} from "../../services/chatCrypto";
import {
  getCachedConversations,
  upsertConversations,
} from "../../services/chatDb";
import { chatSocket } from "../../services/chatSocket";
import type {
  ConversationItem,
  KeyBackupOut,
  UserSearchResult,
} from "../../types/chat";

type InboxTab = "groups" | "dms";
type ComposeMode = "dm" | "group" | "broadcast";

function formatConversationTime(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function getConversationPreview(conv: ConversationItem): string {
  if (!conv.latest_message) {
    return conv.type === "broadcast"
      ? "Official announcement channel"
      : "No messages yet";
  }
  if (conv.latest_message.deleted_at) {
    return "This message was deleted";
  }
  if (conv.latest_message.body !== null) {
    return conv.latest_message.body;
  }
  return conv.is_e2ee ? "Encrypted message" : "Message";
}

interface ConversationRowProps {
  conv: ConversationItem;
  showDmDisabledBadge: boolean;
  latestTickStatus: "sent" | "delivered" | "read" | null;
  onPress: (conv: ConversationItem) => void;
}

const ConversationRow = React.memo(function ConversationRow({
  conv,
  showDmDisabledBadge,
  latestTickStatus,
  onPress,
}: ConversationRowProps) {
  const isBroadcast = conv.type === "broadcast";
  const isOnlineDm = conv.type === "dm" && Boolean(conv.peer_is_online);
  const displayTitle = conv.peer?.full_name || conv.title || "Conversation";
  const timestamp = formatConversationTime(
    conv.latest_message?.created_at || conv.created_at
  );

  return (
    <Pressable
      style={({ pressed }) => [styles.convCard, pressed && styles.pressed]}
      onPress={() => onPress(conv)}
    >
      <View
        style={[
          styles.convIconBox,
          isBroadcast
            ? styles.broadcastIconBox
            : conv.is_e2ee
              ? styles.dmIconBox
              : styles.groupIconBox,
        ]}
      >
        <Ionicons
          name={
            isBroadcast
              ? "megaphone"
              : conv.is_e2ee
                ? "lock-closed"
                : "people"
          }
          size={20}
          color={
            isBroadcast ? "#F59E0B" : conv.is_e2ee ? "#10B981" : "#38BDF8"
          }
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
              name="notifications-off"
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
                  latestTickStatus === "read" ? "#38BDF8" : Colors.textMuted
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
          {showDmDisabledBadge && (
            <View style={styles.dmDisabledPill}>
              <Text style={styles.dmDisabledPillText}>DMs disabled</Text>
            </View>
          )}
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
  const { user, setDmEnabledLocal } = useAuth();

  const [activeTab, setActiveTab] = useState<InboxTab>("groups");
  const [groups, setGroups] = useState<ConversationItem[]>([]);
  const [dms, setDms] = useState<ConversationItem[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [dmUnlocked, setDmUnlocked] = useState(false);
  const [backupStatus, setBackupStatus] = useState<KeyBackupUiStatus>("none");

  // Faculty DM toggle state
  const [isTogglingDm, setIsTogglingDm] = useState(false);

  // E2EE Setup / Unlock Modal state
  const [e2eeModalOpen, setE2eeModalOpen] = useState(false);
  const [e2eeChecking, setE2eeChecking] = useState(false);
  const [existingPinBackup, setExistingPinBackup] =
    useState<KeyBackupOut | null>(null);
  const [secretInput, setSecretInput] = useState("");
  const [secretConfirm, setSecretConfirm] = useState("");
  const [e2eeError, setE2eeError] = useState<string | null>(null);
  const [e2eeSubmitting, setE2eeSubmitting] = useState(false);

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

  const isFacultyOrAdmin =
    user?.role === "staff" ||
    user?.role === "head" ||
    user?.role === "admin" ||
    user?.role === "super_admin";

  const isFacultyOnly = user?.role === "staff" || user?.role === "head";
  const isSuperAdmin = user?.role === "super_admin";

  const decryptConversationList = useCallback(
    async (items: ConversationItem[]): Promise<ConversationItem[]> => {
      if (!user) return items;
      const privKey = await getLocalPrivateKey(user.id);
      if (!privKey) return items;

      return Promise.all(
        items.map(async (conv) => {
          if (
            !conv.is_e2ee ||
            !conv.latest_message ||
            conv.latest_message.body !== null ||
            !conv.peer
          ) {
            return conv;
          }
          const peerPub = await getOrFetchPeerPublicKey(conv.peer.id);
          if (!peerPub) return conv;

          const decryptedMsg = decryptMessageWithCache({
            message: conv.latest_message,
            peerPublicKeyB64: peerPub,
            myPrivateKey: privKey,
          });
          if (decryptedMsg === conv.latest_message) return conv;

          return {
            ...conv,
            latest_message: decryptedMsg,
          };
        })
      );
    },
    [user]
  );

  const loadConversations = useCallback(
    async (tab: InboxTab, showLoader = false) => {
      if (!user) return;
      if (showLoader) setIsLoading(true);

      try {
        const cached = await getCachedConversations(tab);
        if (cached.length > 0) {
          const withDecrypted =
            tab === "dms" ? await decryptConversationList(cached) : cached;
          if (tab === "groups") setGroups(withDecrypted);
          else setDms(withDecrypted);
          setIsLoading(false);
          // Yield a frame after cached hydration so tab switch renders smoothly
          await new Promise<void>((resolve) =>
            requestAnimationFrame(() => resolve())
          );
        }

        const res = await fetchConversations(tab);
        const processed =
          tab === "dms"
            ? await decryptConversationList(res.conversations)
            : res.conversations;

        if (tab === "groups") setGroups(processed);
        else setDms(processed);
        await upsertConversations(tab, processed);
      } catch (err) {
        console.warn(`Failed to load ${tab} conversations:`, err);
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [user, decryptConversationList]
  );

  const checkAndPromptE2EE = useCallback(async () => {
    if (!user) return;
    const hasKey = await hasLocalPrivateKey(user.id);
    setDmUnlocked(hasKey);
    if (hasKey) return;

    setE2eeChecking(true);
    setE2eeError(null);
    setSecretInput("");
    setSecretConfirm("");
    setE2eeModalOpen(true);

    try {
      const res = await fetchKeyBackups();
      const pinBackup =
        res.backups.find((b) => b.method === "pin") ?? null;
      setExistingPinBackup(pinBackup);
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) {
        setE2eeError(err.message);
      } else {
        setExistingPinBackup(null);
      }
    } finally {
      setE2eeChecking(false);
    }
  }, [user]);

  useFocusEffect(
    useCallback(() => {
      void loadConversations(activeTab, true);
      if (user) {
        void hasLocalPrivateKey(user.id).then(setDmUnlocked);
        void getKeyBackupUiStatus(user.id).then(setBackupStatus);
      }
    }, [activeTab, loadConversations, user])
  );

  useEffect(() => {
    if (!user) return undefined;
    return subscribeBackupStatus((uid, nextStatus) => {
      if (uid === user.id) {
        setBackupStatus(nextStatus);
      }
    });
  }, [user]);

  useEffect(() => {
    const unsub = chatSocket.subscribe((event) => {
      if (event.type === "user_dm_status") {
        setDms((prev) =>
          prev.map((c) => {
            if ((c.peer_user_id ?? c.peer?.id) !== event.user_id) return c;
            return {
              ...c,
              peer_dm_enabled: event.dm_enabled,
              peer: c.peer
                ? { ...c.peer, dm_enabled: event.dm_enabled }
                : null,
            };
          })
        );
        return;
      }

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
        const markDeletedInList = (prev: ConversationItem[]) =>
          prev.map((c) => {
            if (
              c.id !== event.conversation_id ||
              !c.latest_message ||
              c.latest_message.id !== event.message_id
            ) {
              return c;
            }
            return {
              ...c,
              latest_message: {
                ...c.latest_message,
                body: null,
                body_ciphertext: "",
                deleted_at: event.deleted_at,
                deleted_by: event.deleted_by,
                reactions: [],
              },
            };
          });
        setGroups(markDeletedInList);
        setDms(markDeletedInList);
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
      const targetTab: InboxTab = incoming.is_e2ee ? "dms" : "groups";

      const updateList = (prev: ConversationItem[]) => {
        const idx = prev.findIndex((c) => c.id === incoming.conversation_id);
        if (idx < 0) {
          void loadConversations(targetTab, false);
          return prev;
        }
        const existing = prev[idx];
        const isDuplicateLatest = existing.latest_message?.id === incoming.id;
        const isFromOther = incoming.sender_id !== user?.id;
        const updated: ConversationItem = {
          ...existing,
          unread_count:
            isFromOther && !isDuplicateLatest
              ? existing.unread_count + 1
              : existing.unread_count,
          latest_message: {
            ...incoming,
            body: incoming.body ?? existing.latest_message?.body ?? null,
          },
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

  const handleCompleteE2EE = async () => {
    if (!user) return;
    setE2eeError(null);

    if (!isValidBackupSecret(secretInput)) {
      setE2eeError(
        "Enter at least 6 digits (PIN) or 8 characters (passphrase)."
      );
      return;
    }

    if (!existingPinBackup && secretInput.trim() !== secretConfirm.trim()) {
      setE2eeError("Passphrase / PIN entries do not match.");
      return;
    }

    setE2eeSubmitting(true);
    // Yield one frame so the button spinner renders smoothly before scrypt runs
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => setTimeout(resolve, 0))
    );
    try {
      if (existingPinBackup) {
        await unlockDeviceFromBackup({
          userId: user.id,
          wrappedPrivateKeyB64: existingPinBackup.wrapped_private_key,
          saltB64: existingPinBackup.salt,
          secret: secretInput.trim(),
        });
      } else {
        await setupNewDeviceE2EE(user.id, secretInput.trim());
      }
      setDmUnlocked(true);
      setE2eeModalOpen(false);
      await loadConversations("dms", false);
    } catch (err) {
      setE2eeError(
        err instanceof Error ? err.message : "Failed to unlock DM encryption."
      );
    } finally {
      setE2eeSubmitting(false);
    }
  };

  const handleToggleDm = async (nextVal: boolean) => {
    if (isTogglingDm) return;
    setIsTogglingDm(true);
    setDmEnabledLocal(nextVal);
    try {
      const res = await updateDmSettings(nextVal);
      setDmEnabledLocal(res.dm_enabled);
    } catch {
      setDmEnabledLocal(!nextVal);
    } finally {
      setIsTogglingDm(false);
    }
  };

  const openComposeModal = () => {
    setComposeMode(activeTab === "dms" ? "dm" : "group");
    setGroupTitle("");
    setUserSearchText("");
    setSelectedMembers([]);
    setComposeError(null);
    setComposeOpen(true);
  };

  const navigateToConversation = useCallback(
    (conv: ConversationItem) => {
      router.push({
        pathname: "/chat/[id]",
        params: {
          id: conv.id,
          title: conv.peer?.full_name || conv.title || "Conversation",
          type: conv.type,
          is_e2ee: conv.is_e2ee ? "1" : "0",
          my_role: conv.my_role,
          peer_id: conv.peer?.id || conv.peer_user_id || "",
          peer_name: conv.peer?.full_name || "",
          peer_role: conv.peer?.role || "",
          peer_account_type:
            conv.peer_account_type ||
            (conv.peer?.role && conv.peer.role !== "student"
              ? "faculty"
              : "student"),
          peer_dm_enabled:
            (conv.peer_dm_enabled ?? conv.peer?.dm_enabled ?? true) ? "1" : "0",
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
    setSelectedMembers((prev) =>
      prev.some((m) => m.id === target.id)
        ? prev.filter((m) => m.id !== target.id)
        : [...prev, target]
    );
  };

  const handleCreateGroupOrBroadcast = async () => {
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

  const isStudentUser = user?.account_type === "student";

  const renderConversationRow = useCallback(
    ({ item }: { item: ConversationItem }) => {
      const isFacultyPeer =
        item.peer_account_type === "faculty" ||
        (item.peer?.role !== undefined && item.peer.role !== "student");
      const peerDmDisabled =
        item.peer_dm_enabled === false || item.peer?.dm_enabled === false;

      let latestTickStatus: "sent" | "delivered" | "read" | null = null;
      const latest = item.latest_message;
      if (latest && !latest.deleted_at && latest.sender_id === user?.id) {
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
          showDmDisabledBadge={Boolean(
            isStudentUser && item.type === "dm" && isFacultyPeer && peerDmDisabled
          )}
          latestTickStatus={latestTickStatus}
          onPress={navigateToConversation}
        />
      );
    },
    [isStudentUser, user?.id, navigateToConversation]
  );

  const handleRefresh = useCallback(() => {
    setIsRefreshing(true);
    void loadConversations(activeTab, false);
  }, [activeTab, loadConversations]);

  return (
    <SafeAreaView style={styles.safeArea}>
      {/* Header */}
      <View style={styles.header}>
        <View style={styles.headerTitleRow}>
          <Text style={styles.headerTitle}>Messages</Text>
          {activeTab === "dms" &&
            dmUnlocked &&
            (backupStatus === "pending" || backupStatus === "active") && (
              <View
                style={[
                  styles.backupPill,
                  backupStatus === "pending"
                    ? styles.backupPillPending
                    : styles.backupPillActive,
                ]}
              >
                {backupStatus === "pending" ? (
                  <ActivityIndicator size="small" color="#F59E0B" />
                ) : (
                  <Ionicons name="cloud-done" size={12} color="#10B981" />
                )}
                <Text
                  style={[
                    styles.backupPillText,
                    backupStatus === "pending"
                      ? styles.backupPillTextPending
                      : styles.backupPillTextActive,
                  ]}
                >
                  {backupStatus === "pending"
                    ? "Backing up keys..."
                    : "Backup active"}
                </Text>
              </View>
            )}
        </View>
        <View style={styles.headerActions}>
          {isSuperAdmin && (
            <Pressable
              style={({ pressed }) => [
                styles.reportsButton,
                pressed && styles.pressed,
              ]}
              onPress={() => router.push("/moderation-reports")}
              hitSlop={8}
            >
              <Ionicons name="shield-half" size={15} color="#F43F5E" />
              <Text style={styles.reportsButtonText}>Reports</Text>
            </Pressable>
          )}
          <Pressable
            style={({ pressed }) => [
              styles.composeButton,
              pressed && styles.pressed,
            ]}
            onPress={openComposeModal}
            hitSlop={8}
          >
            <Ionicons name="create-outline" size={20} color="#38BDF8" />
          </Pressable>
        </View>
      </View>

      {/* Top Segmented Control */}
      <View style={styles.segmentedWrapper}>
        <Pressable
          style={[
            styles.segmentButton,
            activeTab === "groups" && styles.segmentButtonActive,
          ]}
          onPress={() => setActiveTab("groups")}
        >
          <Ionicons
            name="people-outline"
            size={16}
            color={activeTab === "groups" ? "#0A0F1D" : "#94A3B8"}
          />
          <Text
            style={[
              styles.segmentText,
              activeTab === "groups" && styles.segmentTextActive,
            ]}
          >
            Groups & Broadcasts
          </Text>
        </Pressable>

        <Pressable
          style={[
            styles.segmentButton,
            activeTab === "dms" && styles.segmentButtonActive,
          ]}
          onPress={() => {
            setActiveTab("dms");
            void checkAndPromptE2EE();
          }}
        >
          <Ionicons
            name="lock-closed-outline"
            size={15}
            color={activeTab === "dms" ? "#0A0F1D" : "#94A3B8"}
          />
          <Text
            style={[
              styles.segmentText,
              activeTab === "dms" && styles.segmentTextActive,
            ]}
          >
            Direct Messages
          </Text>
        </Pressable>
      </View>

      {/* Faculty DM Control Bar */}
      {activeTab === "dms" && isFacultyOnly && (
        <View style={styles.facultyToggleBar}>
          <View style={styles.facultyToggleTextWrap}>
            <Text style={styles.facultyToggleTitle}>Allow Student DMs</Text>
            <Text style={styles.facultyToggleSub}>
              {user?.dm_enabled
                ? "Students can start new encrypted DMs with you"
                : "New student DM requests are blocked"}
            </Text>
          </View>
          <Switch
            value={Boolean(user?.dm_enabled)}
            onValueChange={handleToggleDm}
            disabled={isTogglingDm}
            trackColor={{ false: "#1E293B", true: "rgba(56, 189, 248, 0.4)" }}
            thumbColor={user?.dm_enabled ? "#38BDF8" : "#64748B"}
          />
        </View>
      )}

      {/* E2EE Unlock Banner if dismissed */}
      {activeTab === "dms" && !dmUnlocked && (
        <Pressable
          style={styles.unlockBanner}
          onPress={() => void checkAndPromptE2EE()}
        >
          <Ionicons name="key-outline" size={18} color="#F59E0B" />
          <Text style={styles.unlockBannerText}>
            End-to-end encrypted DMs are locked on this device. Tap to unlock.
          </Text>
          <Ionicons name="chevron-forward" size={16} color="#F59E0B" />
        </Pressable>
      )}

      {/* Search Bar */}
      <View style={styles.searchContainer}>
        <Ionicons name="search-outline" size={18} color="#64748B" />
        <TextInput
          style={styles.searchInput}
          placeholder={
            activeTab === "groups"
              ? "Filter groups or broadcasts..."
              : "Filter direct messages..."
          }
          placeholderTextColor="#64748B"
          value={searchQuery}
          onChangeText={setSearchQuery}
        />
        {searchQuery.length > 0 && (
          <Pressable onPress={() => setSearchQuery("")} hitSlop={8}>
            <Ionicons name="close-circle" size={16} color="#64748B" />
          </Pressable>
        )}
      </View>

      {/* Conversations List */}
      {isLoading && filteredList.length === 0 ? (
        <View style={styles.centeredBox}>
          <ActivityIndicator size="small" color="#38BDF8" />
          <Text style={styles.loadingText}>Syncing conversations...</Text>
        </View>
      ) : (
        <FlatList
          data={filteredList}
          keyExtractor={convKeyExtractor}
          renderItem={renderConversationRow}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          removeClippedSubviews={Platform.OS !== "web"}
          maxToRenderPerBatch={15}
          windowSize={7}
          initialNumToRender={12}
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={handleRefresh}
              tintColor="#38BDF8"
            />
          }
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <View style={styles.emptyIconCircle}>
                <Ionicons
                  name={
                    activeTab === "groups"
                      ? "megaphone-outline"
                      : "lock-closed-outline"
                  }
                  size={34}
                  color="#38BDF8"
                />
              </View>
              <Text style={styles.emptyTitle}>
                {activeTab === "groups"
                  ? "No Groups or Broadcasts"
                  : "No Direct Messages"}
              </Text>
              <Text style={styles.emptySubtitle}>
                {activeTab === "groups"
                  ? "Create a class group or wait for official faculty broadcasts."
                  : "Tap the compose button above to start an encrypted conversation."}
              </Text>
            </View>
          }
        />
      )}

      {/* E2EE Setup / Unlock Modal */}
      <Modal
        visible={e2eeModalOpen}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setE2eeModalOpen(false)}
      >
        <SafeAreaView style={styles.modalSafeArea}>
          <KeyboardAvoidingView
            style={styles.flexOne}
            behavior={Platform.OS === "ios" ? "padding" : "height"}
          >
            <View style={styles.modalHeader}>
              <Pressable onPress={() => setE2eeModalOpen(false)} hitSlop={8}>
                <Text style={styles.modalCancelText}>Later</Text>
              </Pressable>
              <Text style={styles.modalTitle}>
                {existingPinBackup ? "Unlock DMs" : "Protect Your DMs"}
              </Text>
              <View style={{ width: 42 }} />
            </View>

            <ScrollView
              contentContainerStyle={styles.modalBody}
              keyboardShouldPersistTaps="handled"
            >
              {e2eeChecking ? (
                <View style={styles.centeredBox}>
                  <ActivityIndicator size="small" color="#38BDF8" />
                  <Text style={styles.loadingText}>
                    Checking encrypted key backups...
                  </Text>
                </View>
              ) : (
                <>
                  <View style={styles.e2eeHero}>
                    <View style={styles.e2eeHeroIcon}>
                      <Ionicons
                        name={existingPinBackup ? "key" : "shield-checkmark"}
                        size={28}
                        color="#10B981"
                      />
                    </View>
                    <Text style={styles.e2eeHeroTitle}>
                      {existingPinBackup
                        ? "Unlock Encrypted Messages"
                        : "Set Up End-to-End Encryption"}
                    </Text>
                    <Text style={styles.e2eeHeroDesc}>
                      {existingPinBackup
                        ? "Enter your Chat PIN or Passphrase to decrypt your private key on this device."
                        : "Create a 6+ digit PIN or 8+ character passphrase. Your private key stays wrapped and encrypted."}
                    </Text>
                  </View>

                  {e2eeError && (
                    <View style={styles.errorBanner}>
                      <Ionicons name="alert-circle" size={16} color="#EF4444" />
                      <Text style={styles.errorBannerText}>{e2eeError}</Text>
                    </View>
                  )}

                  <View style={styles.inputGroup}>
                    <Text style={styles.inputLabel}>
                      {existingPinBackup
                        ? "Chat PIN or Passphrase"
                        : "Create PIN (6+ digits) or Passphrase (8+ chars)"}
                    </Text>
                    <TextInput
                      style={styles.modalInput}
                      placeholder="Enter PIN or passphrase"
                      placeholderTextColor="#64748B"
                      secureTextEntry
                      value={secretInput}
                      onChangeText={setSecretInput}
                      autoCapitalize="none"
                    />
                  </View>

                  {!existingPinBackup && (
                    <View style={styles.inputGroup}>
                      <Text style={styles.inputLabel}>
                        Confirm PIN / Passphrase
                      </Text>
                      <TextInput
                        style={styles.modalInput}
                        placeholder="Re-enter PIN or passphrase"
                        placeholderTextColor="#64748B"
                        secureTextEntry
                        value={secretConfirm}
                        onChangeText={setSecretConfirm}
                        autoCapitalize="none"
                      />
                    </View>
                  )}

                  <Pressable
                    style={({ pressed }) => [
                      styles.primaryBtn,
                      pressed && styles.pressed,
                      e2eeSubmitting && styles.disabledBtn,
                    ]}
                    onPress={handleCompleteE2EE}
                    disabled={e2eeSubmitting}
                  >
                    {e2eeSubmitting ? (
                      <ActivityIndicator size="small" color="#0A0F1D" />
                    ) : (
                      <Text style={styles.primaryBtnText}>
                        {existingPinBackup
                          ? "Unlock Encrypted DMs"
                          : "Enable E2EE & Back Up Key"}
                      </Text>
                    )}
                  </Pressable>

                  <View style={styles.comingSoonRow}>
                    <Ionicons
                      name="finger-print-outline"
                      size={18}
                      color="#64748B"
                    />
                    <Text style={styles.comingSoonText}>
                      Passkey unlock — coming soon
                    </Text>
                  </View>
                </>
              )}
            </ScrollView>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>

      {/* New Chat / New Group Modal */}
      <Modal
        visible={composeOpen}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setComposeOpen(false)}
      >
        <SafeAreaView style={styles.modalSafeArea}>
          <KeyboardAvoidingView
            style={styles.flexOne}
            behavior={Platform.OS === "ios" ? "padding" : "height"}
          >
            <View style={styles.modalHeader}>
              <Pressable onPress={() => setComposeOpen(false)} hitSlop={8}>
                <Text style={styles.modalCancelText}>Cancel</Text>
              </Pressable>
              <Text style={styles.modalTitle}>New Conversation</Text>
              {composeMode !== "dm" ? (
                <Pressable
                  onPress={handleCreateGroupOrBroadcast}
                  disabled={composeSubmitting}
                  style={styles.createPillBtn}
                >
                  {composeSubmitting ? (
                    <ActivityIndicator size="small" color="#0A0F1D" />
                  ) : (
                    <Text style={styles.createPillText}>Create</Text>
                  )}
                </Pressable>
              ) : (
                <View style={{ width: 52 }} />
              )}
            </View>

            <View style={styles.composeModeRow}>
              <Pressable
                style={[
                  styles.modeChip,
                  composeMode === "dm" && styles.modeChipActive,
                ]}
                onPress={() => {
                  setComposeMode("dm");
                  setComposeError(null);
                }}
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
                style={[
                  styles.modeChip,
                  composeMode === "group" && styles.modeChipActive,
                ]}
                onPress={() => {
                  setComposeMode("group");
                  setComposeError(null);
                }}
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

              {isFacultyOrAdmin && (
                <Pressable
                  style={[
                    styles.modeChip,
                    composeMode === "broadcast" && styles.modeChipActive,
                  ]}
                  onPress={() => {
                    setComposeMode("broadcast");
                    setComposeError(null);
                  }}
                >
                  <Text
                    style={[
                      styles.modeChipText,
                      composeMode === "broadcast" && styles.modeChipTextActive,
                    ]}
                  >
                    Broadcast
                  </Text>
                </Pressable>
              )}
            </View>

            {composeError && (
              <View style={[styles.errorBanner, { marginHorizontal: 18 }]}>
                <Ionicons name="alert-circle" size={16} color="#EF4444" />
                <Text style={styles.errorBannerText}>{composeError}</Text>
              </View>
            )}

            {composeMode !== "dm" && (
              <View style={{ paddingHorizontal: 18, paddingTop: 10, gap: 8 }}>
                <TextInput
                  style={styles.modalInput}
                  placeholder={
                    composeMode === "broadcast"
                      ? "Broadcast channel title (e.g. SOET Notices)"
                      : "Group name (e.g. TY CSE Project)"
                  }
                  placeholderTextColor="#64748B"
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

            <View style={[styles.searchContainer, { marginTop: 12 }]}>
              <Ionicons name="search-outline" size={18} color="#64748B" />
              <TextInput
                style={styles.searchInput}
                placeholder="Search by name, email, or PRN..."
                placeholderTextColor="#64748B"
                value={userSearchText}
                onChangeText={setUserSearchText}
              />
            </View>

            <ScrollView
              contentContainerStyle={styles.userListContent}
              keyboardShouldPersistTaps="handled"
            >
              {searchingUsers ? (
                <ActivityIndicator
                  size="small"
                  color="#38BDF8"
                  style={{ marginTop: 20 }}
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
                  const dmBlocked =
                    composeMode === "dm" &&
                    user?.role === "student" &&
                    (target.role === "staff" || target.role === "head") &&
                    !target.dm_enabled;

                  return (
                    <Pressable
                      key={target.id}
                      style={({ pressed }) => [
                        styles.userRow,
                        isSelected && styles.userRowSelected,
                        pressed && styles.pressed,
                      ]}
                      disabled={composeSubmitting}
                      onPress={() => {
                        if (composeMode === "dm") {
                          void handleSelectDmUser(target);
                        } else {
                          toggleMemberSelection(target);
                        }
                      }}
                    >
                      <View style={styles.userRowLeft}>
                        <Text style={styles.userRowName}>{target.name}</Text>
                        <Text style={styles.userRowEmail}>
                          {target.email} • {target.role.toUpperCase()}
                        </Text>
                      </View>
                      <View style={styles.userRowRight}>
                        {dmBlocked ? (
                          <View style={styles.dmOffBadge}>
                            <Text style={styles.dmOffBadgeText}>DMs off</Text>
                          </View>
                        ) : composeMode === "dm" ? (
                          <Ionicons
                            name={
                              target.has_public_key
                                ? "lock-closed"
                                : "chatbubble-outline"
                            }
                            size={18}
                            color={
                              target.has_public_key ? "#10B981" : "#64748B"
                            }
                          />
                        ) : (
                          <Ionicons
                            name={
                              isSelected
                                ? "checkmark-circle"
                                : "ellipse-outline"
                            }
                            size={22}
                            color={isSelected ? "#38BDF8" : "#475569"}
                          />
                        )}
                      </View>
                    </Pressable>
                  );
                })
              )}
            </ScrollView>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>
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
    transform: [{ scale: 0.99 }],
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 10,
  },
  headerTitle: {
    fontSize: 24,
    fontWeight: "700",
    color: Colors.textPrimary,
    letterSpacing: -0.4,
  },
  headerTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    flex: 1,
  },
  backupPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 10,
    borderWidth: 1,
  },
  backupPillPending: {
    backgroundColor: "rgba(245, 158, 11, 0.12)",
    borderColor: "rgba(245, 158, 11, 0.3)",
  },
  backupPillActive: {
    backgroundColor: "rgba(16, 185, 129, 0.12)",
    borderColor: "rgba(16, 185, 129, 0.3)",
  },
  backupPillText: {
    fontSize: 11,
    fontWeight: "600",
  },
  backupPillTextPending: {
    color: "#FDE68A",
  },
  backupPillTextActive: {
    color: "#10B981",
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
    backgroundColor: "rgba(244, 63, 94, 0.12)",
    borderWidth: 1,
    borderColor: "rgba(244, 63, 94, 0.3)",
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 12,
  },
  reportsButtonText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#F43F5E",
  },
  composeButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: Colors.card,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: Colors.border,
  },
  segmentedWrapper: {
    flexDirection: "row",
    backgroundColor: Colors.card,
    borderRadius: Radii.md,
    padding: 4,
    marginHorizontal: 18,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: Colors.border,
    gap: 4,
  },
  segmentButton: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 9,
    borderRadius: Radii.sm,
  },
  segmentButtonActive: {
    backgroundColor: Colors.primary,
  },
  segmentText: {
    fontSize: 12,
    fontWeight: "600",
    color: Colors.textSecondary,
  },
  segmentTextActive: {
    color: Colors.inkOnAccent,
    fontWeight: "700",
  },
  facultyToggleBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#111827",
    borderWidth: 1,
    borderColor: "#1E293B",
    borderRadius: 14,
    marginHorizontal: 18,
    marginBottom: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  facultyToggleTextWrap: {
    flex: 1,
    marginRight: 10,
  },
  facultyToggleTitle: {
    fontSize: 13,
    fontWeight: "600",
    color: "#F8FAFC",
  },
  facultyToggleSub: {
    fontSize: 11,
    color: "#94A3B8",
    marginTop: 1,
  },
  unlockBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "rgba(245, 158, 11, 0.12)",
    borderWidth: 1,
    borderColor: "rgba(245, 158, 11, 0.3)",
    borderRadius: 12,
    marginHorizontal: 18,
    marginBottom: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  unlockBannerText: {
    flex: 1,
    fontSize: 12,
    color: "#FDE68A",
    fontWeight: "500",
  },
  searchContainer: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#111827",
    borderWidth: 1,
    borderColor: "#1E293B",
    marginHorizontal: 18,
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 44,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    color: "#F8FAFC",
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
    color: "#94A3B8",
  },
  emptyContainer: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 28,
    paddingTop: 50,
  },
  emptyIconCircle: {
    width: 68,
    height: 68,
    borderRadius: 22,
    backgroundColor: "rgba(56, 189, 248, 0.1)",
    borderWidth: 1,
    borderColor: "rgba(56, 189, 248, 0.25)",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 14,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: "700",
    color: "#F8FAFC",
    marginBottom: 6,
  },
  emptySubtitle: {
    fontSize: 13,
    color: "#94A3B8",
    textAlign: "center",
    lineHeight: 19,
  },
  convCard: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radii.lg,
    padding: 13,
    gap: 12,
    ...CardElevation,
  },
  convIconBox: {
    width: 46,
    height: 46,
    borderRadius: Radii.md,
    alignItems: "center",
    justifyContent: "center",
  },
  groupIconBox: {
    backgroundColor: Colors.primarySoft,
  },
  broadcastIconBox: {
    backgroundColor: Colors.goldSoft,
  },
  dmIconBox: {
    backgroundColor: Colors.emeraldSoft,
  },
  onlineDot: {
    position: "absolute",
    right: -2,
    bottom: -2,
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: "#10B981",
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
    color: Colors.primary,
    fontWeight: "600",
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
    fontWeight: "500",
  },
  dmDisabledPill: {
    backgroundColor: Colors.cardMuted,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  dmDisabledPillText: {
    fontSize: 10,
    fontWeight: "600",
    color: Colors.textMuted,
  },
  unreadBadge: {
    backgroundColor: "#38BDF8",
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    paddingHorizontal: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  unreadBadgeText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#0A0F1D",
  },
  // Modals
  modalSafeArea: {
    flex: 1,
    backgroundColor: "#0A0F1D",
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: "#1E293B",
  },
  modalCancelText: {
    fontSize: 15,
    color: "#94A3B8",
    fontWeight: "500",
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: "700",
    color: "#F8FAFC",
  },
  modalBody: {
    padding: 20,
    gap: 18,
  },
  e2eeHero: {
    alignItems: "center",
    gap: 8,
    paddingVertical: 8,
  },
  e2eeHeroIcon: {
    width: 60,
    height: 60,
    borderRadius: 20,
    backgroundColor: "rgba(16, 185, 129, 0.12)",
    borderWidth: 1,
    borderColor: "rgba(16, 185, 129, 0.3)",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  e2eeHeroTitle: {
    fontSize: 18,
    fontWeight: "700",
    color: "#F8FAFC",
    textAlign: "center",
  },
  e2eeHeroDesc: {
    fontSize: 13,
    color: "#94A3B8",
    textAlign: "center",
    lineHeight: 19,
  },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "rgba(239, 68, 68, 0.12)",
    borderWidth: 1,
    borderColor: "rgba(239, 68, 68, 0.35)",
    borderRadius: 12,
    padding: 12,
  },
  errorBannerText: {
    flex: 1,
    fontSize: 13,
    color: "#FCA5A5",
  },
  inputGroup: {
    gap: 6,
  },
  inputLabel: {
    fontSize: 12,
    fontWeight: "600",
    color: "#CBD5E1",
  },
  modalInput: {
    backgroundColor: "#111827",
    borderWidth: 1,
    borderColor: "#1E293B",
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
    color: "#F8FAFC",
  },
  primaryBtn: {
    backgroundColor: "#38BDF8",
    borderRadius: 14,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
  },
  disabledBtn: {
    opacity: 0.6,
  },
  primaryBtnText: {
    fontSize: 14,
    fontWeight: "700",
    color: "#0A0F1D",
  },
  comingSoonRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#1E293B",
    backgroundColor: "#111827",
    opacity: 0.65,
  },
  comingSoonText: {
    fontSize: 13,
    color: "#94A3B8",
    fontWeight: "500",
  },
  composeModeRow: {
    flexDirection: "row",
    paddingHorizontal: 18,
    paddingTop: 12,
    gap: 8,
  },
  modeChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: "#111827",
    borderWidth: 1,
    borderColor: "#1E293B",
  },
  modeChipActive: {
    backgroundColor: "rgba(56, 189, 248, 0.15)",
    borderColor: "#38BDF8",
  },
  modeChipText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#94A3B8",
  },
  modeChipTextActive: {
    color: "#38BDF8",
  },
  createPillBtn: {
    backgroundColor: "#38BDF8",
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 10,
    minWidth: 64,
    alignItems: "center",
  },
  createPillText: {
    fontSize: 13,
    fontWeight: "700",
    color: "#0A0F1D",
  },
  selectedCountText: {
    fontSize: 12,
    color: "#38BDF8",
    fontWeight: "600",
  },
  userListContent: {
    padding: 18,
    gap: 8,
  },
  emptySearchText: {
    fontSize: 13,
    color: "#64748B",
    textAlign: "center",
    marginTop: 24,
  },
  userRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#111827",
    borderWidth: 1,
    borderColor: "#1E293B",
    borderRadius: 14,
    padding: 13,
    gap: 10,
  },
  userRowSelected: {
    borderColor: "#38BDF8",
    backgroundColor: "rgba(56, 189, 248, 0.08)",
  },
  userRowLeft: {
    flex: 1,
  },
  userRowName: {
    fontSize: 14,
    fontWeight: "600",
    color: "#F8FAFC",
  },
  userRowEmail: {
    fontSize: 12,
    color: "#94A3B8",
    marginTop: 2,
  },
  userRowRight: {
    alignItems: "center",
    justifyContent: "center",
  },
  dmOffBadge: {
    backgroundColor: "rgba(239, 68, 68, 0.14)",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  dmOffBadgeText: {
    fontSize: 11,
    fontWeight: "600",
    color: "#FCA5A5",
  },
});
