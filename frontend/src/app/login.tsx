import React, { useState } from "react";
import {
  ActivityIndicator,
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
  FadeInDown,
  FadeOutUp,
  Keyframe,
  ReduceMotion,
} from "react-native-reanimated";
import { useAuth } from "../context/AuthContext";
import { ApiError } from "../services/api";
import {
  GOOGLE_STATUS_CODES,
  isGoogleSignInError,
  signInWithGoogleNative,
} from "../services/googleSignin";

const SERIF_FONT = Platform.select({
  ios: "Georgia",
  android: "serif",
  default: "Georgia, serif",
});

const DASH_COUNT = 9;
const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);

const riseEnter = (delay: number, duration = 320, offsetY = 8) =>
  FadeInDown.delay(delay)
    .duration(duration)
    .easing(EASE_OUT)
    .withInitialValues({
      opacity: 0,
      transform: [{ translateY: offsetY }],
    })
    .reduceMotion(ReduceMotion.System);

const emblemEnter = new Keyframe({
  0: {
    opacity: 0,
    transform: [{ scale: 0.95 }],
  },
  100: {
    opacity: 1,
    transform: [{ scale: 1 }],
    easing: EASE_OUT,
  },
})
  .duration(300)
  .reduceMotion(ReduceMotion.System);

const errorEnter = FadeInDown.duration(220)
  .easing(EASE_OUT)
  .withInitialValues({
    opacity: 0,
    transform: [{ translateY: -6 }],
  })
  .reduceMotion(ReduceMotion.System);

const errorExit = FadeOutUp.duration(180)
  .easing(EASE_OUT)
  .reduceMotion(ReduceMotion.System);

const triggerLightHaptic = () => {
  if (Platform.OS !== "web") {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  }
};

const triggerErrorHaptic = () => {
  if (Platform.OS !== "web") {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(
      () => {}
    );
  }
};

