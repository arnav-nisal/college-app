import React from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  ReduceMotion,
} from "react-native-reanimated";
import { useAuth } from "../../context/AuthContext";
import {
  CardElevation,
  Colors,
  DASH_COUNT,
  Radii,
  SERIF_FONT,
  Typography,
} from "../../constants/theme";

const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);
const DASHES = Array.from({ length: DASH_COUNT });
const CREAM_TINT = "#FBF0DC";
const BADGE_INK = "#8C4F0B";

const fadeEnter = (duration = 220) =>
  FadeIn.duration(duration)
    .easing(EASE_OUT)
    .reduceMotion(ReduceMotion.System);

const riseEnter = (delay: number, duration = 300) =>
  FadeInDown.delay(delay)
    .duration(duration)
    .easing(EASE_OUT)
    .withInitialValues({
      opacity: 0,
      transform: [{ translateY: 10 }],
    })
    .reduceMotion(ReduceMotion.System);

function CornerBrackets() {
  return (
    <>
      <View
        pointerEvents="none"
        style={[styles.cornerBracket, styles.cornerTL]}
      />
      <View
        pointerEvents="none"
        style={[styles.cornerBracket, styles.cornerTR]}
      />
      <View
        pointerEvents="none"
        style={[styles.cornerBracket, styles.cornerBL]}
      />
      <View
        pointerEvents="none"
        style={[styles.cornerBracket, styles.cornerBR]}
      />
    </>
  );
}

