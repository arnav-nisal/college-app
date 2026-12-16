import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "../context/AuthContext";
import { CardElevation, Colors, Radii } from "../constants/theme";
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
        color: "#EF4444",
        bg: "rgba(239, 68, 68, 0.12)",
        border: "rgba(239, 68, 68, 0.3)",
      };
    case "abusive_explicit":
      return {
        label: "Abusive / Explicit",
        color: "#F59E0B",
        bg: "rgba(245, 158, 11, 0.12)",
        border: "rgba(245, 158, 11, 0.3)",
      };
    case "harassment_bullying":
    default:
      return {
        label: "Harassment / Bullying",
        color: "#38BDF8",
        bg: "rgba(56, 189, 248, 0.12)",
        border: "rgba(56, 189, 248, 0.3)",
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
    setUpdatingId(reportId);
    try {
      const updated = await resolveAdminReport(reportId, nextStatus);
      setReports((prev) =>
        prev.map((r) => (r.id === reportId ? updated : r))
      );
    } catch (err) {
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
            style={styles.backButton}
            onPress={() => router.back()}
            hitSlop={8}
          >
            <Ionicons name="arrow-back" size={20} color="#F8FAFC" />
          </Pressable>
          <Text style={styles.headerTitle}>Moderation Reports</Text>
          <View style={{ width: 36 }} />
        </View>

        <View style={styles.centeredBox}>
          <Ionicons name="lock-closed" size={36} color="#EF4444" />
          <Text style={styles.restrictedTitle}>Super Admin Access Only</Text>
          <Text style={styles.restrictedSub}>
            Only campus super administrators can review reported message disclosures.
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.header}>
        <Pressable
          style={styles.backButton}
          onPress={() => router.back()}
          hitSlop={8}
        >
          <Ionicons name="arrow-back" size={20} color="#F8FAFC" />
        </Pressable>
        <Text style={styles.headerTitle}>Moderation Reports</Text>
        <View style={{ width: 36 }} />
      </View>

      {/* Audit & Isolation Note */}
      <View style={styles.auditBanner}>
        <Ionicons name="shield-checkmark-outline" size={16} color="#38BDF8" />
        <Text style={styles.auditBannerText}>
          Only the explicitly reported single-message snapshot is visible. All
          queue views and resolutions are recorded in the admin audit log.
        </Text>
      </View>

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
              style={[styles.filterChip, active && styles.filterChipActive]}
              onPress={() => setFilter(opt)}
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
          <Ionicons name="alert-circle" size={16} color="#EF4444" />
          <Text style={styles.errorText}>{errorMsg}</Text>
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
            tintColor="#38BDF8"
          />
        }
      >
        {loading ? (
          <View style={styles.centeredBox}>
            <ActivityIndicator size="small" color="#38BDF8" />
          </View>
        ) : reports.length === 0 ? (
          <View style={styles.centeredBox}>
            <Ionicons name="shield-checkmark-outline" size={34} color="#64748B" />
            <Text style={styles.emptyText}>No reports in this category.</Text>
          </View>
        ) : (
          reports.map((report) => {
            const cat = getCategoryMeta(report.category);
            return (
              <View key={report.id} style={styles.reportCard}>
                <View style={styles.cardTopRow}>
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

                  <Text style={styles.timestampText}>
                    {new Date(report.created_at).toLocaleDateString()}
                  </Text>
                </View>

                <View style={styles.partiesBox}>
                  <View style={styles.partyRow}>
                    <Text style={styles.partyLabel}>Reported User:</Text>
                    <Text style={styles.partyValue} numberOfLines={1}>
                      {report.reported_user_name} ({report.reported_user_email})
                    </Text>
                  </View>
                  <View style={styles.partyRow}>
                    <Text style={styles.partyLabel}>Reporter:</Text>
                    <Text style={styles.partyValue} numberOfLines={1}>
                      {report.reporter_name} ({report.reporter_email})
                    </Text>
                  </View>
                </View>

                <View style={styles.excerptBox}>
                  <Text style={styles.excerptLabel}>
                    Isolated Message Snapshot
                  </Text>
                  <Text style={styles.excerptText}>
                    {report.snapshot_plaintext}
                  </Text>
                </View>

                <View>
                  <Text style={styles.reasonLabel}>Reporter Explanation</Text>
                  <Text style={styles.reasonText}>{report.reason_text}</Text>
                </View>

                <View style={styles.statusRow}>
                  {RESOLUTION_OPTIONS.map((st) => {
                    const selected = report.status === st;
                    return (
                      <Pressable
                        key={st}
                        disabled={updatingId === report.id}
                        style={[
                          styles.statusBtn,
                          selected && styles.statusBtnActive,
                        ]}
                        onPress={() => void handleStatusChange(report.id, st)}
                      >
                        <Text
                          style={[
                            styles.statusBtnText,
                            selected && styles.statusBtnTextActive,
                          ]}
                        >
                          {formatStatusLabel(st)}
                        </Text>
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
  headerTitle: {
    fontSize: 17,
    fontWeight: "700",
    color: "#F8FAFC",
  },
  auditBanner: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    marginHorizontal: 16,
    marginTop: 12,
    padding: 11,
    borderRadius: 12,
    backgroundColor: "rgba(56, 189, 248, 0.1)",
    borderWidth: 1,
    borderColor: "rgba(56, 189, 248, 0.25)",
  },
  auditBannerText: {
    flex: 1,
    fontSize: 12,
    color: "#BAE6FD",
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
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: "#111827",
    borderWidth: 1,
    borderColor: "#1E293B",
  },
  filterChipActive: {
    backgroundColor: "#38BDF8",
    borderColor: "#38BDF8",
  },
  filterChipText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#94A3B8",
  },
  filterChipTextActive: {
    color: "#0A0F1D",
  },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "rgba(239, 68, 68, 0.12)",
    marginHorizontal: 16,
    padding: 10,
    borderRadius: 10,
  },
  errorText: {
    flex: 1,
    fontSize: 12,
    color: "#FCA5A5",
  },
  scrollContent: {
    padding: 16,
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
  restrictedTitle: {
    fontSize: 17,
    fontWeight: "700",
    color: "#F8FAFC",
  },
  restrictedSub: {
    fontSize: 13,
    color: "#94A3B8",
    textAlign: "center",
  },
  emptyText: {
    fontSize: 13,
    color: "#64748B",
  },
  reportCard: {
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radii.lg,
    padding: 15,
    gap: 12,
    ...CardElevation,
  },
  cardTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  verifyBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
  },
  verifyBadgeText: {
    fontSize: 11,
    fontWeight: "600",
  },
  partiesBox: {
    gap: 4,
    paddingHorizontal: 2,
  },
  partyRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  partyLabel: {
    fontSize: 11,
    fontWeight: "600",
    color: "#64748B",
  },
  partyValue: {
    flex: 1,
    fontSize: 12,
    color: "#CBD5E1",
  },
  timestampText: {
    fontSize: 11,
    color: "#64748B",
  },
  excerptBox: {
    backgroundColor: "#0A0F1D",
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: "#1E293B",
    gap: 4,
  },
  excerptLabel: {
    fontSize: 11,
    color: "#64748B",
    fontWeight: "500",
  },
  excerptText: {
    fontSize: 13,
    color: "#F1F5F9",
    lineHeight: 19,
  },
  reasonLabel: {
    fontSize: 11,
    color: "#64748B",
    fontWeight: "500",
  },
  reasonText: {
    fontSize: 13,
    color: "#CBD5E1",
    marginTop: 2,
  },
  statusRow: {
    flexDirection: "row",
    gap: 8,
  },
  statusBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: "#0A0F1D",
    borderWidth: 1,
    borderColor: "#1E293B",
    alignItems: "center",
  },
  statusBtnActive: {
    backgroundColor: "rgba(56, 189, 248, 0.15)",
    borderColor: "#38BDF8",
  },
  statusBtnText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#94A3B8",
  },
  statusBtnTextActive: {
    color: "#38BDF8",
  },
});