export default function LoginScreen() {
  const router = useRouter();
  const { signInWithGoogle } = useAuth();
  const { width, height } = useWindowDimensions();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const isCompact = height < 720;
  const isTight = height < 660;

  const horizontalPadding = Math.round(
    Math.min(24, Math.max(18, width * 0.056))
  );
  const navButtonSize = isTight ? 38 : 42;
  const emblemSize = isTight ? 70 : isCompact ? 74 : 80;
  const emblemRadius = isTight ? 21 : isCompact ? 22 : 24;
  const titleSize = isTight ? 28 : isCompact ? 30 : 32;
  const ctaHeight = isTight ? 54 : isCompact ? 58 : 60;
  const ctaBadgeSize = ctaHeight - 18;
  const ringSize = Math.round(
    Math.min(300, width - horizontalPadding * 2 - 12)
  );
  const glowOuterSize = Math.round(ringSize * 0.72);
  const glowInnerSize = Math.round(ringSize * 0.48);

  const reportError = (message: string) => {
    triggerErrorHaptic();
    setErrorMessage(message);
  };

  const handleBack = () => {
    triggerLightHaptic();
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace("/role-select");
    }
  };

  const handleGoogleSignIn = async () => {
    triggerLightHaptic();
    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      if (Platform.OS !== "web") {
        const idToken = await signInWithGoogleNative({
          forceAccountPicker: true,
        });

        if (!idToken) {
          throw new Error("Could not retrieve Google ID Token.");
        }

        await signInWithGoogle("student", idToken);
      } else {
        reportError(
          "Native Google Sign-In is configured for mobile devices. Use Expo Dev Client on iOS/Android to authenticate with Google."
        );
      }
    } catch (err: unknown) {
      if (isGoogleSignInError(err)) {
        if (err.code === GOOGLE_STATUS_CODES.SIGN_IN_CANCELLED) {
          return;
        }
        if (err.code === GOOGLE_STATUS_CODES.IN_PROGRESS) {
          reportError("Sign-in is already in progress.");
          return;
        }
        if (err.code === GOOGLE_STATUS_CODES.PLAY_SERVICES_NOT_AVAILABLE) {
          reportError(
            "Google Play Services is not available or outdated on this device."
          );
          return;
        }
      }

      if (err instanceof ApiError) {
        if (err.status === 403) {
          const msg =
            err.message ||
            "Access Restricted: Only verified @despu.edu.in accounts are permitted to sign in.";
          reportError(msg);
          if (msg.toLowerCase().includes("faculty")) {
            if (Platform.OS === "web") {
              if (
                window.confirm(
                  `Wrong Portal\n\n${msg}\n\nSwitch to Faculty Login?`
                )
              ) {
                router.replace("/faculty-login");
              }
            } else {
              Alert.alert("Wrong Portal", msg, [
                { text: "Cancel", style: "cancel" },
                {
                  text: "Switch to Faculty Login",
                  onPress: () => router.replace("/faculty-login"),
                },
              ]);
            }
          }
          return;
        }
        reportError(err.message);
        return;
      }

      const msg =
        err instanceof Error ? err.message : "Failed to sign in with Google.";
      reportError(msg);
    } finally {
      setIsSubmitting(false);
    }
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
            gap: isTight ? 10 : 12,
          },
        ]}
      >
        {/* Top Navigation Row */}
        <View style={styles.navRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Go back"
            hitSlop={8}
            pressRetentionOffset={{ top: 10, bottom: 10, left: 10, right: 10 }}
            style={({ pressed }) => [
              styles.navButton,
              {
                width: navButtonSize,
                height: navButtonSize,
                borderRadius: navButtonSize / 2,
              },
              pressed && styles.navButtonPressed,
            ]}
            onPress={handleBack}
          >
            <Feather name="chevron-left" size={20} color={PALETTE.espresso} />
          </Pressable>

          <View style={styles.navPill}>
            <View style={styles.navPillDot} />
            <Text style={styles.navPillText}>Student Portal</Text>
          </View>

          <View style={{ width: navButtonSize }} />
        </View>

        {/* Framed Editorial Body */}
        <View
          style={[
            styles.framedRegion,
            {
              paddingVertical: isTight ? 10 : 12,
              gap: isTight ? 10 : isCompact ? 12 : 14,
            },
          ]}
        >
          <View pointerEvents="none" style={styles.cornerTopLeft} />
          <View pointerEvents="none" style={styles.cornerTopRight} />
          <View pointerEvents="none" style={styles.cornerBottomLeft} />
          <View pointerEvents="none" style={styles.cornerBottomRight} />

          {/* Top Editorial Metadata */}
          <View style={styles.metaRow}>
            <Text style={styles.metaCaps}>UNION IS STRENGTH</Text>
            <Text style={styles.metaCaps}>FOR STUDENTS • 1884</Text>
          </View>

          {/* Hero + Banner + Highlights */}
          <View
            style={[
              styles.bodyStack,
              { gap: isTight ? 12 : isCompact ? 14 : 18 },
            ]}
          >
            {/* Hero Stack */}
            <View style={styles.heroSection}>
              <Animated.View
                entering={emblemEnter}
                style={[
                  styles.emblemAnchor,
                  {
                    width: emblemSize,
                    height: emblemSize,
                    marginBottom: isTight ? 10 : 14,
                  },
                ]}
              >
                {/* Ambient concentric ring & soft golden glow */}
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

                <View pointerEvents="none" style={styles.emblemAccentDot} />

                <View
                  style={[
                    styles.emblemCard,
                    {
                      width: emblemSize,
                      height: emblemSize,
                      borderRadius: emblemRadius,
                    },
                  ]}
                >
                  <Ionicons
                    name="school-outline"
                    size={isTight ? 28 : 32}
                    color={PALETTE.espresso}
                  />
                </View>
              </Animated.View>

              <Animated.View
                entering={riseEnter(60, 320, 8)}
                style={styles.heroCopy}
              >
                <View style={styles.titleRow}>
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    style={[
                      styles.title,
                      {
                        fontSize: titleSize,
                        lineHeight: Math.round(titleSize * 1.12),
                      },
                    ]}
                  >
                    Student Sign-In
                  </Text>
                  <View
                    style={[
                      styles.titleAccentSquare,
                      { marginBottom: Math.round(titleSize * 0.2) },
                    ]}
                  />
                </View>

                <View style={styles.taglineRow}>
                  <Text style={styles.taglineMuted}>DES Pune University</Text>
                  <View style={styles.taglineDot} />
                  <Text selectable style={styles.taglineStrong}>
                    PRN@despu.edu.in
                  </Text>
                </View>

                <View style={styles.domainPill}>
                  <Ionicons
                    name="shield-checkmark-outline"
                    size={14}
                    color={PALETTE.amberDeep}
                  />
                  <Text style={styles.domainPillText}>PRN-VERIFIED LOGIN</Text>
                </View>
              </Animated.View>
            </View>

            {/* Dismissible Error Banner */}
            {errorMessage && (
              <Animated.View
                entering={errorEnter}
                exiting={errorExit}
                accessibilityLiveRegion="polite"
                style={styles.errorBanner}
              >
                <Ionicons
                  name="alert-circle-outline"
                  size={20}
                  color={PALETTE.errorIcon}
                />
                <Text selectable style={styles.errorText}>
                  {errorMessage}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Dismiss error"
                  hitSlop={10}
                  onPress={() => setErrorMessage(null)}
                  style={({ pressed }) => [
                    styles.closeErrorButton,
                    pressed && styles.closeErrorPressed,
                  ]}
                >
                  <Ionicons name="close" size={18} color={PALETTE.errorText} />
                </Pressable>
              </Animated.View>
            )}

            {/* Feature Highlights Card */}
            <Animated.View
              entering={riseEnter(110, 340, 10)}
              style={[
                styles.highlightsCard,
                {
                  paddingVertical: isTight ? 12 : 15,
                  paddingHorizontal: isTight ? 14 : 16,
                  gap: isTight ? 10 : 12,
                },
              ]}
            >
              <View style={styles.highlightRow}>
                <View style={styles.highlightIconTile}>
                  <Feather name="bell" size={19} color={PALETTE.espresso} />
                </View>
                <View style={styles.highlightTextCol}>
                  <Text style={styles.highlightTitle}>Official Circulars</Text>
                  <Text style={styles.highlightSubtitle}>
                    Instant exam, department, and campus notifications
                  </Text>
                </View>
              </View>

              <View style={styles.divider} />

              <View style={styles.highlightRow}>
                <View style={styles.highlightIconTile}>
                  <Feather
                    name="smartphone"
                    size={19}
                    color={PALETTE.espresso}
                  />
                </View>
                <View style={styles.highlightTextCol}>
                  <Text style={styles.highlightTitle}>Digital Campus Pass</Text>
                  <Text style={styles.highlightSubtitle}>
                    Verified student profile with automatic PRN sync
                  </Text>
                </View>
              </View>

              <View style={styles.divider} />

              <View style={styles.highlightRow}>
                <View style={styles.highlightIconTile}>
                  <Ionicons
                    name="chatbubbles-outline"
                    size={19}
                    color={PALETTE.espresso}
                  />
                </View>
                <View style={styles.highlightTextCol}>
                  <Text style={styles.highlightTitle}>Direct Messaging</Text>
                  <Text style={styles.highlightSubtitle}>
                    Cloud-synced communication with peers and faculty
                  </Text>
                </View>
              </View>
            </Animated.View>
          </View>

          {/* Bottom Editorial Metadata */}
          <View style={styles.metaRow}>
            <Text style={styles.metaCapsBottom}>PRN VERIFIED</Text>
            <Text style={styles.devanagariMark}>ज्ञानानुसन्धाने</Text>
          </View>
        </View>

        {/* Action Section & Footer */}
        <Animated.View
          entering={riseEnter(150, 320, 8)}
          style={[styles.actionSection, { gap: isTight ? 10 : 12 }]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Continue with Google"
            accessibilityState={{ busy: isSubmitting, disabled: isSubmitting }}
            disabled={isSubmitting}
            pressRetentionOffset={{ top: 10, bottom: 10, left: 10, right: 10 }}
            style={({ pressed }) => [
              styles.googleButton,
              { height: ctaHeight },
              isSubmitting && styles.googleButtonDisabled,
              pressed && !isSubmitting && styles.googleButtonPressed,
            ]}
            onPress={handleGoogleSignIn}
          >
            {isSubmitting ? (
              <View style={styles.loadingRow}>
                <ActivityIndicator size="small" color={PALETTE.cardWhite} />
                <Text style={styles.googleButtonText}>Signing in…</Text>
              </View>
            ) : (
              <>
                <View
                  style={[
                    styles.googleBadge,
                    {
                      width: ctaBadgeSize,
                      height: ctaBadgeSize,
                      borderRadius: ctaBadgeSize / 2,
                    },
                  ]}
                >
                  <Ionicons
                    name="logo-google"
                    size={19}
                    color={PALETTE.googleBlue}
                  />
                </View>

                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  style={[styles.googleButtonText, styles.googleButtonLabel]}
                >
                  Continue with Google
                </Text>

                <View
                  style={[
                    styles.ctaArrowCircle,
                    {
                      width: ctaBadgeSize,
                      height: ctaBadgeSize,
                      borderRadius: ctaBadgeSize / 2,
                    },
                  ]}
                >
                  <Feather name="arrow-up-right" size={19} color="#3B160A" />
                </View>
              </>
            )}
          </Pressable>

          <View style={styles.dashRule}>
            {Array.from({ length: DASH_COUNT }).map((_, i) => (
              <View key={i} style={styles.dashSegment} />
            ))}
          </View>

          <Text style={styles.disclaimerText}>
            Sign in using your institutional{" "}
            <Text style={styles.disclaimerDomain}>@despu.edu.in</Text>{" "}
            credentials.{"\n"}Personal Gmail and faculty accounts are routed
            separately.
          </Text>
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
  espressoPressed: "#33140A",
  amber: "#F6A631",
  amberButton: "#F29D26",
  amberAccent: "#E88D2B",
  amberDeep: "#D9821E",
  iconTile: "#FBF0DC",
  pillBg: "#FDF3DF",
  cocoa: "#6C5849",
  googleBlue: "#4285F4",
  errorBg: "#FDF0EE",
  errorBorder: "rgba(185, 56, 40, 0.25)",
  errorIcon: "#B93828",
  errorText: "#7A2318",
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
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: PALETTE.cardWhite,
    borderWidth: 1,
    borderColor: "rgba(145, 110, 72, 0.16)",
    boxShadow:
      "0 3px 10px rgba(180, 120, 45, 0.07), 0 1px 3px rgba(63, 26, 13, 0.04)",
  },
  navPillDot: {
    width: 6.5,
    height: 6.5,
    borderRadius: 3.25,
    backgroundColor: PALETTE.amber,
  },
  navPillText: {
    fontFamily: SERIF_FONT,
    fontStyle: "italic",
    fontSize: 14.5,
    color: PALETTE.espresso,
  },
  framedRegion: {
    position: "relative",
    flexGrow: 1,
    justifyContent: "space-between",
    paddingHorizontal: 10,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: "rgba(145, 110, 72, 0.08)",
  },
  cornerTopLeft: {
    position: "absolute",
    top: -1,
    left: -1,
    width: 12,
    height: 12,
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderColor: "rgba(112, 88, 68, 0.24)",
  },
  cornerTopRight: {
    position: "absolute",
    top: -1,
    right: -1,
    width: 12,
    height: 12,
    borderTopWidth: 1,
    borderRightWidth: 1,
    borderColor: "rgba(112, 88, 68, 0.24)",
  },
  cornerBottomLeft: {
    position: "absolute",
    bottom: -1,
    left: -1,
    width: 12,
    height: 12,
    borderBottomWidth: 1,
    borderLeftWidth: 1,
    borderColor: "rgba(112, 88, 68, 0.24)",
  },
  cornerBottomRight: {
    position: "absolute",
    bottom: -1,
    right: -1,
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
    color: "rgba(112, 88, 68, 0.36)",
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
  bodyStack: {
    width: "100%",
  },
  heroSection: {
    alignItems: "center",
  },
  emblemAnchor: {
    position: "relative",
    alignItems: "center",
    justifyContent: "center",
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
    backgroundColor: "rgba(246, 173, 55, 0.06)",
  },
  glowInner: {
    position: "absolute",
    backgroundColor: "rgba(246, 173, 55, 0.085)",
  },
  emblemAccentDot: {
    position: "absolute",
    top: -4,
    right: -6,
    width: 6.5,
    height: 6.5,
    borderRadius: 3.25,
    backgroundColor: PALETTE.amber,
  },
  emblemCard: {
    borderCurve: "continuous",
    backgroundColor: PALETTE.cardWhite,
    borderWidth: 4,
    borderColor: PALETTE.cardRim,
    alignItems: "center",
    justifyContent: "center",
    boxShadow:
      "0 16px 36px rgba(206, 138, 45, 0.16), 0 4px 12px rgba(63, 26, 13, 0.07)",
  },
  heroCopy: {
    alignItems: "center",
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "center",
    maxWidth: "100%",
  },
  title: {
    fontWeight: "800",
    letterSpacing: -0.8,
    color: PALETTE.espresso,
    flexShrink: 1,
  },
  titleAccentSquare: {
    width: 6,
    height: 6,
    borderRadius: 1.5,
    backgroundColor: PALETTE.amber,
    marginLeft: 3,
  },
  taglineRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    flexWrap: "wrap",
    gap: 7,
    marginTop: 5,
  },
  taglineMuted: {
    fontSize: 13,
    fontWeight: "500",
    color: PALETTE.cocoa,
  },
  taglineDot: {
    width: 4.5,
    height: 4.5,
    borderRadius: 2.25,
    backgroundColor: PALETTE.amber,
  },
  taglineStrong: {
    fontSize: 13,
    fontWeight: "600",
    color: PALETTE.espresso,
  },
  domainPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 12,
    paddingHorizontal: 14,
    paddingVertical: 6.5,
    borderRadius: 999,
    backgroundColor: PALETTE.pillBg,
    borderWidth: 1,
    borderColor: "rgba(232, 141, 43, 0.38)",
  },
  domainPillText: {
    fontSize: 10.5,
    fontWeight: "700",
    letterSpacing: 1.1,
    color: PALETTE.espresso,
  },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: PALETTE.errorBg,
    borderWidth: 1,
    borderColor: PALETTE.errorBorder,
    borderRadius: 16,
    borderCurve: "continuous",
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  errorText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: "500",
    color: PALETTE.errorText,
  },
  closeErrorButton: {
    padding: 4,
    borderRadius: 999,
  },
  closeErrorPressed: {
    opacity: 0.65,
  },
  highlightsCard: {
    backgroundColor: PALETTE.cardWhite,
    borderRadius: 26,
    borderCurve: "continuous",
    borderWidth: 3,
    borderColor: PALETTE.cardRim,
    boxShadow:
      "0 12px 30px rgba(180, 120, 45, 0.10), 0 3px 10px rgba(63, 26, 13, 0.05)",
  },
  highlightRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
  },
  highlightIconTile: {
    width: 44,
    height: 44,
    borderRadius: 14,
    borderCurve: "continuous",
    backgroundColor: PALETTE.iconTile,
    borderWidth: 1,
    borderColor: "rgba(232, 141, 43, 0.16)",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  highlightTextCol: {
    flex: 1,
    gap: 2,
  },
  highlightTitle: {
    fontSize: 15,
    fontWeight: "700",
    letterSpacing: -0.2,
    color: PALETTE.espresso,
  },
  highlightSubtitle: {
    fontSize: 12.5,
    lineHeight: 17,
    color: PALETTE.cocoa,
  },
  divider: {
    height: 1,
    backgroundColor: "rgba(145, 110, 72, 0.12)",
  },
  actionSection: {
    alignItems: "center",
    width: "100%",
  },
  googleButton: {
    width: "100%",
    borderRadius: 999,
    backgroundColor: PALETTE.espressoButton,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 9,
    boxShadow:
      "0 12px 26px rgba(66, 27, 14, 0.22), 0 3px 8px rgba(66, 27, 14, 0.10)",
  },
  googleButtonPressed: {
    backgroundColor: PALETTE.espressoPressed,
    transform: [{ scale: 0.97 }],
  },
  googleButtonDisabled: {
    opacity: 0.85,
    justifyContent: "center",
  },
  loadingRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  googleBadge: {
    backgroundColor: PALETTE.cardWhite,
    alignItems: "center",
    justifyContent: "center",
  },
  googleButtonText: {
    fontSize: 16.5,
    fontWeight: "700",
    letterSpacing: -0.2,
    color: PALETTE.cardWhite,
  },
  googleButtonLabel: {
    flexShrink: 1,
    marginHorizontal: 8,
    textAlign: "center",
  },
  ctaArrowCircle: {
    backgroundColor: PALETTE.amberButton,
    alignItems: "center",
    justifyContent: "center",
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
  disclaimerText: {
    fontSize: 11.5,
    lineHeight: 16.5,
    color: PALETTE.cocoa,
    textAlign: "center",
    paddingHorizontal: 8,
  },
  disclaimerDomain: {
    fontWeight: "700",
    color: PALETTE.espresso,
  },
});
