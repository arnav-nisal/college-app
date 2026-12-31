import React from "react";
import {
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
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
} from "react-native-reanimated";

const SERIF_FONT = Platform.select({
  ios: "Georgia",
  android: "serif",
  default: "Georgia, serif",
});

const DASH_COUNT = 9;
const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);

const fadeEnter = (delay: number, duration = 380) =>
  FadeIn.delay(delay)
    .duration(duration)
    .easing(EASE_OUT)
    .reduceMotion(ReduceMotion.System);

const riseEnter = (delay: number, duration = 420, offsetY = 12) =>
  FadeInDown.delay(delay)
    .duration(duration)
    .easing(EASE_OUT)
    .withInitialValues({
      opacity: 0,
      transform: [{ translateY: offsetY }],
    })
    .reduceMotion(ReduceMotion.System);

const triggerLightHaptic = () => {
  if (Platform.OS !== "web") {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  }
};

const showPortalInfo = () => {
  triggerLightHaptic();
  const message =
    "Institutional Google Sign-In (@despu.edu.in) is required. For access issues, contact your department coordinator.";
  if (Platform.OS === "web") {
    window.alert(`DESPU Connect\n\n${message}`);
  } else {
    Alert.alert("DESPU Connect", message);
  }
};

export default function RoleSelectScreen() {
  const router = useRouter();
  const { width, height } = useWindowDimensions();

  const isCompact = height < 720;
  const isTight = height < 660;

  const horizontalPadding = Math.round(
    Math.min(24, Math.max(18, width * 0.056))
  );
  const navButtonSize = isTight ? 38 : 42;
  const eyebrowSize = isTight ? 17 : isCompact ? 18 : 19;
  const titleSize = isTight ? 28 : isCompact ? 30 : 32;
  const subtitleSize = isTight ? 12.5 : 13;
  const cardPadV = isTight ? 12 : 14;
  const cardPadH = isTight ? 14 : 16;
  const cardGap = isTight ? 12 : 14;
  const ringSize = Math.round(Math.min(360, width * 0.92));
  const glowOuterSize = Math.round(ringSize * 0.78);
  const glowInnerSize = Math.round(ringSize * 0.54);

  const openPortal = (route: "/login" | "/faculty-login") => {
    triggerLightHaptic();
    router.push(route);
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={["top", "bottom"]}>
      <ScrollView
        bounces={false}
        alwaysBounceVertical={false}
        overScrollMode="never"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.container,
          {
            paddingHorizontal: horizontalPadding,
            paddingTop: isTight ? 6 : 8,
            paddingBottom: isTight ? 10 : 12,
            gap: isTight ? 10 : isCompact ? 12 : 14,
          },
        ]}
      >
        {/* Top Navigation Row */}
        <Animated.View entering={fadeEnter(0, 380)} style={styles.navRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Go back"
            hitSlop={8}
            style={({ pressed }) => [
              styles.navButton,
              {
                width: navButtonSize,
                height: navButtonSize,
                borderRadius: navButtonSize / 2,
              },
              pressed && styles.navButtonPressed,
            ]}
            onPress={() => {
              triggerLightHaptic();
              router.back();
            }}
          >
            <Feather name="chevron-left" size={20} color={PALETTE.espresso} />
          </Pressable>

          <View style={styles.navPill}>
            <View style={styles.navPillDot} />
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Portal access information"
            hitSlop={8}
            style={({ pressed }) => [
              styles.navButton,
              {
                width: navButtonSize,
                height: navButtonSize,
                borderRadius: navButtonSize / 2,
              },
              pressed && styles.navButtonPressed,
            ]}
            onPress={showPortalInfo}
          >
            <Feather name="settings" size={18} color={PALETTE.espresso} />
          </Pressable>
        </Animated.View>

        {/* Framed Editorial Body */}
        <View
          style={[
            styles.framedRegion,
            {
              paddingVertical: isTight ? 8 : 10,
              gap: isTight ? 10 : isCompact ? 12 : 14,
            },
          ]}
        >
          {/* Ambient concentric halo behind portal cards */}
          <View pointerEvents="none" style={styles.ambientStage}>
            <View
              style={[
                styles.concentricRing,
                {
                  width: ringSize,
                  height: ringSize,
                  borderRadius: ringSize / 2,
                },
              ]}
            />
            <View
              style={[
                styles.glowOuter,
                {
                  width: glowOuterSize,
                  height: glowOuterSize,
                  borderRadius: glowOuterSize / 2,
                },
              ]}
            />
            <View
              style={[
                styles.glowInner,
                {
                  width: glowInnerSize,
                  height: glowInnerSize,
                  borderRadius: glowInnerSize / 2,
                },
              ]}
            />
          </View>

          {/* Corner Brackets */}
          <View pointerEvents="none" style={styles.cornerTopLeft} />
          <View pointerEvents="none" style={styles.cornerTopRight} />
          <View pointerEvents="none" style={styles.cornerBottomLeft} />
          <View pointerEvents="none" style={styles.cornerBottomRight} />

          {/* Top Editorial Metadata */}
          <Animated.View
            entering={fadeEnter(30, 380)}
            style={styles.metaRow}
          >
            <Text style={styles.metaCaps}>UNION IS STRENGTH</Text>
            <Text style={styles.metaCaps}>FOR STUDENTS • 1884</Text>
          </Animated.View>

          {/* Hero & Portal Cards */}
          <View
            style={[
              styles.centerContent,
              { gap: isTight ? 12 : isCompact ? 14 : 16 },
            ]}
          >
            {/* Hero Copy Block */}
            <Animated.View
              entering={riseEnter(60, 420, 10)}
              style={styles.heroBlock}
            >
              <Text
                style={[
                  styles.eyebrow,
                  {
                    fontSize: eyebrowSize,
                    lineHeight: Math.round(eyebrowSize * 1.2),
                  },
                ]}
              >
                Access your campus
              </Text>
              <View style={styles.titleRow}>
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  style={[
                    styles.heading,
                    {
                      fontSize: titleSize,
                      lineHeight: Math.round(titleSize * 1.12),
                    },
                  ]}
                >
                  Choose Your Role
                </Text>
                <View
                  style={[
                    styles.headingAccentSquare,
                    { marginBottom: Math.round(titleSize * 0.2) },
                  ]}
                />
              </View>
              <Text
                style={[
                  styles.subheading,
                  {
                    fontSize: subtitleSize,
                    lineHeight: 18,
                  },
                ]}
              >
                Sign in through your dedicated DESPU portal for tailored campus
                permissions and digital ID verification.
              </Text>
            </Animated.View>

            {/* Portal Cards */}
            <View style={[styles.cardsStack, { gap: cardGap }]}>
              {/* Decorative floating dots */}
              <View pointerEvents="none" style={styles.dotStudentCorner} />
              <View pointerEvents="none" style={styles.dotFacultyCorner} />

              {/* Card 1: Student Portal */}
              <Animated.View entering={riseEnter(120, 440, 12)}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Student Portal, sign in with PRN@despu.edu.in"
                  style={({ pressed }) => [
                    styles.card,
                    {
                      paddingVertical: cardPadV,
                      paddingHorizontal: cardPadH,
                      gap: isTight ? 8 : 10,
                    },
                    pressed && styles.studentCardPressed,
                  ]}
                  onPress={() => openPortal("/login")}
                >
                  <View style={styles.cardTopRow}>
                    <View style={[styles.iconTile, styles.studentIconTile]}>
                      <Ionicons
                        name="school-outline"
                        size={23}
                        color={PALETTE.espresso}
                      />
                    </View>
                    <Text
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      style={styles.cardTitle}
                    >
                      Student Portal
                    </Text>
                  </View>

                  <Text style={styles.cardDescription}>
                    Access class broadcasts, cloud-synced DMs, schedules, and
                    your Digital Student ID.
                  </Text>

                  <View style={styles.cardBottomRow}>
                    <View style={[styles.emailPill, styles.studentEmailPill]}>
                      <Feather
                        name="mail"
                        size={12.5}
                        color={PALETTE.amberAccent}
                      />
                      <Text
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        style={styles.emailPillText}
                      >
                        PRN@despu.edu.in
                      </Text>
                    </View>
                    <View
                      style={[styles.actionCircle, styles.studentActionCircle]}
                    >
                      <Feather name="arrow-up-right" size={18} color="#3B160A" />
                    </View>
                  </View>
                </Pressable>
              </Animated.View>

              {/* Card 2: Faculty & Staff Portal */}
              <Animated.View entering={riseEnter(180, 440, 14)}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Faculty and Staff Portal, sign in with fname.lname@despu.edu.in"
                  style={({ pressed }) => [
                    styles.card,
                    {
                      paddingVertical: cardPadV,
                      paddingHorizontal: cardPadH,
                      gap: isTight ? 8 : 10,
                    },
                    pressed && styles.facultyCardPressed,
                  ]}
                  onPress={() => openPortal("/faculty-login")}
                >
                  <View style={styles.cardTopRow}>
                    <View style={[styles.iconTile, styles.facultyIconTile]}>
                      <Feather
                        name="briefcase"
                        size={20}
                        color={PALETTE.amber}
                      />
                    </View>
                    <Text
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      style={styles.cardTitle}
                    >
                      Faculty & Staff Portal
                    </Text>
                  </View>

                  <Text style={styles.cardDescription}>
                    Teaching, Non-Teaching, HODs, Deans, and Leadership. Manage
                    broadcasts, after-hours quiet mode, and campus operations.
                  </Text>

                  <View style={styles.cardBottomRow}>
                    <View style={[styles.emailPill, styles.facultyEmailPill]}>
                      <Feather name="mail" size={12.5} color="#5A3626" />
                      <Text
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        style={styles.emailPillText}
                      >
                        fname.lname@despu.edu.in
                      </Text>
                    </View>
                    <View
                      style={[styles.actionCircle, styles.facultyActionCircle]}
                    >
                      <Feather
                        name="arrow-up-right"
                        size={18}
                        color={PALETTE.cardWhite}
                      />
                    </View>
                  </View>
                </Pressable>
              </Animated.View>
            </View>
          </View>

          {/* Bottom Editorial Metadata */}
          <Animated.View
            entering={fadeEnter(220, 400)}
            style={styles.metaRow}
          >
            <Text style={styles.metaCapsBottom}>BUILT FOR DESPU</Text>
            <Text style={styles.devanagariMark}>ज्ञानानुसन्धाने</Text>
          </Animated.View>
        </View>

        {/* Footer Security Note */}
        <Animated.View
          entering={riseEnter(240, 420, 10)}
          style={styles.footer}
        >
          <View style={styles.dashRule}>
            {Array.from({ length: DASH_COUNT }).map((_, i) => (
              <View key={i} style={styles.dashSegment} />
            ))}
          </View>
          <View style={styles.footerNoteRow}>
            <Ionicons
              name="shield-checkmark-outline"
              size={16}
              color={PALETTE.amberAccent}
            />
            <Text style={styles.footerText}>
              Both portals enforce verified{" "}
              <Text style={styles.footerDomain}>@despu.edu.in</Text>
              {"\n"}Google authentication.
            </Text>
          </View>
        </Animated.View>
      </ScrollView>
    </SafeAreaView>
  );
}

