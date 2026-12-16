import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { CardElevation, Colors, Radii } from "../constants/theme";
import {
  addConversationMembers,
  ApiError,
  fetchConversationMembers,
  removeConversationMember,
  searchChatUsers,
  updateConversationMemberRole,
  updateConversationMute,
} from "../services/api";
import {
  removeCachedConversation,
  updateConversationMutedInCache,
} from "../services/chatDb";
import type { User } from "../types/auth";
import type {
  ConversationMemberItem,
  UserSearchResult,
} from "../types/chat";

interface ConversationInfoModalProps {
  visible: boolean;
  onClose: () => void;
  conversationId: string;
  title: string;
  convType: "group" | "broadcast";
  initialIsMuted: boolean;
  initialMyRole: string;
  currentUser: User | null;
  refreshTrigger: number;
  onMutedChanged: (isMuted: boolean) => void;
  onRoleChanged: (nextRole: string) => void;
  onLeftConversation: () => void;
}

function getCampusBadge(member: ConversationMemberItem): {
  label: string;
  bg: string;
  border: string;
  color: string;
} | null {
  if (member.user_role === "super_admin") {
    return {
      label: "Super Admin",
      bg: Colors.goldSoft,
      border: Colors.goldBorder,
      color: Colors.goldLight,
    };
  }
  if (member.user_role === "head") {
    return {
      label: "HOD",
      bg: Colors.facultySoft,
      border: Colors.facultyBorder,
      color: Colors.facultyLight,
    };
  }
  if (member.account_type === "faculty" || member.user_role === "staff") {
    return {
      label: "Faculty",
      bg: Colors.primarySoft,
      border: Colors.primaryBorder,
      color: Colors.primary,
    };
  }
  return null;
}

function isFacultyAccount(user: User | null): boolean {
  if (!user) return false;
  return (
    user.account_type === "faculty" ||
    user.role === "staff" ||
    user.role === "head" ||
    user.role === "super_admin" ||
    user.role === "admin"
  );
}

