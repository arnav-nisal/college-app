import React from "react";
import {
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "../../context/AuthContext";

export default function ExamsScreen() {
  const { user } = useAuth();

  return (
    <SafeAreaView style={styles.safeArea}>
      {/* Top Header */}
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Examinations</Text>
        <Text style={styles.headerSubtitle}>
          Winter 2026 Academic Session • Examination Cell
        </Text>
      </View>

      <ScrollView
        contentContainerStyle={styles.emptyContainer}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.emptyIconCircle}>
          <Ionicons name="calendar-outline" size={36} color="#38BDF8" />
        </View>

        <View style={styles.badge}>
          <Text style={styles.badgeText}>COMING SOON</Text>
        </View>

        <Text style={styles.emptyTitle}>Exams & Hall Tickets</Text>
        <Text style={styles.emptySubtitle}>
          Examination timetables, digital hall tickets, seating arrangements, and verified scorecards will be published here.
        </Text>

        {/* User Identity Verification Strip */}
        {user?.college_id && (
          <View style={styles.studentStrip}>
            <View style={styles.stripRow}>
              <Text style={styles.stripLabel}>Registered Candidate</Text>
              <Text style={styles.stripValue}>{user.full_name}</Text>
            </View>
            <View style={styles.stripRow}>
              <Text style={styles.stripLabel}>Verified PRN</Text>
              <Text style={styles.stripValue}>{user.college_id}</Text>
            </View>
          </View>
        )}

        <View style={styles.infoCard}>
          <Ionicons name="information-circle-outline" size={18} color="#38BDF8" />
          <Text style={styles.infoText}>
            Digital hall tickets will activate 7 days prior to university commencement dates.
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: "#0A0F1D",
  },
  header: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#1E293B",
  },
  headerTitle: {
    fontSize: 22,
    fontWeight: "700",
    color: "#F8FAFC",
  },
  headerSubtitle: {
    fontSize: 12,
    color: "#94A3B8",
    marginTop: 2,
  },
  emptyContainer: {
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 28,
    paddingBottom: 40,
  },
  emptyIconCircle: {
    width: 76,
    height: 76,
    borderRadius: 26,
    backgroundColor: "rgba(56, 189, 248, 0.1)",
    borderWidth: 1,
    borderColor: "rgba(56, 189, 248, 0.25)",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
  },
  badge: {
    backgroundColor: "rgba(56, 189, 248, 0.15)",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    marginBottom: 12,
  },
  badgeText: {
    color: "#38BDF8",
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.8,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: "700",
    color: "#F8FAFC",
    textAlign: "center",
    marginBottom: 8,
  },
  emptySubtitle: {
    fontSize: 13,
    color: "#94A3B8",
    textAlign: "center",
    lineHeight: 19,
    marginBottom: 20,
  },
  studentStrip: {
    width: "100%",
    maxWidth: 340,
    backgroundColor: "#111827",
    borderWidth: 1,
    borderColor: "#1E293B",
    borderRadius: 14,
    padding: 14,
    gap: 8,
    marginBottom: 14,
  },
  stripRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  stripLabel: {
    fontSize: 11,
    color: "#64748B",
    fontWeight: "500",
  },
  stripValue: {
    fontSize: 12,
    color: "#F1F5F9",
    fontWeight: "600",
  },
  infoCard: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#111827",
    borderWidth: 1,
    borderColor: "#1E293B",
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 10,
    maxWidth: 340,
  },
  infoText: {
    flex: 1,
    fontSize: 12,
    color: "#64748B",
    lineHeight: 16,
  },
});