const PALETTE = {
  canvas: "#FBF7F0",
  cardWhite: "#FFFFFF",
  cardRim: "#FCF9F2",
  espresso: "#3F1A0D",
  espressoButton: "#421B0E",
  amber: "#F6A631",
  amberButton: "#F29D26",
  amberAccent: "#E88D2B",
  studentTile: "#FBF0DC",
  pillBg: "#FDF8EE",
  cocoa: "#6C5849",
  cocoaSoft: "#745946",
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: PALETTE.canvas,
  },
  container: {
    flexGrow: 1,
    justifyContent: "space-between",
    maxWidth: 480,
    width: "100%",
    alignSelf: "center",
  },
  navRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  navButton: {
    backgroundColor: PALETTE.cardWhite,
    borderWidth: 1,
    borderColor: "rgba(145, 110, 72, 0.16)",
    alignItems: "center",
    justifyContent: "center",
    boxShadow:
      "0 4px 12px rgba(180, 120, 45, 0.08), 0 1px 4px rgba(63, 26, 13, 0.05)",
  },
  navButtonPressed: {
    opacity: 0.85,
    transform: [{ scale: 0.94 }],
  },
  navPill: {
    width: 38,
    height: 22,
    borderRadius: 999,
    backgroundColor: PALETTE.cardWhite,
    borderWidth: 1,
    borderColor: "rgba(145, 110, 72, 0.16)",
    alignItems: "center",
    justifyContent: "center",
    boxShadow:
      "0 3px 10px rgba(180, 120, 45, 0.07), 0 1px 3px rgba(63, 26, 13, 0.04)",
  },
  navPillDot: {
    width: 6.5,
    height: 6.5,
    borderRadius: 3.25,
    backgroundColor: PALETTE.amber,
  },
  framedRegion: {
    position: "relative",
    paddingHorizontal: 4,
    flexGrow: 1,
    justifyContent: "space-between",
  },
  centerContent: {
    width: "100%",
  },
  ambientStage: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  concentricRing: {
    position: "absolute",
    borderWidth: 1,
    borderColor: "rgba(145, 110, 72, 0.08)",
  },
  glowOuter: {
    position: "absolute",
    backgroundColor: "rgba(246, 173, 55, 0.055)",
  },
  glowInner: {
    position: "absolute",
    backgroundColor: "rgba(246, 173, 55, 0.075)",
  },
  cornerTopLeft: {
    position: "absolute",
    top: 0,
    left: -6,
    width: 12,
    height: 12,
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderColor: "rgba(112, 88, 68, 0.24)",
  },
  cornerTopRight: {
    position: "absolute",
    top: 0,
    right: -6,
    width: 12,
    height: 12,
    borderTopWidth: 1,
    borderRightWidth: 1,
    borderColor: "rgba(112, 88, 68, 0.24)",
  },
  cornerBottomLeft: {
    position: "absolute",
    bottom: 0,
    left: -6,
    width: 12,
    height: 12,
    borderBottomWidth: 1,
    borderLeftWidth: 1,
    borderColor: "rgba(112, 88, 68, 0.24)",
  },
  cornerBottomRight: {
    position: "absolute",
    bottom: 0,
    right: -6,
    width: 12,
    height: 12,
    borderBottomWidth: 1,
    borderRightWidth: 1,
    borderColor: "rgba(112, 88, 68, 0.24)",
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 2,
  },
  metaCaps: {
    fontSize: 9.5,
    fontWeight: "600",
    letterSpacing: 1.3,
    color: "rgba(112, 88, 68, 0.38)",
  },
  metaCapsBottom: {
    fontSize: 9.5,
    fontWeight: "600",
    letterSpacing: 1.3,
    color: "rgba(112, 88, 68, 0.36)",
  },
  devanagariMark: {
    fontSize: 14.5,
    fontWeight: "700",
    color: "rgba(112, 88, 68, 0.24)",
  },
  heroBlock: {
    gap: 2,
    paddingHorizontal: 2,
  },
  eyebrow: {
    fontFamily: SERIF_FONT,
    fontStyle: "italic",
    color: PALETTE.cocoaSoft,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    maxWidth: "100%",
  },
  heading: {
    fontWeight: "800",
    letterSpacing: -0.8,
    color: PALETTE.espresso,
    flexShrink: 1,
  },
  headingAccentSquare: {
    width: 6,
    height: 6,
    borderRadius: 1.5,
    backgroundColor: PALETTE.amber,
    marginLeft: 3,
  },
  subheading: {
    color: PALETTE.cocoa,
    fontWeight: "400",
    marginTop: 2,
    maxWidth: 340,
  },
  cardsStack: {
    position: "relative",
  },
  dotStudentCorner: {
    position: "absolute",
    top: -10,
    right: -4,
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: PALETTE.amber,
    zIndex: 2,
  },
  dotFacultyCorner: {
    position: "absolute",
    bottom: -10,
    left: -4,
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: PALETTE.espressoButton,
    zIndex: 2,
  },
  card: {
    backgroundColor: PALETTE.cardWhite,
    borderRadius: 24,
    borderCurve: "continuous",
    borderWidth: 3,
    borderColor: PALETTE.cardRim,
    boxShadow:
      "0 12px 30px rgba(180, 120, 45, 0.10), 0 3px 10px rgba(63, 26, 13, 0.05)",
  },
  studentCardPressed: {
    borderColor: "rgba(232, 141, 43, 0.36)",
    transform: [{ scale: 0.985 }],
  },
  facultyCardPressed: {
    borderColor: "rgba(66, 27, 14, 0.28)",
    transform: [{ scale: 0.985 }],
  },
  cardTopRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  iconTile: {
    width: 46,
    height: 46,
    borderRadius: 14,
    borderCurve: "continuous",
    alignItems: "center",
    justifyContent: "center",
  },
  studentIconTile: {
    backgroundColor: PALETTE.studentTile,
    borderWidth: 1,
    borderColor: "rgba(232, 141, 43, 0.16)",
  },
  facultyIconTile: {
    backgroundColor: PALETTE.espressoButton,
  },
  cardTitle: {
    flex: 1,
    fontSize: 19.5,
    fontWeight: "800",
    letterSpacing: -0.45,
    color: PALETTE.espresso,
  },
  cardDescription: {
    fontSize: 13,
    lineHeight: 18,
    color: PALETTE.cocoa,
    fontWeight: "400",
  },
  cardBottomRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  emailPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: PALETTE.pillBg,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6.5,
    flexShrink: 1,
  },
  studentEmailPill: {
    borderColor: "rgba(232, 141, 43, 0.35)",
  },
  facultyEmailPill: {
    borderColor: "rgba(116, 89, 70, 0.25)",
  },
  emailPillText: {
    fontSize: 12,
    fontWeight: "600",
    color: PALETTE.espresso,
    flexShrink: 1,
  },
  actionCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  studentActionCircle: {
    backgroundColor: PALETTE.amberButton,
  },
  facultyActionCircle: {
    backgroundColor: PALETTE.espressoButton,
  },
  footer: {
    alignItems: "center",
    gap: 7,
  },
  dashRule: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4.5,
  },
  dashSegment: {
    width: 8,
    height: 2.5,
    borderRadius: 1,
    backgroundColor: PALETTE.amberAccent,
  },
  footerNoteRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 12,
  },
  footerText: {
    fontSize: 11.5,
    lineHeight: 15.5,
    color: PALETTE.cocoa,
    textAlign: "center",
  },
  footerDomain: {
    fontWeight: "700",
    color: PALETTE.espresso,
  },
});