export default function ConversationInfoModal({
  visible,
  onClose,
  conversationId,
  title,
  convType,
  initialIsMuted,
  initialMyRole,
  currentUser,
  refreshTrigger,
  onMutedChanged,
  onRoleChanged,
  onLeftConversation,
}: ConversationInfoModalProps) {
  const [members, setMembers] = useState<ConversationMemberItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [muting, setMuting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isMuted = initialIsMuted;
  const myRole = initialMyRole;

  // Add members state
  const [showAddPicker, setShowAddPicker] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<UserSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [selectedUserIds, setSelectedUserIds] = useState<Set<string>>(
    new Set()
  );
  const [addRole, setAddRole] = useState<"member" | "poster">("member");
  const [submittingAdd, setSubmittingAdd] = useState(false);

  // Per-member action sheet state
  const [selectedMember, setSelectedMember] =
    useState<ConversationMemberItem | null>(null);
  const [updatingMember, setUpdatingMember] = useState(false);
  const [leaving, setLeaving] = useState(false);

  const handleClose = useCallback(() => {
    setShowAddPicker(false);
    setSearchQuery("");
    setSelectedUserIds(new Set());
    setSelectedMember(null);
    setErrorMsg(null);
    onClose();
  }, [onClose]);

  useEffect(() => {
    if (!visible || !conversationId) return;
    let active = true;
    void (async () => {
      await Promise.resolve();
      if (!active) return;
      setLoading(true);
      setErrorMsg(null);
      try {
        const data = await fetchConversationMembers(conversationId);
        if (!active) return;
        setMembers(data.members);
        onMutedChanged(data.is_muted);
        onRoleChanged(data.my_role);
      } catch (err) {
        if (!active) return;
        setErrorMsg(
          err instanceof Error ? err.message : "Failed to load members."
        );
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [visible, refreshTrigger, conversationId, onMutedChanged, onRoleChanged]);

  // Search users to add when picker is open
  useEffect(() => {
    if (!visible || !showAddPicker) return;
    let active = true;
    const timer = setTimeout(() => {
      void (async () => {
        setSearching(true);
        try {
          const res = await searchChatUsers(searchQuery.trim(), 25);
          if (!active) return;
          const existingIds = new Set(members.map((m) => m.user_id));
          setSearchResults(
            res.users.filter((u) => !existingIds.has(u.id))
          );
        } catch {
          if (active) setSearchResults([]);
        } finally {
          if (active) setSearching(false);
        }
      })();
    }, 220);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [visible, showAddPicker, searchQuery, members]);

  const canManageMembers =
    currentUser?.role === "super_admin" ||
    (convType === "group"
      ? myRole === "admin"
      : (myRole === "admin" || myRole === "poster") &&
        isFacultyAccount(currentUser));

  const canManageRoles =
    currentUser?.role === "super_admin" ||
    (convType === "group"
      ? myRole === "admin"
      : myRole === "admin" && isFacultyAccount(currentUser));

  const handleToggleMute = async (nextValue: boolean) => {
    if (muting) return;
    const prev = isMuted;
    onMutedChanged(nextValue);
    setMuting(true);
    setErrorMsg(null);
    try {
      const res = await updateConversationMute(conversationId, nextValue);
      await updateConversationMutedInCache(conversationId, res.is_muted);
      onMutedChanged(res.is_muted);
    } catch (err) {
      onMutedChanged(prev);
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to update mute setting."
      );
    } finally {
      setMuting(false);
    }
  };

  const toggleSelectCandidate = (uid: string) => {
    setSelectedUserIds((prev) => {
      const next = new Set(prev);
      if (next.has(uid)) {
        next.delete(uid);
      } else {
        next.add(uid);
      }
      return next;
    });
  };

  const handleAddSelected = async () => {
    if (selectedUserIds.size === 0 || submittingAdd) return;
    setSubmittingAdd(true);
    setErrorMsg(null);
    try {
      const roleToAssign =
        convType === "broadcast" && canManageRoles ? addRole : "member";
      const updated = await addConversationMembers(
        conversationId,
        Array.from(selectedUserIds),
        roleToAssign
      );
      setMembers(updated.members);
      setSelectedUserIds(new Set());
      setShowAddPicker(false);
      setSearchQuery("");
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError
          ? err.message
          : "Unable to add selected members."
      );
    } finally {
      setSubmittingAdd(false);
    }
  };

  const handleRoleUpdate = async (
    target: ConversationMemberItem,
    nextRole: "member" | "poster" | "admin"
  ) => {
    if (updatingMember) return;
    setUpdatingMember(true);
    setErrorMsg(null);
    try {
      const updated = await updateConversationMemberRole(
        conversationId,
        target.user_id,
        nextRole
      );
      setMembers(updated.members);
      setSelectedMember(null);
    } catch (err) {
      setSelectedMember(null);
      setErrorMsg(
        err instanceof ApiError
          ? err.message
          : "Failed to update member role."
      );
    } finally {
      setUpdatingMember(false);
    }
  };

  const handleRemoveMember = async (target: ConversationMemberItem) => {
    if (updatingMember) return;
    setUpdatingMember(true);
    setErrorMsg(null);
    try {
      const updated = await removeConversationMember(
        conversationId,
        target.user_id
      );
      setMembers(updated.members);
      setSelectedMember(null);
    } catch (err) {
      setSelectedMember(null);
      setErrorMsg(
        err instanceof ApiError ? err.message : "Failed to remove member."
      );
    } finally {
      setUpdatingMember(false);
    }
  };

  const performLeave = async () => {
    if (!currentUser || leaving) return;
    setLeaving(true);
    setErrorMsg(null);
    try {
      await removeConversationMember(conversationId, currentUser.id);
      await removeCachedConversation(conversationId);
      handleClose();
      onLeftConversation();
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : "Failed to leave conversation."
      );
    } finally {
      setLeaving(false);
    }
  };

  const handleLeavePress = () => {
    const noun = convType === "broadcast" ? "Broadcast" : "Group";
    if (Platform.OS === "web") {
      void performLeave();
      return;
    }
    Alert.alert(
      `Leave ${noun}?`,
      `You will stop receiving messages from ${title}.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: `Leave ${noun}`,
          style: "destructive",
          onPress: () => {
            void performLeave();
          },
        },
      ]
    );
  };

  const isTargetFaculty = (m: ConversationMemberItem) =>
    m.account_type === "faculty" || m.user_role !== "student";

  const canActOnMember = (m: ConversationMemberItem) => {
    if (!currentUser || m.user_id === currentUser.id) return false;
    if (!canManageMembers) return false;
    if (convType === "broadcast" && m.role === "admin" && !canManageRoles) {
      return false;
    }
    return true;
  };

  const renderMemberRow = ({ item }: { item: ConversationMemberItem }) => {
    const campusBadge = getCampusBadge(item);
    const isMe = item.user_id === currentUser?.id;
    const actionable = canActOnMember(item);
    const subtitle =
      item.designation ||
      item.department ||
      item.email;

    return (
      <Pressable
        style={({ pressed }) => [
          styles.memberRow,
          actionable && pressed && styles.memberRowPressed,
        ]}
        onPress={() => {
          if (actionable) setSelectedMember(item);
        }}
      >
        <View style={styles.memberAvatar}>
          <Text style={styles.memberAvatarText}>
            {(item.full_name || "?").charAt(0).toUpperCase()}
          </Text>
        </View>

        <View style={styles.memberInfo}>
          <View style={styles.memberNameRow}>
            <Text style={styles.memberName} numberOfLines={1}>
              {item.full_name}
              {isMe ? " (You)" : ""}
            </Text>
            {campusBadge && (
              <View
                style={[
                  styles.badge,
                  {
                    backgroundColor: campusBadge.bg,
                    borderColor: campusBadge.border,
                  },
                ]}
              >
                <Text style={[styles.badgeText, { color: campusBadge.color }]}>
                  {campusBadge.label}
                </Text>
              </View>
            )}
            {item.role === "admin" && (
              <View style={[styles.badge, styles.adminBadge]}>
                <Text style={[styles.badgeText, { color: Colors.emerald }]}>
                  Admin
                </Text>
              </View>
            )}
            {item.role === "poster" && (
              <View style={[styles.badge, styles.posterBadge]}>
                <Text style={[styles.badgeText, { color: Colors.goldLight }]}>
                  Poster
                </Text>
              </View>
            )}
          </View>
          <Text style={styles.memberSub} numberOfLines={1}>
            {subtitle}
          </Text>
        </View>

        {actionable && (
          <Ionicons
            name="ellipsis-horizontal"
            size={18}
            color={Colors.textMuted}
          />
        )}
      </Pressable>
    );
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={handleClose}
    >
      <SafeAreaView style={styles.safeArea}>
        <KeyboardAvoidingView
          style={styles.flexOne}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          {/* Header */}
          <View style={styles.header}>
            <Pressable style={styles.closeBtn} onPress={handleClose} hitSlop={8}>
              <Ionicons name="close" size={20} color={Colors.textPrimary} />
            </Pressable>
            <Text style={styles.headerTitle}>
              {convType === "broadcast" ? "Broadcast Info" : "Group Info"}
            </Text>
            <View style={{ width: 36 }} />
          </View>

          {errorMsg && (
            <View style={styles.errorBanner}>
              <Ionicons name="alert-circle" size={16} color={Colors.danger} />
              <Text style={styles.errorText}>{errorMsg}</Text>
            </View>
          )}

          <FlatList
            data={members}
            keyExtractor={(item) => item.user_id}
            renderItem={renderMemberRow}
            contentContainerStyle={styles.listContent}
            ListHeaderComponent={
              <View style={styles.topSection}>
                {/* Summary Card */}
                <View style={styles.summaryCard}>
                  <View
                    style={[
                      styles.heroIcon,
                      convType === "broadcast"
                        ? styles.heroBroadcast
                        : styles.heroGroup,
                    ]}
                  >
                    <Ionicons
                      name={convType === "broadcast" ? "megaphone" : "people"}
                      size={26}
                      color={
                        convType === "broadcast" ? Colors.gold : Colors.primary
                      }
                    />
                  </View>
                  <Text style={styles.convTitle}>{title}</Text>
                  <Text style={styles.convMeta}>
                    {convType === "broadcast"
                      ? "Broadcast Channel"
                      : "Group Chat"}{" "}
                    • {members.length}{" "}
                    {members.length === 1 ? "member" : "members"}
                  </Text>
                </View>

                {/* Mute Notifications Card */}
                <View style={styles.muteCard}>
                  <View style={styles.muteLeft}>
                    <View style={styles.muteIconBox}>
                      <Ionicons
                        name={isMuted ? "notifications-off" : "notifications"}
                        size={18}
                        color={isMuted ? Colors.gold : Colors.primary}
                      />
                    </View>
                    <View style={styles.flexOne}>
                      <Text style={styles.muteTitle}>Mute Notifications</Text>
                      <Text style={styles.muteSub}>
                        {isMuted
                          ? "Push notifications silenced for this thread"
                          : "Receive push notifications for new messages"}
                      </Text>
                    </View>
                  </View>
                  <Switch
                    value={isMuted}
                    onValueChange={(val) => void handleToggleMute(val)}
                    disabled={muting}
                    trackColor={{
                      false: Colors.border,
                      true: Colors.primaryDeep,
                    }}
                    thumbColor={isMuted ? Colors.primary : Colors.textSecondary}
                  />
                </View>

                {/* Members Section Header */}
                <View style={styles.sectionHeaderRow}>
                  <Text style={styles.sectionLabel}>
                    MEMBERS ({members.length})
                  </Text>
                  {canManageMembers && (
                    <Pressable
                      style={styles.addBtn}
                      onPress={() => setShowAddPicker((prev) => !prev)}
                    >
                      <Ionicons
                        name={showAddPicker ? "close" : "person-add-outline"}
                        size={15}
                        color={Colors.primary}
                      />
                      <Text style={styles.addBtnText}>
                        {showAddPicker ? "Close" : "Add Members"}
                      </Text>
                    </Pressable>
                  )}
                </View>

                {/* Inline Add Members Picker */}
                {showAddPicker && canManageMembers && (
                  <View style={styles.pickerCard}>
                    <View style={styles.searchBox}>
                      <Ionicons
                        name="search"
                        size={16}
                        color={Colors.textMuted}
                      />
                      <TextInput
                        style={styles.searchInput}
                        placeholder="Search students or faculty by name or email..."
                        placeholderTextColor={Colors.textMuted}
                        value={searchQuery}
                        onChangeText={setSearchQuery}
                      />
                    </View>

                    {convType === "broadcast" && canManageRoles && (
                      <View style={styles.rolePickRow}>
                        <Text style={styles.rolePickLabel}>Add as:</Text>
                        <Pressable
                          style={[
                            styles.roleChip,
                            addRole === "member" && styles.roleChipActive,
                          ]}
                          onPress={() => setAddRole("member")}
                        >
                          <Text
                            style={[
                              styles.roleChipText,
                              addRole === "member" && styles.roleChipTextActive,
                            ]}
                          >
                            Reader
                          </Text>
                        </Pressable>
                        <Pressable
                          style={[
                            styles.roleChip,
                            addRole === "poster" && styles.roleChipActive,
                          ]}
                          onPress={() => setAddRole("poster")}
                        >
                          <Text
                            style={[
                              styles.roleChipText,
                              addRole === "poster" && styles.roleChipTextActive,
                            ]}
                          >
                            Faculty Poster
                          </Text>
                        </Pressable>
                      </View>
                    )}

                    {searching ? (
                      <ActivityIndicator
                        size="small"
                        color={Colors.primary}
                        style={{ marginVertical: 12 }}
                      />
                    ) : searchResults.length === 0 ? (
                      <Text style={styles.emptySearchText}>
                        No matching users available to add.
                      </Text>
                    ) : (
                      <View style={styles.candidateList}>
                        {searchResults.slice(0, 8).map((u) => {
                          const checked = selectedUserIds.has(u.id);
                          return (
                            <Pressable
                              key={u.id}
                              style={styles.candidateRow}
                              onPress={() => toggleSelectCandidate(u.id)}
                            >
                              <View style={styles.flexOne}>
                                <Text
                                  style={styles.candidateName}
                                  numberOfLines={1}
                                >
                                  {u.name}
                                </Text>
                                <Text
                                  style={styles.candidateSub}
                                  numberOfLines={1}
                                >
                                  {u.role.toUpperCase()} • {u.email}
                                </Text>
                              </View>
                              <Ionicons
                                name={
                                  checked
                                    ? "checkbox"
                                    : "square-outline"
                                }
                                size={20}
                                color={
                                  checked ? Colors.primary : Colors.textMuted
                                }
                              />
                            </Pressable>
                          );
                        })}
                      </View>
                    )}

                    <Pressable
                      style={[
                        styles.confirmAddBtn,
                        (selectedUserIds.size === 0 || submittingAdd) &&
                          styles.btnDisabled,
                      ]}
                      disabled={selectedUserIds.size === 0 || submittingAdd}
                      onPress={() => void handleAddSelected()}
                    >
                      {submittingAdd ? (
                        <ActivityIndicator
                          size="small"
                          color={Colors.inkOnAccent}
                        />
                      ) : (
                        <Text style={styles.confirmAddBtnText}>
                          Add Selected ({selectedUserIds.size})
                        </Text>
                      )}
                    </Pressable>
                  </View>
                )}

                {loading && members.length === 0 && (
                  <ActivityIndicator
                    size="small"
                    color={Colors.primary}
                    style={{ marginVertical: 16 }}
                  />
                )}
              </View>
            }
            ListFooterComponent={
              <Pressable
                style={[styles.leaveBtn, leaving && styles.btnDisabled]}
                disabled={leaving}
                onPress={handleLeavePress}
              >
                <Ionicons
                  name="exit-outline"
                  size={18}
                  color={Colors.danger}
                />
                <Text style={styles.leaveBtnText}>
                  {leaving
                    ? "Leaving..."
                    : convType === "broadcast"
                      ? "Leave Broadcast"
                      : "Leave Group"}
                </Text>
              </Pressable>
            }
          />

          {/* Member Action Modal */}
          <Modal
            visible={selectedMember !== null}
            transparent
            animationType="fade"
            onRequestClose={() => setSelectedMember(null)}
          >
            <Pressable
              style={styles.actionOverlay}
              onPress={() => setSelectedMember(null)}
            >
              <View style={styles.actionCard}>
                {selectedMember && (
                  <>
                    <View style={styles.actionHeader}>
                      <Text style={styles.actionTitle} numberOfLines={1}>
                        {selectedMember.full_name}
                      </Text>
                      <Text style={styles.actionSub} numberOfLines={1}>
                        {selectedMember.email}
                      </Text>
                    </View>

                    {canManageRoles && convType === "group" && (
                      <>
                        <View style={styles.actionDivider} />
                        <Pressable
                          style={styles.actionBtn}
                          disabled={updatingMember}
                          onPress={() =>
                            void handleRoleUpdate(
                              selectedMember,
                              selectedMember.role === "admin"
                                ? "member"
                                : "admin"
                            )
                          }
                        >
                          <Ionicons
                            name={
                              selectedMember.role === "admin"
                                ? "shield-outline"
                                : "shield-checkmark-outline"
                            }
                            size={18}
                            color={Colors.primary}
                          />
                          <Text style={styles.actionBtnText}>
                            {selectedMember.role === "admin"
                              ? "Dismiss as Admin"
                              : "Make Group Admin"}
                          </Text>
                        </Pressable>
                      </>
                    )}

                    {canManageRoles &&
                      convType === "broadcast" &&
                      isTargetFaculty(selectedMember) && (
                        <>
                          <View style={styles.actionDivider} />
                          <Pressable
                            style={styles.actionBtn}
                            disabled={updatingMember}
                            onPress={() =>
                              void handleRoleUpdate(
                                selectedMember,
                                selectedMember.role === "poster"
                                  ? "member"
                                  : "poster"
                              )
                            }
                          >
                            <Ionicons
                              name="megaphone-outline"
                              size={18}
                              color={Colors.goldLight}
                            />
                            <Text style={styles.actionBtnText}>
                              {selectedMember.role === "poster"
                                ? "Remove Poster Access"
                                : "Make Broadcast Poster"}
                            </Text>
                          </Pressable>

                          <View style={styles.actionDivider} />
                          <Pressable
                            style={styles.actionBtn}
                            disabled={updatingMember}
                            onPress={() =>
                              void handleRoleUpdate(
                                selectedMember,
                                selectedMember.role === "admin"
                                  ? "poster"
                                  : "admin"
                              )
                            }
                          >
                            <Ionicons
                              name="shield-checkmark-outline"
                              size={18}
                              color={Colors.emerald}
                            />
                            <Text style={styles.actionBtnText}>
                              {selectedMember.role === "admin"
                                ? "Dismiss as Broadcast Admin"
                                : "Make Broadcast Admin"}
                            </Text>
                          </Pressable>
                        </>
                      )}

                    <View style={styles.actionDivider} />
                    <Pressable
                      style={styles.actionBtn}
                      disabled={updatingMember}
                      onPress={() => void handleRemoveMember(selectedMember)}
                    >
                      <Ionicons
                        name="person-remove-outline"
                        size={18}
                        color={Colors.danger}
                      />
                      <Text
                        style={[styles.actionBtnText, { color: Colors.danger }]}
                      >
                        Remove from{" "}
                        {convType === "broadcast" ? "Broadcast" : "Group"}
                      </Text>
                    </Pressable>
                  </>
                )}
              </View>
            </Pressable>
          </Modal>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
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
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
    backgroundColor: Colors.bgElevated,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: "700",
    color: Colors.textPrimary,
  },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: Colors.dangerSoft,
    borderBottomWidth: 1,
    borderBottomColor: Colors.dangerBorder,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  errorText: {
    flex: 1,
    fontSize: 12,
    color: Colors.dangerLight,
  },
  listContent: {
    padding: 16,
    paddingBottom: 40,
  },
  topSection: {
    gap: 14,
    marginBottom: 8,
  },
  summaryCard: {
    alignItems: "center",
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radii.lg,
    paddingVertical: 20,
    paddingHorizontal: 16,
    gap: 6,
    ...CardElevation,
  },
  heroIcon: {
    width: 56,
    height: 56,
    borderRadius: Radii.lg,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  heroGroup: {
    backgroundColor: Colors.primarySoft,
  },
  heroBroadcast: {
    backgroundColor: Colors.goldSoft,
  },
  convTitle: {
    fontSize: 18,
    fontWeight: "800",
    color: Colors.textPrimary,
    textAlign: "center",
  },
  convMeta: {
    fontSize: 12,
    color: Colors.textSecondary,
    fontWeight: "500",
  },
  muteCard: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radii.lg,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 10,
  },
  muteLeft: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  muteIconBox: {
    width: 36,
    height: 36,
    borderRadius: Radii.md,
    backgroundColor: Colors.cardMuted,
    alignItems: "center",
    justifyContent: "center",
  },
  muteTitle: {
    fontSize: 14,
    fontWeight: "600",
    color: Colors.textPrimary,
  },
  muteSub: {
    fontSize: 11,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  sectionHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 4,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.8,
    color: Colors.textMuted,
  },
  addBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radii.pill,
    backgroundColor: Colors.primarySoft,
    borderWidth: 1,
    borderColor: Colors.primaryBorder,
  },
  addBtnText: {
    fontSize: 12,
    fontWeight: "600",
    color: Colors.primary,
  },
  pickerCard: {
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radii.lg,
    padding: 12,
    gap: 10,
  },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: Colors.bg,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radii.md,
    paddingHorizontal: 10,
    height: 40,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: Colors.textPrimary,
  },
  rolePickRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  rolePickLabel: {
    fontSize: 12,
    color: Colors.textSecondary,
    fontWeight: "600",
  },
  roleChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radii.pill,
    backgroundColor: Colors.bg,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  roleChipActive: {
    backgroundColor: Colors.primarySoft,
    borderColor: Colors.primary,
  },
  roleChipText: {
    fontSize: 11,
    fontWeight: "600",
    color: Colors.textSecondary,
  },
  roleChipTextActive: {
    color: Colors.primary,
  },
  candidateList: {
    gap: 6,
  },
  candidateRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 8,
    paddingHorizontal: 8,
    borderRadius: Radii.sm,
    backgroundColor: Colors.cardMuted,
  },
  candidateName: {
    fontSize: 13,
    fontWeight: "600",
    color: Colors.textPrimary,
  },
  candidateSub: {
    fontSize: 11,
    color: Colors.textMuted,
    marginTop: 1,
  },
  emptySearchText: {
    fontSize: 12,
    color: Colors.textMuted,
    textAlign: "center",
    paddingVertical: 10,
  },
  confirmAddBtn: {
    backgroundColor: Colors.primary,
    borderRadius: Radii.md,
    paddingVertical: 11,
    alignItems: "center",
  },
  confirmAddBtnText: {
    fontSize: 13,
    fontWeight: "700",
    color: Colors.inkOnAccent,
  },
  btnDisabled: {
    opacity: 0.5,
  },
  memberRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radii.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 8,
  },
  memberRowPressed: {
    backgroundColor: Colors.cardHover,
  },
  memberAvatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: Colors.bgElevated,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  memberAvatarText: {
    fontSize: 15,
    fontWeight: "700",
    color: Colors.primary,
  },
  memberInfo: {
    flex: 1,
    gap: 2,
  },
  memberNameRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
  },
  memberName: {
    fontSize: 14,
    fontWeight: "600",
    color: Colors.textPrimary,
    flexShrink: 1,
  },
  memberSub: {
    fontSize: 11,
    color: Colors.textSecondary,
  },
  badge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
  },
  adminBadge: {
    backgroundColor: Colors.emeraldSoft,
    borderColor: Colors.emeraldBorder,
  },
  posterBadge: {
    backgroundColor: Colors.goldSoft,
    borderColor: Colors.goldBorder,
  },
  badgeText: {
    fontSize: 10,
    fontWeight: "700",
  },
  leaveBtn: {
    marginTop: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: Colors.dangerSoft,
    borderWidth: 1,
    borderColor: Colors.dangerBorder,
    borderRadius: Radii.md,
    paddingVertical: 13,
  },
  leaveBtnText: {
    fontSize: 14,
    fontWeight: "700",
    color: Colors.danger,
  },
  actionOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.6)",
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
  },
  actionCard: {
    width: "100%",
    maxWidth: 340,
    backgroundColor: Colors.card,
    borderRadius: Radii.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    overflow: "hidden",
  },
  actionHeader: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    backgroundColor: Colors.bgElevated,
  },
  actionTitle: {
    fontSize: 15,
    fontWeight: "700",
    color: Colors.textPrimary,
  },
  actionSub: {
    fontSize: 12,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  actionDivider: {
    height: 1,
    backgroundColor: Colors.border,
  },
  actionBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  actionBtnText: {
    fontSize: 14,
    fontWeight: "600",
    color: Colors.textPrimary,
  },
});