export default function ExamsScreen() {
  const { user } = useAuth();
  const isFaculty = user?.account_type === "faculty";

  return (
    <SafeAreaView style={styles.safeArea} edges={["top"]}>
      {/* Top Header */}
      <Animated.View entering={fadeEnter(220)} style={styles.header}>
        <View style={styles.headerTitleRow}>
          <Text style={styles.headerTitle}>Examinations</Text>
          <View style={styles.headerDot} />
        </View>
        <Text style={styles.headerSubtitle}>
          Academic Session 2026–27 • Examination Cell
        </Text>
        <View style={styles.dashRule} accessibilityElementsHidden>
          {DASHES.map((_, index) => (
            <View key={index} style={styles.dashSegment} />
          ))}
        </View>
      </Animated.View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Identity Verification Strip */}
        <Animated.View
          entering={riseEnter(45, 300)}
          style={[
            styles.identityStrip,
            {
              borderLeftWidth: 3,
              borderLeftColor: isFaculty
                ? Colors.faculty
                : Colors.primaryBright,
            },
          ]}
        >
          <View style={styles.stripRow}>
            <Text style={styles.stripLabel}>
              {isFaculty ? "Verified Faculty" : "Registered Candidate"}
            </Text>
            <Text style={styles.stripValue}>{user?.full_name}</Text>
          </View>
          <View style={styles.stripDivider} />
          <View style={styles.stripRow}>
            <Text style={styles.stripLabel}>
              {isFaculty ? "Employee ID" : "Verified PRN"}
            </Text>
            <View
              style={[
                styles.idPill,
                isFaculty ? styles.pillFaculty : styles.pillCream,
              ]}
            >
              <Text
                style={[
                  styles.idPillText,
                  {
                    color: isFaculty ? Colors.inkOnDark : Colors.textPrimary,
                  },
                ]}
              >
                {user?.faculty_profile?.employee_id ||
                  user?.college_id ||
                  "Pending"}
              </Text>
            </View>
          </View>
        </Animated.View>

        <Animated.View
          entering={riseEnter(100, 300)}
          style={styles.moduleCard}
        >
          <CornerBrackets />
          <View style={styles.moduleHeader}>
            {isFaculty ? (
              <View style={styles.iconBoxFaculty}>
                <Ionicons
                  name="calendar-outline"
                  size={25}
                  color={Colors.primaryBright}
                />
              </View>
            ) : (
              <View style={styles.haloOuter}>
                <View style={styles.haloInner}>
                  <Ionicons
                    name="calendar-outline"
                    size={24}
                    color={Colors.textPrimary}
                  />
                </View>
              </View>
            )}
            <View
              style={[
                styles.badge,
                isFaculty ? styles.pillFaculty : styles.pillCream,
              ]}
            >
              <Text
                style={[
                  styles.badgeText,
                  {
                    color: isFaculty ? Colors.inkOnDark : BADGE_INK,
                  },
                ]}
              >
                UPCOMING MODULE
              </Text>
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
              color={isFaculty ? Colors.faculty : Colors.textPrimary}
            />
            <Text style={styles.infoText}>
              Digital hall tickets activate 7 days prior to exam commencement.
            </Text>
          </View>
        </Animated.View>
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
  headerTitleRow: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 5,
  },
  headerTitle: {
    fontSize: 23,
    fontWeight: "800",
    color: Colors.textPrimary,
    letterSpacing: -0.4,
  },
  headerDot: {
    width: 5.5,
    height: 5.5,
    borderRadius: 1.5,
    backgroundColor: Colors.primaryBright,
  },
  headerSubtitle: {
    fontFamily: SERIF_FONT,
    fontStyle: "italic",
    fontSize: 12.5,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  dashRule: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 8,
  },
  dashSegment: {
    width: 10,
    height: 1.5,
    borderRadius: 1,
    backgroundColor: Colors.dashAmber,
    opacity: 0.72,
  },
  scrollContent: {
    padding: 18,
    paddingBottom: 32,
    gap: 14,
  },
  identityStrip: {
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radii.lg,
    borderCurve: "continuous",
    padding: 15,
    gap: 10,
    ...CardElevation,
  },
  stripRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 12,
  },
  stripDivider: {
    height: 1,
    backgroundColor: Colors.borderSubtle,
  },
  stripLabel: {
    fontSize: 12,
    color: Colors.textMuted,
    fontWeight: "600",
  },
  stripValue: {
    flexShrink: 1,
    textAlign: "right",
    fontSize: 13.5,
    color: Colors.textPrimary,
    fontWeight: "700",
  },
  pillCream: {
    backgroundColor: CREAM_TINT,
    borderColor: Colors.primaryBorder,
  },
  pillFaculty: {
    backgroundColor: Colors.faculty,
    borderColor: Colors.faculty,
  },
  idPill: {
    borderWidth: 1,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: Radii.pill,
    borderCurve: "continuous",
  },
  idPillText: {
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.2,
  },
  cornerBracket: {
    position: "absolute",
    width: 11,
    height: 11,
    borderColor: Colors.bracket,
  },
  cornerTL: {
    top: 10,
    left: 10,
    borderTopWidth: 1,
    borderLeftWidth: 1,
  },
  cornerTR: {
    top: 10,
    right: 10,
    borderTopWidth: 1,
    borderRightWidth: 1,
  },
  cornerBL: {
    bottom: 10,
    left: 10,
    borderBottomWidth: 1,
    borderLeftWidth: 1,
  },
  cornerBR: {
    bottom: 10,
    right: 10,
    borderBottomWidth: 1,
    borderRightWidth: 1,
  },
  moduleCard: {
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radii.xl,
    borderCurve: "continuous",
    padding: 20,
    gap: 12,
    overflow: "hidden",
    ...CardElevation,
  },
  moduleHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  iconBoxFaculty: {
    width: 54,
    height: 54,
    borderRadius: 16,
    borderCurve: "continuous",
    backgroundColor: Colors.faculty,
    alignItems: "center",
    justifyContent: "center",
  },
  haloOuter: {
    width: 58,
    height: 58,
    borderRadius: 18,
    borderCurve: "continuous",
    backgroundColor: CREAM_TINT,
    borderWidth: 1,
    borderColor: Colors.primaryBorder,
    alignItems: "center",
    justifyContent: "center",
  },
  haloInner: {
    width: 42,
    height: 42,
    borderRadius: 13,
    borderCurve: "continuous",
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
    alignItems: "center",
    justifyContent: "center",
  },
  badge: {
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    borderCurve: "continuous",
  },
  badgeText: {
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
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: Colors.borderSubtle,
  },
  infoText: {
    flex: 1,
    fontSize: 12,
    color: Colors.textSecondary,
  },
});
