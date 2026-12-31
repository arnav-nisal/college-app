import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  ReduceMotion,
} from "react-native-reanimated";
import { Ionicons } from "@expo/vector-icons";
import {
  CardElevation,
  Colors,
  Radii,
  SERIF_FONT,
} from "../constants/theme";
import {
  addConversationMembers,
  ApiError,
  fetchConversationMembers,
  removeConversationMember,
  searchChatUsers,
  submitSafetyReport,
  updateConversationMemberRole,
  updateConversationMute,
} from "../services/api";
import {
  removeCachedConversation,
  updateConversationMutedInCache,
} from "../services/chatDb";
import type { User } from "../types/auth";
import type {
  ChatMessage,
  ConversationMemberItem,
  ReportCategory,
  UserSearchResult,
} from "../types/chat";

interface ConversationInfoModalProps {
  visible: boolean;
  onClose: () => void;
  conversationId: string;
  title: string;
  convType: "dm" | "group" | "broadcast";
  initialIsMuted: boolean;
  initialMyRole: string;
  peerIsOnline?: boolean;
  peerAccountType?: "student" | "faculty" | null;
  currentUser: User | null;
  messages?: ChatMessage[];
  refreshTrigger: number;
  onMutedChanged: (isMuted: boolean) => void;
  onRoleChanged: (nextRole: string) => void;
  onLeftConversation: () => void;
  onSafetyReportSubmitted?: (bannerText: string) => void;
}

const REPORT_CATEGORIES: {
  key: ReportCategory;
  label: string;
  hint: string;
}[] = [
  {
    key: "harassment_bullying",
    label: "Harassment / Bullying",
    hint: "Targeted abuse, intimidation, or repeated harassment",
  },
  {
    key: "threats_violence",
    label: "Threats / Violence",
    hint: "Threats of physical harm, coercion, or dangerous conduct",
  },
  {
    key: "abusive_explicit",
    label: "Abusive / Explicit Content",
    hint: "Sexually explicit, hateful, or severely abusive material",
  },
];

const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);

function triggerLightHaptic() {
  if (Platform.OS !== "web") {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  }
}

function triggerMediumHaptic() {
  if (Platform.OS !== "web") {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
  }
}

function triggerSelectionHaptic() {
  if (Platform.OS !== "web") {
    Haptics.selectionAsync().catch(() => {});
  }
}

function triggerNotificationHaptic(type: Haptics.NotificationFeedbackType) {
  if (Platform.OS !== "web") {
    Haptics.notificationAsync(type).catch(() => {});
  }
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
      bg: Colors.roseSoft,
      border: Colors.roseBorder,
      color: Colors.rose,
    };
  }
  if (member.user_role === "head") {
    return {
      label: "HOD",
      bg: Colors.goldSoft,
      border: Colors.goldBorder,
      color: Colors.gold,
    };
  }
  if (member.account_type === "faculty" || member.user_role === "staff") {
    return {
      label: "Faculty",
      bg: Colors.facultySoft,
      border: Colors.facultyBorder,
      color: Colors.faculty,
    };
  }
  if (member.account_type === "student" || member.user_role === "student") {
    return {
      label: "Student",
      bg: Colors.primarySoft,
      border: Colors.primaryBorder,
      color: Colors.primaryDeep,
    };
  }
  return null;
}

