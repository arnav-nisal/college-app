import React from "react";
import {
  Platform,
  Pressable,
  ScrollView,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import { Feather, Ionicons } from "@expo/vector-icons";
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  Keyframe,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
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
const CREAM_PRESSED = "#F3E2C4";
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

const heroEnter = new Keyframe({
  0: {
    opacity: 0,
    transform: [{ translateY: 8 }, { scale: 0.96 }],
  },
  100: {
    opacity: 1,
    transform: [{ translateY: 0 }, { scale: 1 }],
    easing: EASE_OUT,
  },
})
  .delay(45)
  .duration(300)
  .reduceMotion(ReduceMotion.System);

const triggerLightHaptic = () => {
  if (Platform.OS !== "web") {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  }
};

function ScalePressable({
  children,
  onPress,
  style,
  containerStyle,
  pressedBg,
  accessibilityLabel,
}: {
  children: React.ReactNode;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
  containerStyle?: StyleProp<ViewStyle>;
  pressedBg?: string;
  accessibilityLabel?: string;
}) {
  const scale = useSharedValue(1);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.get() }],
  }));

  return (
    <Animated.View style={[containerStyle, animatedStyle]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        onPressIn={() => {
          scale.set(
            withSpring(0.97, {
              duration: 220,
              dampingRatio: 0.85,
              reduceMotion: ReduceMotion.System,
            })
          );
        }}
        onPressOut={() => {
          scale.set(
            withSpring(1, {
              duration: 220,
              dampingRatio: 0.85,
              reduceMotion: ReduceMotion.System,
            })
          );
        }}
        onPress={onPress}
        style={({ pressed }) => [
          style,
          pressed && pressedBg ? { backgroundColor: pressedBg } : null,
        ]}
      >
        {children}
      </Pressable>
    </Animated.View>
  );
}

function CornerBrackets({ color = Colors.bracket }: { color?: string }) {
  return (
    <>
      <View
        pointerEvents="none"
        style={[
          styles.cornerBracket,
          styles.cornerTL,
          { borderColor: color },
        ]}
      />
      <View
        pointerEvents="none"
        style={[
          styles.cornerBracket,
          styles.cornerTR,
          { borderColor: color },
        ]}
      />
      <View
        pointerEvents="none"
        style={[
          styles.cornerBracket,
          styles.cornerBL,
          { borderColor: color },
        ]}
      />
      <View
        pointerEvents="none"
        style={[
          styles.cornerBracket,
          styles.cornerBR,
          { borderColor: color },
        ]}
      />
    </>
  );
}

