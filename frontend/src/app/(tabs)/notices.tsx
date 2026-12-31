import React from "react";
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import { Feather, Ionicons } from "@expo/vector-icons";
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";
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

const triggerLightHaptic = () => {
  if (Platform.OS !== "web") {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  }
};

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

export default function NoticesScreen() {
  const router = useRouter();
  const ctaScale = useSharedValue(1);

  const ctaAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: ctaScale.get() }],
  }));

  return (
    <SafeAreaView style={styles.safeArea} edges={["top"]}>
      {/* Top Header */}
      <Animated.View entering={fadeEnter(220)} style={styles.header}>
        <View style={styles.headerTitleRow}>
          <Text style={styles.headerTitle}>Official Circulars</Text>
          <View style={styles.headerDot} />
        </View>
        <Text style={styles.headerSubtitle}>
          Verified notices and university broadcasts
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
        <Animated.View
          entering={riseEnter(45, 300)}
          style={styles.moduleCard}
        >
          <CornerBrackets />
          <View style={styles.moduleHeader}>
            <View style={styles.haloOuter}>
              <View style={styles.haloInner}>
                <Ionicons
                  name="megaphone-outline"
                  size={24}
                  color={Colors.textPrimary}
                />
              </View>
            </View>
            <View style={styles.badge}>
              <Text style={styles.badgeText}>UPCOMING MODULE</Text>
            </View>
          </View>

          <Text style={styles.moduleTitle}>Official Notices Portal</Text>
          <Text style={styles.moduleSubtitle}>
            Signed departmental circulars, academic calendars, and urgent
            campus-wide bulletins will be published here directly by HODs,
            Deans, and administration.
          </Text>

          <View style={styles.infoRow}>
            <Ionicons
              name="checkmark-circle-outline"
              size={16}
              color={Colors.emerald}
            />
            <Text style={styles.infoText}>
              Targeted by school, department, and semester
            </Text>
          </View>
        </Animated.View>

        <Animated.View entering={riseEnter(100, 300)}>
          <Animated.View style={ctaAnimatedStyle}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Open Broadcast Channels"
              onPressIn={() => {
                ctaScale.set(
                  withSpring(0.97, {
                    duration: 220,
                    dampingRatio: 0.85,
                    reduceMotion: ReduceMotion.System,
                  })
                );
              }}
              onPressOut={() => {
                ctaScale.set(
                  withSpring(1, {
                    duration: 220,
                    dampingRatio: 0.85,
                    reduceMotion: ReduceMotion.System,
                  })
                );
              }}
              style={({ pressed }) => [
                styles.ctaCard,
                pressed && styles.cardPressed,
              ]}
              onPress={() => {
                triggerLightHaptic();
                router.push("/(tabs)/messages");
              }}
            >
              <View style={styles.ctaIcon}>
                <Ionicons
                  name="chatbubbles-outline"
                  size={21}
                  color={Colors.textPrimary}
                />
              </View>
              <View style={styles.ctaTextGroup}>
                <Text style={styles.ctaTitle}>Open Broadcast Channels</Text>
                <Text style={styles.ctaSubtitle}>
                  Live official announcements are active today in Messages
                </Text>
              </View>
              <Feather
                name="arrow-up-right"
                size={18}
                color={Colors.textSecondary}
              />
            </Pressable>
          </Animated.View>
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
  cardPressed: {
    backgroundColor: Colors.cardHover,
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
    backgroundColor: CREAM_TINT,
    borderWidth: 1,
    borderColor: Colors.primaryBorder,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    borderCurve: "continuous",
  },
  badgeText: {
    color: BADGE_INK,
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
  ctaCard: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radii.lg,
    borderCurve: "continuous",
    padding: 16,
    gap: 12,
    ...CardElevation,
  },
  ctaIcon: {
    width: 44,
    height: 44,
    borderRadius: 13,
    borderCurve: "continuous",
    backgroundColor: CREAM_TINT,
    borderWidth: 1,
    borderColor: Colors.primaryBorder,
    alignItems: "center",
    justifyContent: "center",
  },
  ctaTextGroup: {
    flex: 1,
  },
  ctaTitle: {
    fontSize: 14,
    fontWeight: "700",
    color: Colors.textPrimary,
  },
  ctaSubtitle: {
    fontSize: 12,
    color: Colors.textSecondary,
    marginTop: 2,
  },
});
