import React from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "../../context/AuthContext";
import { FadeInView } from "../../components/Motion";
import { CardElevation, Colors, Radii, Typography } from "../../constants/theme";

export default function ExamsScreen() {
  const { user } = useAuth();
  const isFaculty = user?.account_type === "faculty";

  return (
    <SafeAreaView style={styles.safeArea}>
      {/* Top Header */}
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Examinations</Text>
        <Text style={styles.headerSubtitle}>
          Academic Session 2026–27 • Examination Cell
        </Text>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Identity Verification Strip */}
        <FadeInView index={0} style={styles.identityStrip}>
          <View style={styles.stripRow}>
            <Text style={styles.stripLabel}>
              {isFaculty ? "Verified Faculty" : "Registered Candidate"}
            </Text>
            <Text style={styles.stripValue}>{user?.full_name}</Text>
          </View>
          <View style={styles.stripRow}>
            <Text style={styles.stripLabel}>
              {isFaculty ? "Employee ID" : "Verified PRN"}
            </Text>
            <Text style={styles.stripValue}>
              {user?.faculty_profile?.employee_id ||
                user?.college_id ||
                "Pending"}
            </Text>
          </View>
        </FadeInView>

        <FadeInView index={1} style={styles.moduleCard}>
          <View style={styles.moduleHeader}>
            <View style={styles.iconCircle}>
              <Ionicons
                name="calendar-outline"
                size={28}
                color={Colors.primary}
              />
            </View>
            <View style={styles.badge}>
              <Text style={styles.badgeText}>UPCOMING MODULE</Text>
            </View>
          </View>

          <Text style={styles.moduleTitle}>
            {isFaculty
              ? "Invigilation & Assessment Portal"
              : "Exams & Digital Hall Tickets"}
          </Text>
          <Text style={styles.moduleSubtitle}>
            {isFaculty
              ? "Invigilation duty rosters, seating charts, and internal assessment submission workflows will be available here."
              : "Examination timetables, digital hall tickets, room seating arrangements, and verified grade cards will be published here."}
          </Text>

          <View style={styles.infoRow}>
            <Ionicons
              name="information-circle-outline"
              size={16}
              color={Colors.primary}
            />
            <Text style={styles.infoText}>
              Digital hall tickets activate 7 days prior to exam commencement.
            </Text>
          </View>
        </FadeInView>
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
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 12,
    backgroundColor: Colors.bgElevated,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  headerTitle: {
    fontSize: 22,
    fontWeight: "700",
    color: Colors.textPrimary,
  },
  headerSubtitle: {
    fontSize: 12,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  scrollContent: {
    padding: 18,
    gap: 14,
  },
  identityStrip: {
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radii.lg,
    padding: 14,
    gap: 8,
    ...CardElevation,
  },
  stripRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  stripLabel: {
    fontSize: 12,
    color: Colors.textMuted,
    fontWeight: "500",
  },
  stripValue: {
    fontSize: 13,
    color: Colors.textPrimary,
    fontWeight: "600",
  },
  moduleCard: {
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radii.xl,
    padding: 20,
    gap: 12,
    ...CardElevation,
  },
  moduleHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  iconCircle: {
    width: 56,
    height: 56,
    borderRadius: 18,
    backgroundColor: Colors.primarySoft,
    borderWidth: 1,
    borderColor: Colors.primaryBorder,
    alignItems: "center",
    justifyContent: "center",
  },
  badge: {
    backgroundColor: Colors.primarySoft,
    borderWidth: 1,
    borderColor: Colors.primaryBorder,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  badgeText: {
    color: Colors.primary,
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 0.8,
  },
  moduleTitle: {
    fontSize: 18,
    fontWeight: "700",
    color: Colors.textPrimary,
  },
  moduleSubtitle: {
    ...Typography.body,
    fontSize: 13,
    color: Colors.textSecondary,
  },
  infoRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: Colors.borderSubtle,
  },
  infoText: {
    flex: 1,
    fontSize: 12,
    color: Colors.textSecondary,
  },
});