export default function HomeScreen() {
  const router = useRouter();
  const { user } = useAuth();

  const isFaculty = user?.account_type === "faculty";
  const firstName = user?.full_name?.split(" ")[0] || "Member";
  const roleAccent = isFaculty ? Colors.faculty : Colors.primary;
  const roleAccentSoft = isFaculty ? Colors.facultySoft : CREAM_TINT;
  const roleAccentBorder = isFaculty
    ? Colors.facultyBorder
    : Colors.primaryBorder;

  const subtitleText = isFaculty
    ? [
        user?.faculty_profile?.designation || "Faculty & Staff",
        user?.faculty_profile?.department || user?.department,
      ]
        .filter(Boolean)
        .join(" • ")
    : [user?.program || user?.department, user?.academic_year]
        .filter(Boolean)
        .join(" • ") || "DES Pune University";

  const navigateWithHaptic = (route: "/(tabs)/messages" | "/(tabs)/profile") => {
    triggerLightHaptic();
    router.push(route);
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={["top"]}>
      {/* Top App Bar */}
      <Animated.View entering={fadeEnter(220)} style={styles.topBar}>
        <View style={styles.branding}>
          <View style={styles.brandIcon}>
            <Ionicons name="school" size={19} color={Colors.primaryBright} />
          </View>
          <View style={styles.brandTitleRow}>
            <Text style={styles.brandTitle}>DESPU Connect</Text>
            <View style={styles.brandDot} />
          </View>
        </View>
        <ScalePressable
          accessibilityLabel={isFaculty ? "Open Faculty ID" : "Open Campus ID"}
          pressedBg={isFaculty ? Colors.espressoPressed : CREAM_PRESSED}
          style={[
            styles.idChip,
            isFaculty ? styles.idChipFaculty : styles.idChipStudent,
          ]}
          onPress={() => navigateWithHaptic("/(tabs)/profile")}
        >
          <Ionicons
            name="id-card-outline"
            size={15}
            color={isFaculty ? Colors.primaryBright : Colors.textPrimary}
          />
          <Text
            style={[
              styles.idChipText,
              {
                color: isFaculty ? Colors.inkOnDark : Colors.textPrimary,
              },
            ]}
          >
            {isFaculty ? "Faculty ID" : "Campus ID"}
          </Text>
        </ScalePressable>
      </Animated.View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Welcome Hero Card */}
        <Animated.View entering={heroEnter} style={styles.greetingCard}>
          <View
            pointerEvents="none"
            style={[styles.cornerBracket, styles.cornerTR]}
          />
          <View
            pointerEvents="none"
            style={[styles.cornerBracket, styles.cornerBL]}
          />
          <View style={styles.greetingMetaRow}>
            <View
              style={[
                styles.rolePill,
                {
                  backgroundColor: roleAccentSoft,
                  borderColor: roleAccentBorder,
                },
              ]}
            >
              <View
                style={[
                  styles.rolePillDot,
                  {
                    backgroundColor: isFaculty
                      ? Colors.faculty
                      : Colors.primaryBright,
                  },
                ]}
              />
              <Text
                style={[
                  styles.greetingOverline,
                  { color: isFaculty ? Colors.faculty : BADGE_INK },
                ]}
              >
                {isFaculty ? "FACULTY & STAFF WORKSPACE" : "STUDENT WORKSPACE"}
              </Text>
            </View>
          </View>
          <Text style={styles.greetingText}>
            Welcome back,{" "}
            <Text style={{ color: roleAccent }}>{firstName}</Text>
          </Text>
          <Text style={styles.greetingSubtext}>{subtitleText}</Text>
          <View style={styles.dashRule} accessibilityElementsHidden>
            {DASHES.map((_, index) => (
              <View key={index} style={styles.dashSegment} />
            ))}
          </View>
        </Animated.View>

        {/* Quick Actions */}
        <Animated.View entering={riseEnter(100, 300)} style={styles.quickGrid}>
          <ScalePressable
            accessibilityLabel="Open Messages"
            containerStyle={styles.quickTileWrap}
            style={styles.quickTile}
            pressedBg={Colors.cardHover}
            onPress={() => navigateWithHaptic("/(tabs)/messages")}
          >
            <View style={styles.quickTopRow}>
              <View style={styles.quickIconBoxCream}>
                <Ionicons
                  name="chatbubbles-outline"
                  size={22}
                  color={Colors.textPrimary}
                />
              </View>
              <Feather
                name="arrow-up-right"
                size={16}
                color={Colors.textSecondary}
              />
            </View>
            <Text style={styles.quickTitle}>Messages</Text>
            <Text style={styles.quickSubtitle}>
              Groups, broadcasts & cloud-synced DMs
            </Text>
          </ScalePressable>

          <ScalePressable
            accessibilityLabel="Open Digital ID"
            containerStyle={styles.quickTileWrap}
            style={styles.quickTile}
            pressedBg={Colors.cardHover}
            onPress={() => navigateWithHaptic("/(tabs)/profile")}
          >
            <View style={styles.quickTopRow}>
              <View style={styles.quickIconBoxEspresso}>
                <Ionicons
                  name="shield-checkmark-outline"
                  size={22}
                  color={Colors.primaryBright}
                />
              </View>
              <Feather
                name="arrow-up-right"
                size={16}
                color={Colors.textSecondary}
              />
            </View>
            <Text style={styles.quickTitle}>Digital ID</Text>
            <Text style={styles.quickSubtitle}>
              {isFaculty ? "Credentials & quiet mode" : "PRN & academic card"}
            </Text>
          </ScalePressable>
        </Animated.View>

        {/* Upcoming Campus Feed Preview */}
        <Animated.View
          entering={riseEnter(155, 320)}
          style={styles.moduleCard}
        >
          <CornerBrackets />
          <View style={styles.moduleHeader}>
            <View style={styles.haloOuter}>
              <View style={styles.haloInner}>
                <Ionicons
                  name="newspaper-outline"
                  size={22}
                  color={Colors.textPrimary}
                />
              </View>
            </View>
            <View style={styles.moduleBadge}>
              <Text style={styles.moduleBadgeText}>UPCOMING MODULE</Text>
            </View>
          </View>
          <Text style={styles.moduleTitle}>Campus Activity Feed</Text>
          <Text style={styles.moduleSubtitle}>
            Department highlights, club events, research showcases, and
            campus-wide photo updates will appear here in the next release.
          </Text>
          <View style={styles.moduleFooter}>
            <Ionicons
              name="sparkles-outline"
              size={14}
              color={Colors.textPrimary}
            />
            <Text style={styles.moduleFooterText}>
              Curated daily across schools & student clubs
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
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingVertical: 12,
    backgroundColor: Colors.bgElevated,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  branding: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  brandIcon: {
    width: 36,
    height: 36,
    borderRadius: 11,
    borderCurve: "continuous",
    backgroundColor: Colors.faculty,
    alignItems: "center",
    justifyContent: "center",
  },
  brandTitleRow: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 4,
  },
  brandTitle: {
    fontSize: 19,
    fontWeight: "800",
    color: Colors.textPrimary,
    letterSpacing: -0.4,
  },
  brandDot: {
    width: 5.5,
    height: 5.5,
    borderRadius: 1.5,
    backgroundColor: Colors.primaryBright,
  },
  idChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderWidth: 1,
    paddingHorizontal: 11,
    paddingVertical: 6.5,
    borderRadius: Radii.pill,
    borderCurve: "continuous",
  },
  idChipStudent: {
    backgroundColor: CREAM_TINT,
    borderColor: Colors.primaryBorder,
  },
  idChipFaculty: {
    backgroundColor: Colors.faculty,
    borderColor: Colors.faculty,
  },
  idChipText: {
    fontSize: 12,
    fontWeight: "700",
  },
  scrollContent: {
    padding: 18,
    paddingBottom: 32,
    gap: 15,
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
  greetingCard: {
    backgroundColor: Colors.card,
    borderRadius: Radii.xl,
    borderCurve: "continuous",
    padding: 20,
    borderWidth: 1,
    borderColor: Colors.border,
    gap: 6,
    overflow: "hidden",
    ...CardElevation,
  },
  greetingMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 2,
  },
  rolePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: 1,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: Radii.pill,
    borderCurve: "continuous",
  },
  rolePillDot: {
    width: 5,
    height: 5,
    borderRadius: 1.5,
  },
  greetingOverline: {
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 0.85,
  },
  greetingText: {
    ...Typography.h1,
    fontSize: 23,
    color: Colors.textPrimary,
    marginTop: 2,
  },
  greetingSubtext: {
    fontFamily: SERIF_FONT,
    fontStyle: "italic",
    fontSize: 13,
    lineHeight: 19,
    color: Colors.textSecondary,
  },
  dashRule: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 6,
  },
  dashSegment: {
    width: 10,
    height: 1.5,
    borderRadius: 1,
    backgroundColor: Colors.dashAmber,
    opacity: 0.72,
  },
  quickGrid: {
    flexDirection: "row",
    gap: 12,
  },
  quickTileWrap: {
    flex: 1,
  },
  quickTile: {
    flex: 1,
    backgroundColor: Colors.card,
    borderRadius: Radii.lg,
    borderCurve: "continuous",
    padding: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    gap: 7,
    ...CardElevation,
  },
  quickTopRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    marginBottom: 4,
  },
  quickIconBoxCream: {
    width: 46,
    height: 46,
    borderRadius: 14,
    borderCurve: "continuous",
    backgroundColor: CREAM_TINT,
    borderWidth: 1,
    borderColor: Colors.primaryBorder,
    alignItems: "center",
    justifyContent: "center",
  },
  quickIconBoxEspresso: {
    width: 46,
    height: 46,
    borderRadius: 14,
    borderCurve: "continuous",
    backgroundColor: Colors.faculty,
    alignItems: "center",
    justifyContent: "center",
  },
  quickTitle: {
    fontSize: 15,
    fontWeight: "700",
    color: Colors.textPrimary,
  },
  quickSubtitle: {
    ...Typography.caption,
    color: Colors.textSecondary,
  },
  moduleCard: {
    backgroundColor: Colors.card,
    borderRadius: Radii.xl,
    borderCurve: "continuous",
    padding: 20,
    borderWidth: 1,
    borderColor: Colors.border,
    gap: 9,
    overflow: "hidden",
    ...CardElevation,
  },
  moduleHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  haloOuter: {
    width: 52,
    height: 52,
    borderRadius: 16,
    borderCurve: "continuous",
    backgroundColor: CREAM_TINT,
    borderWidth: 1,
    borderColor: Colors.primaryBorder,
    alignItems: "center",
    justifyContent: "center",
  },
  haloInner: {
    width: 38,
    height: 38,
    borderRadius: 11,
    borderCurve: "continuous",
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
    alignItems: "center",
    justifyContent: "center",
  },
  moduleBadge: {
    backgroundColor: CREAM_TINT,
    borderWidth: 1,
    borderColor: Colors.primaryBorder,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 7,
    borderCurve: "continuous",
  },
  moduleBadgeText: {
    color: BADGE_INK,
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 0.7,
  },
  moduleTitle: {
    fontSize: 17,
    fontWeight: "700",
    color: Colors.textPrimary,
    marginTop: 2,
  },
  moduleSubtitle: {
    ...Typography.body,
    fontSize: 13,
    color: Colors.textSecondary,
  },
  moduleFooter: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingTop: 8,
    marginTop: 2,
    borderTopWidth: 1,
    borderTopColor: Colors.borderSubtle,
  },
  moduleFooterText: {
    fontFamily: SERIF_FONT,
    fontStyle: "italic",
    fontSize: 12,
    color: Colors.textSecondary,
  },
});
