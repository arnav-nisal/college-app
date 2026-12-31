import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import Animated, {
  Easing,
  FadeInDown,
  ReduceMotion,
} from "react-native-reanimated";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "../context/AuthContext";
import {
  CardElevation,
  Colors,
  Radii,
  SERIF_FONT,
} from "../constants/theme";
import { getAdminReports, resolveAdminReport } from "../services/api";
import type {
  ReportCategory,
  ReportOut,
  ReportResolutionStatus,
  ReportStatus,
} from "../types/chat";

const FILTER_OPTIONS: (ReportStatus | "all")[] = [
  "all",
  "pending",
  "reviewed",
  "dismissed",
  "action_taken",
];

const RESOLUTION_OPTIONS: ReportResolutionStatus[] = [
  "reviewed",
  "dismissed",
  "action_taken",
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

function formatStatusLabel(value: string): string {
  if (value === "action_taken") return "Action Taken";
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function getCategoryMeta(category: ReportCategory): {
  label: string;
  color: string;
  bg: string;
  border: string;
} {
  switch (category) {
    case "threats_violence":
      return {
        label: "Threats / Violence",
        color: Colors.danger,
        bg: Colors.dangerSoft,
        border: Colors.dangerBorder,
      };
    case "abusive_explicit":
      return {
        label: "Abusive / Explicit",
        color: Colors.rose,
        bg: Colors.roseSoft,
        border: Colors.roseBorder,
      };
    case "harassment_bullying":
    default:
      return {
        label: "Harassment / Bullying",
        color: Colors.gold,
        bg: Colors.goldSoft,
        border: Colors.goldBorder,
      };
  }
}

function getStatusMeta(status: ReportStatus): {
  label: string;
  color: string;
  bg: string;
  border: string;
} {
  switch (status) {
    case "reviewed":
      return {
        label: "Reviewed",
        color: Colors.emerald,
        bg: Colors.emeraldSoft,
        border: Colors.emeraldBorder,
      };
    case "action_taken":
      return {
        label: "Action Taken",
        color: Colors.danger,
        bg: Colors.dangerSoft,
        border: Colors.dangerBorder,
      };
    case "dismissed":
      return {
        label: "Dismissed",
        color: Colors.textSecondary,
        bg: Colors.cardMuted,
        border: Colors.border,
      };
    case "pending":
    default:
      return {
        label: "Pending",
        color: Colors.rose,
        bg: Colors.roseSoft,
        border: Colors.roseBorder,
      };
  }
}

export default function ModerationReportsScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const isSuperAdmin =
    user?.access_level === 100 || user?.role === "super_admin";

  const [reports, setReports] = useState<ReportOut[]>([]);
  const [filter, setFilter] = useState<ReportStatus | "all">("all");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadReports = useCallback(
    async (statusFilter: ReportStatus | "all") => {
      if (!isSuperAdmin) return;
      try {
        const res = await getAdminReports(
          statusFilter === "all" ? undefined : statusFilter
        );
        setErrorMsg(null);
        setReports(res.reports);
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : "Failed to load reports."
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [isSuperAdmin]
  );

  useEffect(() => {
    let active = true;
    if (!isSuperAdmin) {
      return;
    }
    void (async () => {
      try {
        const res = await getAdminReports(
          filter === "all" ? undefined : filter
        );
        if (!active) return;
        setErrorMsg(null);
        setReports(res.reports);
      } catch (err) {
        if (!active) return;
        setErrorMsg(
          err instanceof Error ? err.message : "Failed to load reports."
        );
      } finally {
        if (active) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [isSuperAdmin, filter]);

  const handleStatusChange = async (
    reportId: string,
    nextStatus: ReportResolutionStatus
  ) => {
    if (updatingId) return;
    if (nextStatus === "action_taken" || nextStatus === "dismissed") {
      triggerMediumHaptic();
    } else {
      triggerLightHaptic();
    }
    setUpdatingId(reportId);
    try {
      const updated = await resolveAdminReport(reportId, nextStatus);
      setReports((prev) =>
        prev.map((r) => (r.id === reportId ? updated : r))
      );
      triggerNotificationHaptic(Haptics.NotificationFeedbackType.Success);
    } catch (err) {
      triggerNotificationHaptic(Haptics.NotificationFeedbackType.Error);
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to update report status."
      );
    } finally {
      setUpdatingId(null);
    }
  };

  if (!isSuperAdmin) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.header}>
          <Pressable
            style={({ pressed }) => [
              styles.backButton,
              pressed && styles.backButtonPressed,
            ]}
            onPress={() => {
              triggerLightHaptic();
              router.back();
            }}
            hitSlop={8}
          >
            <Ionicons name="arrow-back" size={20} color={Colors.textPrimary} />
          </Pressable>
          <View style={styles.headerTitleWrap}>
            <Text style={styles.headerTitle}>Moderation Reports</Text>
            <View style={styles.headerAccentDot} />
          </View>
          <View style={styles.headerSpacer} />
        </View>

        <Animated.View
          entering={FadeInDown.duration(240)
            .easing(EASE_OUT)
            .reduceMotion(ReduceMotion.System)}
          style={styles.centeredBox}
        >
          <View style={styles.restrictedIconTile}>
            <Ionicons name="lock-closed" size={32} color={Colors.danger} />
          </View>
          <Text style={styles.restrictedTitle}>Super Admin Access Only</Text>
          <Text style={styles.restrictedSub}>
            Only campus super administrators can review reported message disclosures.
          </Text>
        </Animated.View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.header}>
        <Pressable
          style={({ pressed }) => [
            styles.backButton,
            pressed && styles.backButtonPressed,
          ]}
          onPress={() => {
            triggerLightHaptic();
            router.back();
          }}
          hitSlop={8}
        >
          <Ionicons name="arrow-back" size={20} color={Colors.textPrimary} />
        </Pressable>
        <View style={styles.headerTitleWrap}>
          <Text style={styles.headerTitle}>Moderation Reports</Text>
          <View style={styles.headerAccentDot} />
        </View>
        <View style={styles.headerSpacer} />
      </View>

      {/* Audit & Isolation Note */}
      <Animated.View
        entering={FadeInDown.duration(220)
          .easing(EASE_OUT)
          .reduceMotion(ReduceMotion.System)}
        style={styles.auditBanner}
      >
        <Ionicons
          name="shield-checkmark-outline"
          size={17}
          color={Colors.rose}
        />
        <Text style={styles.auditBannerText}>
          Only the explicitly reported single-message snapshot is visible. All
          queue views and resolutions are recorded in the admin audit log.
        </Text>
      </Animated.View>

      {/* Filter Bar */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.filterRow}
        style={styles.filterScroll}
      >
        {FILTER_OPTIONS.map((opt) => {
          const active = filter === opt;
          return (
            <Pressable
              key={opt}
              style={({ pressed }) => [
                styles.filterChip,
                pressed && !active && styles.filterChipPressed,
                active && styles.filterChipActive,
              ]}
              onPress={() => {
                triggerSelectionHaptic();
                setFilter(opt);
              }}
            >
              <Text
                style={[
                  styles.filterChipText,
                  active && styles.filterChipTextActive,
                ]}
              >
                {formatStatusLabel(opt)}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {errorMsg && (
        <View style={styles.errorBanner}>
          <Ionicons name="alert-circle" size={16} color={Colors.danger} />
          <Text style={styles.errorText} selectable>
            {errorMsg}
          </Text>
        </View>
      )}

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void loadReports(filter);
            }}
            tintColor={Colors.rose}
            colors={[Colors.rose]}
            progressBackgroundColor={Colors.card}
          />
        }
      >
        {loading ? (
          <View style={styles.centeredBox}>
            <ActivityIndicator size="small" color={Colors.rose} />
          </View>
        ) : reports.length === 0 ? (
          <Animated.View
            entering={FadeInDown.duration(220)
              .easing(EASE_OUT)
              .reduceMotion(ReduceMotion.System)}
            style={styles.centeredBox}
          >
            <View style={styles.emptyIconTile}>
              <Ionicons
                name="shield-checkmark-outline"
                size={30}
                color={Colors.emerald}
              />
            </View>
            <Text style={styles.emptyTitle}>All clear</Text>
            <Text style={styles.emptyText}>
              No reports in this category right now.
            </Text>
          </Animated.View>
        ) : (
          reports.map((report) => {
            const cat = getCategoryMeta(report.category);
            const stMeta = getStatusMeta(report.status);
            const isUpdating = updatingId === report.id;
            return (
              <View key={report.id} style={styles.reportCard}>
                <View style={styles.cardTopRow}>
                  <View style={styles.badgeGroup}>
                    <View
                      style={[
                        styles.verifyBadge,
                        {
                          backgroundColor: cat.bg,
                          borderColor: cat.border,
                        },
                      ]}
                    >
                      <Ionicons name="flag" size={12} color={cat.color} />
                      <Text
                        style={[styles.verifyBadgeText, { color: cat.color }]}
                      >
                        {cat.label}
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.verifyBadge,
                        {
                          backgroundColor: stMeta.bg,
                          borderColor: stMeta.border,
                        },
                      ]}
                    >
                      <Text
                        style={[styles.verifyBadgeText, { color: stMeta.color }]}
                      >
                        {stMeta.label}
                      </Text>
                    </View>
                  </View>

                  <Text style={styles.timestampText}>
                    {new Date(report.created_at).toLocaleDateString()}
                  </Text>
                </View>

                <Text style={styles.reportIdText} selectable>
                  ID: {report.id}
                </Text>

                <View style={styles.partiesBox}>
                  <View style={styles.partyRow}>
                    <Text style={styles.partyLabel}>Reported:</Text>
                    <Text
                      style={styles.partyValue}
                      numberOfLines={2}
                      selectable
                    >
                      {report.reported_user_name} ({report.reported_user_email})
                    </Text>
                  </View>
                  <View style={styles.partyRow}>
                    <Text style={styles.partyLabel}>Reporter:</Text>
                    <Text
                      style={styles.partyValue}
                      numberOfLines={2}
                      selectable
                    >
                      {report.reporter_name} ({report.reporter_email})
                    </Text>
                  </View>
                </View>

                <View style={styles.excerptBox}>
                  <Text style={styles.excerptLabel}>
                    ISOLATED MESSAGE SNAPSHOT
                  </Text>
                  <Text style={styles.excerptText} selectable>
                    {report.snapshot_plaintext}
                  </Text>
                </View>

                <View style={styles.reasonBlock}>
                  <Text style={styles.reasonLabel}>REPORTER EXPLANATION</Text>
                  <Text style={styles.reasonText} selectable>
                    {report.reason_text}
                  </Text>
                </View>

                <View style={styles.statusRow}>
                  {RESOLUTION_OPTIONS.map((st) => {
                    const selected = report.status === st;
                    const activeStyle =
                      st === "reviewed"
                        ? styles.statusBtnReviewedActive
                        : st === "action_taken"
                          ? styles.statusBtnActionActive
                          : styles.statusBtnDismissedActive;
                    return (
                      <Pressable
                        key={st}
                        disabled={isUpdating}
                        style={({ pressed }) => [
                          styles.statusBtn,
                          pressed && !selected && styles.statusBtnPressed,
                          selected && activeStyle,
                          isUpdating && !selected && styles.btnDisabled,
                        ]}
                        onPress={() => void handleStatusChange(report.id, st)}
                      >
                        {isUpdating && selected ? (
                          <ActivityIndicator
                            size="small"
                            color={Colors.inkOnDark}
                          />
                        ) : (
                          <Text
                            style={[
                              styles.statusBtnText,
                              selected && styles.statusBtnTextActive,
                            ]}
                          >
                            {formatStatusLabel(st)}
                          </Text>
                        )}
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            );
          })
        )}
      </ScrollView>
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
    paddingHorizontal: 16,
    paddingVertical: 12,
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
  backButtonPressed: {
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
    backgroundColor: Colors.rose,
    marginBottom: 4,
  },
  headerSpacer: {
    width: 38,
  },
  auditBanner: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 9,
    marginHorizontal: 16,
    marginTop: 12,
    padding: 12,
    borderRadius: Radii.md,
    borderCurve: "continuous",
    backgroundColor: Colors.roseSoft,
    borderWidth: 1,
    borderColor: Colors.roseBorder,
  },
  auditBannerText: {
    flex: 1,
    fontSize: 12,
    color: Colors.textPrimary,
    lineHeight: 17,
  },
  filterScroll: {
    flexGrow: 0,
  },
  filterRow: {
    flexDirection: "row",
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 8,
  },
  filterChip: {
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: Radii.pill,
    backgroundColor: Colors.cardMuted,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  filterChipPressed: {
    backgroundColor: Colors.cardHover,
  },
  filterChipActive: {
    backgroundColor: Colors.rose,
    borderColor: Colors.rose,
  },
  filterChipText: {
    fontSize: 12,
    fontWeight: "600",
    color: Colors.textSecondary,
  },
  filterChipTextActive: {
    color: Colors.inkOnDark,
  },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: Colors.dangerSoft,
    borderWidth: 1,
    borderColor: Colors.dangerBorder,
    marginHorizontal: 16,
    marginBottom: 4,
    padding: 10,
    borderRadius: Radii.sm,
    borderCurve: "continuous",
  },
  errorText: {
    flex: 1,
    fontSize: 12,
    color: Colors.dangerLight,
    lineHeight: 17,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 32,
    gap: 12,
    flexGrow: 1,
  },
  centeredBox: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 32,
    gap: 10,
  },
  restrictedIconTile: {
    width: 64,
    height: 64,
    borderRadius: Radii.lg,
    borderCurve: "continuous",
    backgroundColor: Colors.dangerSoft,
    borderWidth: 1,
    borderColor: Colors.dangerBorder,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  restrictedTitle: {
    fontSize: 18,
    fontWeight: "700",
    color: Colors.textPrimary,
    textAlign: "center",
  },
  restrictedSub: {
    fontSize: 13,
    lineHeight: 19,
    color: Colors.textSecondary,
    textAlign: "center",
    maxWidth: 280,
  },
  emptyIconTile: {
    width: 60,
    height: 60,
    borderRadius: Radii.lg,
    borderCurve: "continuous",
    backgroundColor: Colors.emeraldSoft,
    borderWidth: 1,
    borderColor: Colors.emeraldBorder,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: "700",
    color: Colors.textPrimary,
  },
  emptyText: {
    fontSize: 13,
    fontFamily: SERIF_FONT,
    fontStyle: "italic",
    color: Colors.textSecondary,
    textAlign: "center",
  },
  reportCard: {
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radii.lg,
    borderCurve: "continuous",
    padding: 15,
    gap: 11,
    ...CardElevation,
  },
  cardTopRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 8,
  },
  badgeGroup: {
    flex: 1,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 6,
  },
  verifyBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
    borderCurve: "continuous",
    borderWidth: 1,
  },
  verifyBadgeText: {
    fontSize: 11,
    fontWeight: "700",
  },
  reportIdText: {
    fontSize: 11,
    color: Colors.textMuted,
    fontVariant: ["tabular-nums"],
  },
  partiesBox: {
    gap: 4,
    paddingHorizontal: 2,
  },
  partyRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 6,
  },
  partyLabel: {
    fontSize: 11,
    fontWeight: "700",
    color: Colors.textMuted,
    minWidth: 62,
  },
  partyValue: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
    color: Colors.textSecondary,
  },
  timestampText: {
    fontSize: 11,
    color: Colors.textMuted,
    paddingTop: 3,
  },
  excerptBox: {
    backgroundColor: Colors.cardMuted,
    borderRadius: Radii.sm,
    borderCurve: "continuous",
    padding: 11,
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
    gap: 5,
  },
  excerptLabel: {
    fontSize: 10,
    letterSpacing: 0.7,
    color: Colors.textMuted,
    fontWeight: "700",
  },
  excerptText: {
    fontSize: 13,
    color: Colors.textPrimary,
    lineHeight: 19,
  },
  reasonBlock: {
    gap: 3,
  },
  reasonLabel: {
    fontSize: 10,
    letterSpacing: 0.7,
    color: Colors.textMuted,
    fontWeight: "700",
  },
  reasonText: {
    fontSize: 13,
    lineHeight: 19,
    color: Colors.textSecondary,
  },
  statusRow: {
    flexDirection: "row",
    gap: 8,
    marginTop: 2,
  },
  statusBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: Radii.sm,
    borderCurve: "continuous",
    backgroundColor: Colors.cardMuted,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  statusBtnPressed: {
    backgroundColor: Colors.cardHover,
  },
  statusBtnReviewedActive: {
    backgroundColor: Colors.emerald,
    borderColor: Colors.emerald,
  },
  statusBtnDismissedActive: {
    backgroundColor: Colors.faculty,
    borderColor: Colors.faculty,
  },
  statusBtnActionActive: {
    backgroundColor: Colors.danger,
    borderColor: Colors.danger,
  },
  statusBtnText: {
    fontSize: 12,
    fontWeight: "600",
    color: Colors.textSecondary,
  },
  statusBtnTextActive: {
    color: Colors.inkOnDark,
    fontWeight: "700",
  },
  btnDisabled: {
    opacity: 0.55,
  },
});