function getAvatarTone(member: ConversationMemberItem): {
  bg: string;
  border: string;
  color: string;
} {
  if (member.user_role === "super_admin") {
    return {
      bg: Colors.roseSoft,
      border: Colors.roseBorder,
      color: Colors.rose,
    };
  }
  if (member.user_role === "head") {
    return {
      bg: Colors.goldSoft,
      border: Colors.goldBorder,
      color: Colors.gold,
    };
  }
  if (member.account_type === "faculty" || member.user_role === "staff") {
    return {
      bg: Colors.facultySoft,
      border: Colors.facultyBorder,
      color: Colors.faculty,
    };
  }
  return {
    bg: Colors.primarySoft,
    border: Colors.primaryBorder,
    color: Colors.primaryDeep,
  };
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
  peerIsOnline = false,
  peerAccountType = null,
  currentUser,
  messages = [],
  refreshTrigger,
  onMutedChanged,
  onRoleChanged,
  onLeftConversation,
  onSafetyReportSubmitted,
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

  // Harassment-only safety report modal state
  const [safetyOpen, setSafetyOpen] = useState(false);
  const [selectedMsgId, setSelectedMsgId] = useState<string | null>(null);
  const [reportCategory, setReportCategory] = useState<ReportCategory | null>(
    null
  );
  const [reportReason, setReportReason] = useState("");
  const [reportConfirmed, setReportConfirmed] = useState(false);
  const [reportSubmitting, setReportSubmitting] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);

  const handleClose = useCallback(() => {
    triggerLightHaptic();
    setShowAddPicker(false);
    setSearchQuery("");
    setSelectedUserIds(new Set());
    setSelectedMember(null);
    setSafetyOpen(false);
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
    convType !== "dm" &&
    (currentUser?.role === "super_admin" ||
      (convType === "group"
        ? myRole === "admin"
        : (myRole === "admin" || myRole === "poster") &&
          isFacultyAccount(currentUser)));

  const canManageRoles =
    convType !== "dm" &&
    (currentUser?.role === "super_admin" ||
      (convType === "group"
        ? myRole === "admin"
        : myRole === "admin" && isFacultyAccount(currentUser)));

  const membersById = useMemo(() => {
    const map = new Map<string, ConversationMemberItem>();
    for (const m of members) map.set(m.user_id, m);
    return map;
  }, [members]);

  const peerMember = useMemo(() => {
    if (convType !== "dm") return null;
    return members.find((m) => m.user_id !== currentUser?.id) ?? null;
  }, [convType, members, currentUser?.id]);

  const reportableMessages = useMemo(
    () =>
      messages.filter(
        (m) =>
          !m.is_deleted &&
          !m.deleted_for_everyone_at &&
          m.sender_id !== currentUser?.id &&
          Boolean(m.plaintext && m.plaintext.trim().length > 0)
      ),
    [messages, currentUser?.id]
  );

  const trimmedReason = reportReason.trim();
  const canSubmitReport =
    Boolean(selectedMsgId) &&
    Boolean(reportCategory) &&
    trimmedReason.length >= 30 &&
    reportConfirmed &&
    !reportSubmitting;

  const openSafetyModal = () => {
    triggerLightHaptic();
    setSelectedMsgId(reportableMessages[0]?.id ?? null);
    setReportCategory(null);
    setReportReason("");
    setReportConfirmed(false);
    setReportError(null);
    setSafetyOpen(true);
  };

  const handleSubmitSafetyReport = async () => {
    if (!selectedMsgId || !reportCategory || !canSubmitReport) return;
    triggerMediumHaptic();
    setReportError(null);
    setReportSubmitting(true);
    try {
      await submitSafetyReport({
        message_id: selectedMsgId,
        category: reportCategory,
        reason_text: trimmedReason,
      });
      triggerNotificationHaptic(Haptics.NotificationFeedbackType.Success);
      setSafetyOpen(false);
      handleClose();
      onSafetyReportSubmitted?.("Safety report submitted for moderation review.");
    } catch (err) {
      triggerNotificationHaptic(Haptics.NotificationFeedbackType.Error);
      if (err instanceof ApiError) {
        setReportError(err.message);
        if (err.status === 409 || err.status === 429) {
          Alert.alert(
            err.status === 429
              ? "Safety Report Limit Reached"
              : "Already Reported",
            err.message
          );
        }
      } else {
        setReportError("Failed to submit safety report.");
      }
    } finally {
      setReportSubmitting(false);
    }
  };

  const handleToggleMute = async (nextValue: boolean) => {
    if (muting) return;
    triggerSelectionHaptic();
    const prev = isMuted;
    onMutedChanged(nextValue);
    setMuting(true);
    setErrorMsg(null);
    try {
      const res = await updateConversationMute(conversationId, nextValue);
      await updateConversationMutedInCache(conversationId, res.is_muted);
      onMutedChanged(res.is_muted);
    } catch (err) {
      triggerNotificationHaptic(Haptics.NotificationFeedbackType.Error);
      onMutedChanged(prev);
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to update mute setting."
      );
    } finally {
      setMuting(false);
    }
  };

  const toggleSelectCandidate = (uid: string) => {
    triggerSelectionHaptic();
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
    triggerLightHaptic();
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
      triggerNotificationHaptic(Haptics.NotificationFeedbackType.Success);
      setMembers(updated.members);
      setSelectedUserIds(new Set());
      setShowAddPicker(false);
      setSearchQuery("");
    } catch (err) {
      triggerNotificationHaptic(Haptics.NotificationFeedbackType.Error);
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
    triggerMediumHaptic();
    setUpdatingMember(true);
    setErrorMsg(null);
    try {
      const updated = await updateConversationMemberRole(
        conversationId,
        target.user_id,
        nextRole
      );
      triggerNotificationHaptic(Haptics.NotificationFeedbackType.Success);
      setMembers(updated.members);
      setSelectedMember(null);
    } catch (err) {
      triggerNotificationHaptic(Haptics.NotificationFeedbackType.Error);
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
    triggerMediumHaptic();
    setUpdatingMember(true);
    setErrorMsg(null);
    try {
      const updated = await removeConversationMember(
        conversationId,
        target.user_id
      );
      triggerNotificationHaptic(Haptics.NotificationFeedbackType.Success);
      setMembers(updated.members);
      setSelectedMember(null);
    } catch (err) {
      triggerNotificationHaptic(Haptics.NotificationFeedbackType.Error);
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
      triggerNotificationHaptic(Haptics.NotificationFeedbackType.Success);
      handleClose();
      onLeftConversation();
    } catch (err) {
      triggerNotificationHaptic(Haptics.NotificationFeedbackType.Error);
      setErrorMsg(
        err instanceof ApiError ? err.message : "Failed to leave conversation."
      );
    } finally {
      setLeaving(false);
    }
  };

  const handleLeavePress = () => {
    triggerMediumHaptic();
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
    const avatarTone = getAvatarTone(item);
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
          if (actionable) {
            triggerSelectionHaptic();
            setSelectedMember(item);
          }
        }}
      >
        <View
          style={[
            styles.memberAvatar,
            {
              backgroundColor: avatarTone.bg,
              borderColor: avatarTone.border,
            },
          ]}
        >
          <Text style={[styles.memberAvatarText, { color: avatarTone.color }]}>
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
                <Text style={[styles.badgeText, { color: Colors.gold }]}>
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
            <Pressable
              style={({ pressed }) => [
                styles.closeBtn,
                pressed && styles.closeBtnPressed,
              ]}
              onPress={handleClose}
              hitSlop={8}
            >
              <Ionicons name="close" size={20} color={Colors.textPrimary} />
            </Pressable>
            <View style={styles.headerTitleWrap}>
              <Text style={styles.headerTitle}>
                {convType === "dm"
                  ? "Chat Info"
                  : convType === "broadcast"
                    ? "Broadcast Info"
                    : "Group Info"}
              </Text>
              <View style={styles.headerAccentDot} />
            </View>
            <View style={styles.headerSpacer} />
          </View>

          {errorMsg && (
            <View style={styles.errorBanner}>
              <Ionicons name="alert-circle" size={16} color={Colors.danger} />
              <Text style={styles.errorText} selectable>
                {errorMsg}
              </Text>
            </View>
          )}

          <FlatList
            data={convType === "dm" ? [] : members}
            keyExtractor={(item) => item.user_id}
            renderItem={renderMemberRow}
            contentContainerStyle={styles.listContent}
            keyboardShouldPersistTaps="handled"
            ListHeaderComponent={
              <View style={styles.topSection}>
                {/* Summary Card */}
                {convType === "dm" ? (
                  <Animated.View
                    entering={FadeInDown.duration(240)
                      .easing(EASE_OUT)
                      .reduceMotion(ReduceMotion.System)}
                    style={styles.summaryCard}
                  >
                    {(() => {
                      const peerTone = peerMember
                        ? getAvatarTone(peerMember)
                        : peerAccountType === "faculty"
                          ? {
                              bg: Colors.facultySoft,
                              border: Colors.facultyBorder,
                              color: Colors.faculty,
                            }
                          : {
                              bg: Colors.primarySoft,
                              border: Colors.primaryBorder,
                              color: Colors.primaryDeep,
                            };
                      return (
                        <View
                          style={[
                            styles.heroIcon,
                            {
                              backgroundColor: peerTone.bg,
                              borderColor: peerTone.border,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.heroDmInitial,
                              { color: peerTone.color },
                            ]}
                          >
                            {(peerMember?.full_name || title || "?")
                              .charAt(0)
                              .toUpperCase()}
                          </Text>
                        </View>
                      );
                    })()}
                    <Text style={styles.convTitle} selectable>
                      {peerMember?.full_name || title}
                    </Text>
                    <View style={styles.dmBadgeRow}>
                      {(() => {
                        const peerBadge = peerMember
                          ? getCampusBadge(peerMember)
                          : peerAccountType === "faculty"
                            ? {
                                label: "Faculty",
                                bg: Colors.facultySoft,
                                border: Colors.facultyBorder,
                                color: Colors.faculty,
                              }
                            : peerAccountType === "student"
                              ? {
                                  label: "Student",
                                  bg: Colors.primarySoft,
                                  border: Colors.primaryBorder,
                                  color: Colors.primaryDeep,
                                }
                              : null;
                        return peerBadge ? (
                          <View
                            style={[
                              styles.badge,
                              {
                                backgroundColor: peerBadge.bg,
                                borderColor: peerBadge.border,
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.badgeText,
                                { color: peerBadge.color },
                              ]}
                            >
                              {peerBadge.label}
                            </Text>
                          </View>
                        ) : null;
                      })()}
                      <View
                        style={[
                          styles.onlinePill,
                          peerIsOnline
                            ? styles.onlinePillActive
                            : styles.onlinePillOffline,
                        ]}
                      >
                        <View
                          style={[
                            styles.onlinePillDot,
                            {
                              backgroundColor: peerIsOnline
                                ? Colors.emerald
                                : Colors.textMuted,
                            },
                          ]}
                        />
                        <Text
                          style={[
                            styles.onlinePillText,
                            {
                              color: peerIsOnline
                                ? Colors.emerald
                                : Colors.textSecondary,
                            },
                          ]}
                        >
                          {peerIsOnline ? "Online" : "Offline"}
                        </Text>
                      </View>
                    </View>
                    {(peerMember?.designation || peerMember?.department) && (
                      <Text style={styles.convMeta} selectable>
                        {[peerMember.designation, peerMember.department]
                          .filter(Boolean)
                          .join(" • ")}
                      </Text>
                    )}
                    {peerMember?.email && (
                      <Text style={styles.convEmail} selectable>
                        {peerMember.email}
                      </Text>
                    )}
                  </Animated.View>
                ) : (
                  <Animated.View
                    entering={FadeInDown.duration(240)
                      .easing(EASE_OUT)
                      .reduceMotion(ReduceMotion.System)}
                    style={styles.summaryCard}
                  >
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
                  </Animated.View>
                )}

                {/* Mute Notifications Card */}
                <View style={styles.muteCard}>
                  <View style={styles.muteLeft}>
                    <View
                      style={[
                        styles.muteIconBox,
                        isMuted && styles.muteIconBoxMuted,
                      ]}
                    >
                      <Ionicons
                        name={isMuted ? "notifications-off" : "notifications"}
                        size={18}
                        color={isMuted ? Colors.gold : Colors.faculty}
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
                      true: Colors.faculty,
                    }}
                    thumbColor={Colors.card}
                    ios_backgroundColor={Colors.border}
                  />
                </View>

                {/* Members Section Header */}
                {convType !== "dm" && (
                  <View style={styles.sectionHeaderRow}>
                    <Text style={styles.sectionLabel}>
                      MEMBERS ({members.length})
                    </Text>
                    {canManageMembers && (
                      <Pressable
                        style={({ pressed }) => [
                          styles.addBtn,
                          pressed && styles.addBtnPressed,
                        ]}
                        onPress={() => {
                          triggerLightHaptic();
                          setShowAddPicker((prev) => !prev);
                        }}
                      >
                        <Ionicons
                          name={showAddPicker ? "close" : "person-add-outline"}
                          size={15}
                          color={Colors.faculty}
                        />
                        <Text style={styles.addBtnText}>
                          {showAddPicker ? "Close" : "Add Members"}
                        </Text>
                      </Pressable>
                    )}
                  </View>
                )}

                {/* Inline Add Members Picker */}
                {showAddPicker && canManageMembers && (
                  <Animated.View
                    entering={FadeIn.duration(180)
                      .easing(EASE_OUT)
                      .reduceMotion(ReduceMotion.System)}
                    style={styles.pickerCard}
                  >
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
                          onPress={() => {
                            triggerSelectionHaptic();
                            setAddRole("member");
                          }}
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
                          onPress={() => {
                            triggerSelectionHaptic();
                            setAddRole("poster");
                          }}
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
                        style={styles.inlineSpinner}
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
                              style={[
                                styles.candidateRow,
                                checked && styles.candidateRowChecked,
                              ]}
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
                                  checked ? Colors.faculty : Colors.textMuted
                                }
                              />
                            </Pressable>
                          );
                        })}
                      </View>
                    )}

                    <Pressable
                      style={({ pressed }) => [
                        styles.confirmAddBtn,
                        pressed && styles.confirmAddBtnPressed,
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
                  </Animated.View>
                )}

                {loading && members.length === 0 && (
                  <ActivityIndicator
                    size="small"
                    color={Colors.primary}
                    style={styles.membersSpinner}
                  />
                )}
              </View>
            }
            ListFooterComponent={
              <View style={styles.footerActions}>
                {convType !== "dm" && (
                  <Pressable
                    style={({ pressed }) => [
                      styles.leaveBtn,
                      pressed && styles.leaveBtnPressed,
                      leaving && styles.btnDisabled,
                    ]}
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
                )}

                <Pressable
                  style={({ pressed }) => [
                    styles.safetyTriggerBtn,
                    pressed && styles.safetyTriggerBtnPressed,
                  ]}
                  onPress={openSafetyModal}
                >
                  <Ionicons
                    name="shield-outline"
                    size={16}
                    color={Colors.rose}
                  />
                  <Text style={styles.safetyTriggerText}>
                    Report Harassment / Safety Issue
                  </Text>
                </Pressable>
              </View>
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
              <Animated.View
                entering={FadeIn.duration(160)
                  .easing(EASE_OUT)
                  .reduceMotion(ReduceMotion.System)}
                style={styles.actionCard}
                onStartShouldSetResponder={() => true}
              >
                {selectedMember && (
                  <>
                    <View style={styles.actionHeader}>
                      <Text style={styles.actionTitle} numberOfLines={1}>
                        {selectedMember.full_name}
                      </Text>
                      <Text
                        style={styles.actionSub}
                        numberOfLines={1}
                        selectable
                      >
                        {selectedMember.email}
                      </Text>
                    </View>

                    {canManageRoles && convType === "group" && (
                      <>
                        <View style={styles.actionDivider} />
                        <Pressable
                          style={({ pressed }) => [
                            styles.actionBtn,
                            pressed && styles.actionBtnPressed,
                          ]}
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
                            color={Colors.emerald}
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
                            style={({ pressed }) => [
                              styles.actionBtn,
                              pressed && styles.actionBtnPressed,
                            ]}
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
                              color={Colors.gold}
                            />
                            <Text style={styles.actionBtnText}>
                              {selectedMember.role === "poster"
                                ? "Remove Poster Access"
                                : "Make Broadcast Poster"}
                            </Text>
                          </Pressable>

                          <View style={styles.actionDivider} />
                          <Pressable
                            style={({ pressed }) => [
                              styles.actionBtn,
                              pressed && styles.actionBtnPressed,
                            ]}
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
                      style={({ pressed }) => [
                        styles.actionBtn,
                        pressed && styles.actionBtnDangerPressed,
                      ]}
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
              </Animated.View>
            </Pressable>
          </Modal>

          {/* Harassment-Only Safety Report Modal */}
          <Modal
            visible={safetyOpen}
            animationType="slide"
            presentationStyle="pageSheet"
            onRequestClose={() => setSafetyOpen(false)}
          >
            <SafeAreaView style={styles.safeArea}>
              <KeyboardAvoidingView
                style={styles.flexOne}
                behavior={Platform.OS === "ios" ? "padding" : "height"}
              >
                <View style={styles.header}>
                  <Pressable
                    style={({ pressed }) => [
                      styles.closeBtn,
                      pressed && styles.closeBtnPressed,
                    ]}
                    onPress={() => {
                      triggerLightHaptic();
                      setSafetyOpen(false);
                    }}
                    hitSlop={8}
                  >
                    <Ionicons
                      name="close"
                      size={20}
                      color={Colors.textPrimary}
                    />
                  </Pressable>
                  <View style={styles.headerTitleWrap}>
                    <Text style={styles.headerTitle}>Safety Report</Text>
                    <View style={styles.headerRoseDot} />
                  </View>
                  <View style={styles.headerSpacer} />
                </View>

                <ScrollView
                  contentContainerStyle={styles.safetyScrollContent}
                  keyboardShouldPersistTaps="handled"
                >
                  <View style={styles.safetyNoticeBox}>
                    <Ionicons
                      name="shield-checkmark-outline"
                      size={18}
                      color={Colors.rose}
                    />
                    <Text style={styles.safetyNoticeText}>
                      Only the single message you select is disclosed to campus
                      moderation. Maximum 2 safety reports per 7 days.
                    </Text>
                  </View>

                  {reportError && (
                    <View style={styles.errorBannerRounded}>
                      <Ionicons
                        name="alert-circle"
                        size={16}
                        color={Colors.danger}
                      />
                      <Text style={styles.errorText} selectable>
                        {reportError}
                      </Text>
                    </View>
                  )}

                  <Text style={styles.safetySectionLabel}>
                    1. SELECT OFFENDING MESSAGE
                  </Text>
                  {reportableMessages.length === 0 ? (
                    <View style={styles.emptyReportableBox}>
                      <Text style={styles.emptySearchText}>
                        No reportable messages from other participants are
                        loaded in this thread.
                      </Text>
                    </View>
                  ) : (
                    <View style={styles.pickerList}>
                      {reportableMessages.slice(0, 20).map((m) => {
                        const selected = selectedMsgId === m.id;
                        const sender =
                          m.sender_name ||
                          membersById.get(m.sender_id)?.full_name ||
                          "Participant";
                        const time = new Date(m.created_at).toLocaleTimeString(
                          [],
                          { hour: "2-digit", minute: "2-digit" }
                        );
                        return (
                          <Pressable
                            key={m.id}
                            style={[
                              styles.msgPickRow,
                              selected && styles.msgPickRowActive,
                            ]}
                            onPress={() => {
                              triggerSelectionHaptic();
                              setSelectedMsgId(m.id);
                            }}
                          >
                            <View style={styles.flexOne}>
                              <View style={styles.msgPickTop}>
                                <Text
                                  style={styles.msgPickSender}
                                  numberOfLines={1}
                                >
                                  {sender}
                                </Text>
                                <Text style={styles.msgPickTime}>{time}</Text>
                              </View>
                              <Text
                                style={styles.msgPickSnippet}
                                numberOfLines={2}
                              >
                                {m.plaintext}
                              </Text>
                            </View>
                            <Ionicons
                              name={
                                selected
                                  ? "radio-button-on"
                                  : "radio-button-off"
                              }
                              size={18}
                              color={selected ? Colors.rose : Colors.textMuted}
                            />
                          </Pressable>
                        );
                      })}
                    </View>
                  )}

                  <Text style={styles.safetySectionLabel}>
                    2. SAFETY CATEGORY
                  </Text>
                  <View style={styles.categoryList}>
                    {REPORT_CATEGORIES.map((cat) => {
                      const active = reportCategory === cat.key;
                      return (
                        <Pressable
                          key={cat.key}
                          style={[
                            styles.categoryCard,
                            active && styles.categoryCardActive,
                          ]}
                          onPress={() => {
                            triggerSelectionHaptic();
                            setReportCategory(cat.key);
                          }}
                        >
                          <View style={styles.flexOne}>
                            <Text
                              style={[
                                styles.categoryTitle,
                                active && styles.categoryTitleActive,
                              ]}
                            >
                              {cat.label}
                            </Text>
                            <Text style={styles.categoryHint}>{cat.hint}</Text>
                          </View>
                          <Ionicons
                            name={
                              active ? "checkmark-circle" : "ellipse-outline"
                            }
                            size={20}
                            color={active ? Colors.rose : Colors.textMuted}
                          />
                        </Pressable>
                      );
                    })}
                  </View>

                  <View style={styles.reasonHeaderRow}>
                    <Text style={styles.safetySectionLabel}>
                      3. DETAILED REASON
                    </Text>
                    <Text
                      style={[
                        styles.charCountText,
                        trimmedReason.length >= 30 && styles.charCountValid,
                      ]}
                    >
                      {trimmedReason.length} / 30 min
                    </Text>
                  </View>
                  <TextInput
                    style={styles.safetyReasonInput}
                    placeholder="Explain the harassment, threat, or abusive conduct in detail (at least 30 characters)..."
                    placeholderTextColor={Colors.textMuted}
                    value={reportReason}
                    onChangeText={setReportReason}
                    multiline
                    maxLength={2000}
                  />

                  <Pressable
                    style={styles.confirmCheckRow}
                    onPress={() => {
                      triggerSelectionHaptic();
                      setReportConfirmed((prev) => !prev);
                    }}
                  >
                    <Ionicons
                      name={reportConfirmed ? "checkbox" : "square-outline"}
                      size={22}
                      color={reportConfirmed ? Colors.rose : Colors.textMuted}
                    />
                    <Text style={styles.confirmCheckText}>
                      I confirm this report is truthful. My verified DESPU
                      identity is attached, and false or prank reports are
                      logged for disciplinary review.
                    </Text>
                  </Pressable>

                  <Pressable
                    style={({ pressed }) => [
                      styles.safetySubmitBtn,
                      pressed && styles.safetySubmitBtnPressed,
                      !canSubmitReport && styles.btnDisabled,
                    ]}
                    disabled={!canSubmitReport}
                    onPress={() => void handleSubmitSafetyReport()}
                  >
                    {reportSubmitting ? (
                      <ActivityIndicator
                        size="small"
                        color={Colors.inkOnDark}
                      />
                    ) : (
                      <Text style={styles.safetySubmitText}>
                        Submit Safety Report
                      </Text>
                    )}
                  </Pressable>
                </ScrollView>
              </KeyboardAvoidingView>
            </SafeAreaView>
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
  closeBtnPressed: {
    backgroundColor: Colors.cardHover,
  },
  headerTitleWrap: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 5,
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: "700",
    letterSpacing: -0.2,
    color: Colors.textPrimary,
  },
  headerAccentDot: {
    width: 5,
    height: 5,
    borderRadius: 1.5,
    backgroundColor: Colors.primaryBright,
    marginBottom: 4,
  },
  headerRoseDot: {
    width: 5,
    height: 5,
    borderRadius: 1.5,
    backgroundColor: Colors.rose,
    marginBottom: 4,
  },
  headerSpacer: {
    width: 36,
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
  errorBannerRounded: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: Colors.dangerSoft,
    borderWidth: 1,
    borderColor: Colors.dangerBorder,
    borderRadius: Radii.md,
    borderCurve: "continuous",
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  errorText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
    color: Colors.dangerLight,
  },
  listContent: {
    padding: 16,
    paddingBottom: 40,
  },
  topSection: {
    gap: 14,
    marginBottom: 10,
  },
  summaryCard: {
    alignItems: "center",
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radii.xl,
    borderCurve: "continuous",
    paddingVertical: 22,
    paddingHorizontal: 18,
    gap: 6,
    ...CardElevation,
  },
  heroIcon: {
    width: 60,
    height: 60,
    borderRadius: Radii.lg,
    borderCurve: "continuous",
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  heroGroup: {
    backgroundColor: Colors.primarySoft,
    borderColor: Colors.primaryBorder,
  },
  heroBroadcast: {
    backgroundColor: Colors.goldSoft,
    borderColor: Colors.goldBorder,
  },
  convTitle: {
    fontSize: 19,
    fontWeight: "800",
    letterSpacing: -0.3,
    color: Colors.textPrimary,
    textAlign: "center",
  },
  convMeta: {
    fontSize: 13,
    fontFamily: SERIF_FONT,
    fontStyle: "italic",
    color: Colors.textSecondary,
    textAlign: "center",
    marginTop: 2,
  },
  convEmail: {
    fontSize: 12,
    color: Colors.textMuted,
    textAlign: "center",
  },
  muteCard: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radii.lg,
    borderCurve: "continuous",
    paddingHorizontal: 14,
    paddingVertical: 13,
    gap: 12,
    ...CardElevation,
  },
  muteLeft: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  muteIconBox: {
    width: 38,
    height: 38,
    borderRadius: Radii.md,
    borderCurve: "continuous",
    backgroundColor: Colors.facultySoft,
    borderWidth: 1,
    borderColor: Colors.facultyBorder,
    alignItems: "center",
    justifyContent: "center",
  },
  muteIconBoxMuted: {
    backgroundColor: Colors.goldSoft,
    borderColor: Colors.goldBorder,
  },
  muteTitle: {
    fontSize: 14,
    fontWeight: "600",
    color: Colors.textPrimary,
  },
  muteSub: {
    fontSize: 11,
    lineHeight: 16,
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
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: Radii.pill,
    backgroundColor: Colors.facultySoft,
    borderWidth: 1,
    borderColor: Colors.facultyBorder,
  },
  addBtnPressed: {
    backgroundColor: Colors.cardHover,
  },
  addBtnText: {
    fontSize: 12,
    fontWeight: "600",
    color: Colors.faculty,
  },
  pickerCard: {
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radii.lg,
    borderCurve: "continuous",
    padding: 13,
    gap: 10,
    ...CardElevation,
  },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: Colors.cardMuted,
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
    borderRadius: Radii.md,
    borderCurve: "continuous",
    paddingHorizontal: 11,
    height: 42,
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
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: Radii.pill,
    backgroundColor: Colors.cardMuted,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  roleChipActive: {
    backgroundColor: Colors.faculty,
    borderColor: Colors.faculty,
  },
  roleChipText: {
    fontSize: 11,
    fontWeight: "600",
    color: Colors.textSecondary,
  },
  roleChipTextActive: {
    color: Colors.inkOnDark,
  },
  inlineSpinner: {
    marginVertical: 12,
  },
  membersSpinner: {
    marginVertical: 16,
  },
  candidateList: {
    gap: 6,
  },
  candidateRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: Radii.sm,
    borderCurve: "continuous",
    backgroundColor: Colors.cardMuted,
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
  },
  candidateRowChecked: {
    backgroundColor: Colors.facultySoft,
    borderColor: Colors.facultyBorder,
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
    backgroundColor: Colors.primaryBright,
    borderRadius: Radii.md,
    borderCurve: "continuous",
    paddingVertical: 12,
    alignItems: "center",
  },
  confirmAddBtnPressed: {
    backgroundColor: Colors.primary,
  },
  confirmAddBtnText: {
    fontSize: 13,
    fontWeight: "700",
    color: Colors.inkOnAccent,
  },
  btnDisabled: {
    opacity: 0.45,
  },
  memberRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radii.md,
    borderCurve: "continuous",
    paddingHorizontal: 12,
    paddingVertical: 11,
    marginBottom: 8,
  },
  memberRowPressed: {
    backgroundColor: Colors.cardHover,
  },
  memberAvatar: {
    width: 40,
    height: 40,
    borderRadius: 14,
    borderCurve: "continuous",
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  memberAvatarText: {
    fontSize: 15,
    fontWeight: "700",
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
    fontSize: 12,
    color: Colors.textSecondary,
  },
  badge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    borderCurve: "continuous",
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
    marginTop: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: Colors.dangerSoft,
    borderWidth: 1,
    borderColor: Colors.dangerBorder,
    borderRadius: Radii.md,
    borderCurve: "continuous",
    paddingVertical: 13,
  },
  leaveBtnPressed: {
    opacity: 0.82,
  },
  leaveBtnText: {
    fontSize: 14,
    fontWeight: "700",
    color: Colors.danger,
  },
  actionOverlay: {
    flex: 1,
    backgroundColor: Colors.scrim,
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
  },
  actionCard: {
    width: "100%",
    maxWidth: 340,
    backgroundColor: Colors.card,
    borderRadius: Radii.lg,
    borderCurve: "continuous",
    borderWidth: 1,
    borderColor: Colors.border,
    overflow: "hidden",
    ...CardElevation,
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
    backgroundColor: Colors.borderSubtle,
  },
  actionBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  actionBtnPressed: {
    backgroundColor: Colors.cardHover,
  },
  actionBtnDangerPressed: {
    backgroundColor: Colors.dangerSoft,
  },
  actionBtnText: {
    fontSize: 14,
    fontWeight: "600",
    color: Colors.textPrimary,
  },
  heroDmInitial: {
    fontSize: 24,
    fontWeight: "800",
  },
  dmBadgeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 6,
  },
  onlinePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: Radii.pill,
    borderWidth: 1,
  },
  onlinePillActive: {
    backgroundColor: Colors.emeraldSoft,
    borderColor: Colors.emeraldBorder,
  },
  onlinePillOffline: {
    backgroundColor: Colors.cardMuted,
    borderColor: Colors.border,
  },
  onlinePillDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  onlinePillText: {
    fontSize: 11,
    fontWeight: "600",
  },
  footerActions: {
    gap: 10,
    marginTop: 6,
  },
  safetyTriggerBtn: {
    marginTop: 4,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    paddingVertical: 12,
    borderRadius: Radii.md,
    borderCurve: "continuous",
    borderWidth: 1,
    borderColor: Colors.roseBorder,
    backgroundColor: Colors.roseSoft,
  },
  safetyTriggerBtnPressed: {
    opacity: 0.82,
  },
  safetyTriggerText: {
    fontSize: 13,
    fontWeight: "600",
    color: Colors.rose,
  },
  safetyScrollContent: {
    padding: 16,
    gap: 12,
    paddingBottom: 40,
  },
  safetyNoticeBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    backgroundColor: Colors.roseSoft,
    borderWidth: 1,
    borderColor: Colors.roseBorder,
    borderRadius: Radii.md,
    borderCurve: "continuous",
    padding: 12,
  },
  safetyNoticeText: {
    flex: 1,
    fontSize: 12,
    color: Colors.textPrimary,
    lineHeight: 17,
  },
  safetySectionLabel: {
    fontSize: 11,
    fontWeight: "700",
    color: Colors.textMuted,
    letterSpacing: 0.7,
    marginTop: 4,
  },
  emptyReportableBox: {
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radii.md,
    borderCurve: "continuous",
    padding: 14,
  },
  pickerList: {
    gap: 8,
  },
  msgPickRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radii.md,
    borderCurve: "continuous",
    padding: 12,
  },
  msgPickRowActive: {
    borderColor: Colors.rose,
    backgroundColor: Colors.roseSoft,
  },
  msgPickTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    marginBottom: 3,
  },
  msgPickSender: {
    flex: 1,
    fontSize: 12,
    fontWeight: "700",
    color: Colors.textPrimary,
  },
  msgPickTime: {
    fontSize: 11,
    color: Colors.textMuted,
  },
  msgPickSnippet: {
    fontSize: 13,
    color: Colors.textSecondary,
    lineHeight: 18,
  },
  categoryList: {
    gap: 8,
  },
  categoryCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radii.md,
    borderCurve: "continuous",
    padding: 12,
  },
  categoryCardActive: {
    borderColor: Colors.rose,
    backgroundColor: Colors.roseSoft,
  },
  categoryTitle: {
    fontSize: 14,
    fontWeight: "700",
    color: Colors.textPrimary,
  },
  categoryTitleActive: {
    color: Colors.rose,
  },
  categoryHint: {
    fontSize: 11,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  reasonHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 4,
  },
  charCountText: {
    fontSize: 11,
    fontWeight: "600",
    color: Colors.textMuted,
  },
  charCountValid: {
    color: Colors.emerald,
  },
  safetyReasonInput: {
    backgroundColor: Colors.cardMuted,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radii.md,
    borderCurve: "continuous",
    padding: 12,
    minHeight: 96,
    textAlignVertical: "top",
    color: Colors.textPrimary,
    fontSize: 14,
  },
  confirmCheckRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    paddingVertical: 6,
  },
  confirmCheckText: {
    flex: 1,
    fontSize: 12,
    color: Colors.textSecondary,
    lineHeight: 17,
  },
  safetySubmitBtn: {
    marginTop: 6,
    backgroundColor: Colors.danger,
    borderRadius: Radii.md,
    borderCurve: "continuous",
    paddingVertical: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  safetySubmitBtnPressed: {
    backgroundColor: Colors.dangerLight,
  },
  safetySubmitText: {
    fontSize: 14,
    fontWeight: "700",
    color: Colors.inkOnDark,
  },
});
