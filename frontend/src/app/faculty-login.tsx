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

const IS_DEMO_ENABLED =
  process.env.EXPO_PUBLIC_ENABLE_DEMO_FACULTY_LOGIN === "true";

const CAPABILITY_PILLS = [
  "BROADCAST CHANNELS",
  "AFTER-HOURS QUIET MODE",
  "VERIFIED STAFF IDENTITY",
];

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

export default function FacultyLoginScreen() {
  const router = useRouter();
  const { signInWithGoogle, signInAsDemoFaculty } = useAuth();
  const { width, height } = useWindowDimensions();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isDemoSubmitting, setIsDemoSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const isCompact = height < 720;
  const isTight = height < 660;

  const horizontalPadding = Math.round(
    Math.min(24, Math.max(18, width * 0.054))
  );
  const navButtonSize = isTight ? 36 : 40;
  const emblemSize = isTight ? 64 : isCompact ? 68 : 72;
  const emblemRadius = isTight ? 20 : 22;
  const titleSize = isTight ? 26 : isCompact ? 27 : 29;
  const ctaHeight = isTight ? 50 : 54;
  const ctaBadgeSize = ctaHeight - 16;
  const demoHeight = isTight ? 44 : 46;
  const ringSize = Math.round(
    Math.min(264, width - horizontalPadding * 2 - 20)
  );
  const glowOuterSize = Math.round(ringSize * 0.74);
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

        await signInWithGoogle("faculty", idToken);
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
            "Access Restricted: Only verified @despu.edu.in faculty accounts are permitted.";
          reportError(msg);
          if (msg.toLowerCase().includes("student")) {
            if (Platform.OS === "web") {
              if (
                window.confirm(
                  `Wrong Portal\n\n${msg}\n\nSwitch to Student Login?`
                )
              ) {
                router.replace("/login");
              }
            } else {
              Alert.alert("Wrong Portal", msg, [
                { text: "Cancel", style: "cancel" },
                {
                  text: "Switch to Student Login",
                  onPress: () => router.replace("/login"),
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

  const handleDemoLogin = async (resetOnboarding: boolean) => {
    triggerLightHaptic();
    setIsDemoSubmitting(true);
    setErrorMessage(null);
    try {
      await signInAsDemoFaculty(resetOnboarding);
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        reportError(err.message);
      } else {
        reportError(
          err instanceof Error
            ? err.message
            : "Demo faculty login failed. Ensure demo mode is enabled on the server."
        );
      }
    } finally {
      setIsDemoSubmitting(false);
    }
  };

  const busy = isSubmitting || isDemoSubmitting;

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
            paddingTop: isTight ? 4 : 6,
            paddingBottom: isTight ? 8 : 10,
            gap: isTight ? 6 : 8,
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
            <Text style={styles.navPillText}>Faculty & Staff Portal</Text>
          </View>

          <View style={{ width: navButtonSize }} />
        </View>

        {/* Framed Editorial Body */}
        <View
          style={[
            styles.framedRegion,
            {
              paddingVertical: isTight ? 7 : 9,
              gap: isTight ? 7 : 9,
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
            <Text style={styles.metaCaps}>FACULTY & STAFF • 1884</Text>
          </View>

          {/* Hero + Banner + Highlights */}
          <View
            style={[
              styles.bodyStack,
              { gap: isTight ? 9 : isCompact ? 11 : 13 },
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
                    marginBottom: isTight ? 7 : 9,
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
                  <View style={styles.emblemInnerTile}>
                    <Feather
                      name="briefcase"
                      size={isTight ? 22 : 26}
                      color={PALETTE.amber}
                    />
                  </View>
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
                    Faculty & Staff Sign-In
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
                    fname.lname@despu.edu.in
                  </Text>
                </View>

                <View style={styles.capabilityStack}>
                  {CAPABILITY_PILLS.map((pill) => (
                    <View key={pill} style={styles.capabilityPill}>
                      <View style={styles.capabilityDot} />
                      <Text style={styles.capabilityPillText}>{pill}</Text>
                    </View>
                  ))}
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
                  paddingVertical: isTight ? 10 : 12,
                  paddingHorizontal: isTight ? 12 : 14,
                  gap: isTight ? 8 : 9,
                },
              ]}
            >
              <View style={styles.highlightRow}>
                <View style={styles.highlightIconTile}>
                  <Ionicons
                    name="megaphone-outline"
                    size={19}
                    color={PALETTE.amber}
                  />
                </View>
                <View style={styles.highlightTextCol}>
                  <Text style={styles.highlightTitle}>Broadcast Channels</Text>
                  <Text style={styles.highlightSubtitle}>
                    Publish official circulars and branch-wide announcements
                  </Text>
                </View>
              </View>

              <View style={styles.divider} />

              <View style={styles.highlightRow}>
                <View style={styles.highlightIconTile}>
                  <Ionicons
                    name="id-card-outline"
                    size={19}
                    color={PALETTE.amber}
                  />
                </View>
                <View style={styles.highlightTextCol}>
                  <Text style={styles.highlightTitle}>
                    Verified Staff Identity
                  </Text>
                  <Text style={styles.highlightSubtitle}>
                    Digital Faculty ID with designation, department, and office
                  </Text>
                </View>
              </View>

              <View style={styles.divider} />

              <View style={styles.highlightRow}>
                <View style={styles.highlightIconTile}>
                  <Ionicons
                    name="moon-outline"
                    size={18}
                    color={PALETTE.amber}
                  />
                </View>
                <View style={styles.highlightTextCol}>
                  <Text style={styles.highlightTitle}>
                    After-Hours Quiet Mode
                  </Text>
                  <Text style={styles.highlightSubtitle}>
                    Silence student notifications outside Mon–Fri, 9 AM – 5 PM
                  </Text>
                </View>
              </View>
            </Animated.View>
          </View>

          {/* Bottom Editorial Metadata */}
          <View style={styles.metaRow}>
            <Text style={styles.metaCaps}>STAFF VERIFIED</Text>
            <Text style={styles.devanagariMark}>ज्ञानानुसन्धाने</Text>
          </View>
        </View>

        {/* Action Section & Footer */}
        <Animated.View
          entering={riseEnter(150, 320, 8)}
          style={[styles.actionSection, { gap: isTight ? 6 : 8 }]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Continue with Google"
            accessibilityState={{ busy: isSubmitting, disabled: busy }}
            disabled={busy}
            pressRetentionOffset={{ top: 10, bottom: 10, left: 10, right: 10 }}
            style={({ pressed }) => [
              styles.googleButton,
              { height: ctaHeight },
              busy && styles.buttonDisabled,
              isSubmitting && styles.buttonLoading,
              pressed && !busy && styles.googleButtonPressed,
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

          {IS_DEMO_ENABLED && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Test Faculty Login (Demo)"
              accessibilityState={{ busy: isDemoSubmitting, disabled: busy }}
              disabled={busy}
              pressRetentionOffset={{
                top: 8,
                bottom: 8,
                left: 10,
                right: 10,
              }}
              style={({ pressed }) => [
                styles.demoButton,
                { height: demoHeight },
                busy && styles.buttonDisabled,
                isDemoSubmitting && styles.buttonLoading,
                pressed && !busy && styles.demoButtonPressed,
              ]}
              onPress={() => void handleDemoLogin(false)}
            >
              {isDemoSubmitting ? (
                <View style={styles.loadingRow}>
                  <ActivityIndicator size="small" color={PALETTE.espresso} />
                  <Text style={styles.demoButtonText}>Signing in…</Text>
                </View>
              ) : (
                <>
                  <View style={styles.demoIconCircle}>
                    <Ionicons
                      name="flask-outline"
                      size={16}
                      color={PALETTE.espresso}
                    />
                  </View>

                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    style={[styles.demoButtonText, styles.demoButtonLabel]}
                  >
                    Test Faculty Login (Demo)
                  </Text>

                  <View style={styles.demoTag}>
                    <Text style={styles.demoTagText}>DEMO</Text>
                  </View>
                </>
              )}
            </Pressable>
          )}

          <View style={styles.dashRule}>
            {Array.from({ length: DASH_COUNT }).map((_, i) => (
              <View key={i} style={styles.dashSegment} />
            ))}
          </View>

          {IS_DEMO_ENABLED ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Reset Demo Profile and Onboarding"
              accessibilityState={{ disabled: busy }}
              disabled={busy}
              hitSlop={6}
              style={({ pressed }) => [
                styles.resetDemoLink,
                busy && styles.resetDemoLinkDisabled,
                pressed && !busy && styles.resetDemoLinkPressed,
              ]}
              onPress={() => void handleDemoLogin(true)}
            >
              <Text style={styles.resetDemoLinkText}>
                Reset Demo Profile & Onboarding
              </Text>
            </Pressable>
          ) : (
            <Text style={styles.disclaimerText}>
              Sign in using your institutional{" "}
              <Text style={styles.disclaimerDomain}>
                fname.lname@despu.edu.in
              </Text>{" "}
              credentials.{"\n"}Student PRN accounts must use the Student
              Portal.
            </Text>
          )}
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
  pillBg: "#FDF5E4",
  demoIconBg: "#FDF3DF",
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
    paddingVertical: 6.5,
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
    fontSize: 14,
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
    fontSize: 9,
    fontWeight: "600",
    letterSpacing: 1.25,
    color: "rgba(112, 88, 68, 0.36)",
  },
  devanagariMark: {
    fontSize: 14,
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
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: PALETTE.amber,
  },
  emblemCard: {
    borderCurve: "continuous",
    backgroundColor: PALETTE.cardWhite,
    borderWidth: 4,
    borderColor: PALETTE.cardRim,
    padding: 3,
    boxShadow:
      "0 16px 36px rgba(206, 138, 45, 0.16), 0 4px 12px rgba(63, 26, 13, 0.07)",
  },
  emblemInnerTile: {
    flex: 1,
    borderRadius: 15,
    borderCurve: "continuous",
    backgroundColor: PALETTE.espressoButton,
    alignItems: "center",
    justifyContent: "center",
  },
  heroCopy: {
    alignItems: "center",
    width: "100%",
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "center",
    maxWidth: "100%",
  },
  title: {
    fontWeight: "800",
    letterSpacing: -0.7,
    color: PALETTE.espresso,
    flexShrink: 1,
  },
  titleAccentSquare: {
    width: 5.5,
    height: 5.5,
    borderRadius: 1.5,
    backgroundColor: PALETTE.amber,
    marginLeft: 3,
  },
  taglineRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    flexWrap: "wrap",
    gap: 6,
    marginTop: 4,
  },
  taglineMuted: {
    fontSize: 12.5,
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
    fontSize: 12.5,
    fontWeight: "600",
    color: PALETTE.espresso,
  },
  capabilityStack: {
    alignItems: "center",
    gap: 5,
    marginTop: 9,
  },
  capabilityPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: PALETTE.pillBg,
    borderWidth: 1,
    borderColor: "rgba(232, 141, 43, 0.34)",
  },
  capabilityDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: PALETTE.amberButton,
  },
  capabilityPillText: {
    fontSize: 9.5,
    fontWeight: "700",
    letterSpacing: 0.9,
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
    paddingVertical: 11,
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
    borderRadius: 24,
    borderCurve: "continuous",
    borderWidth: 3,
    borderColor: PALETTE.cardRim,
    boxShadow:
      "0 12px 30px rgba(180, 120, 45, 0.10), 0 3px 10px rgba(63, 26, 13, 0.05)",
  },
  highlightRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 13,
  },
  highlightIconTile: {
    width: 42,
    height: 42,
    borderRadius: 13,
    borderCurve: "continuous",
    backgroundColor: PALETTE.espressoButton,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  highlightTextCol: {
    flex: 1,
    gap: 1.5,
  },
  highlightTitle: {
    fontSize: 14.5,
    fontWeight: "700",
    letterSpacing: -0.2,
    color: PALETTE.espresso,
  },
  highlightSubtitle: {
    fontSize: 12,
    lineHeight: 16,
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
    paddingHorizontal: 8,
    boxShadow:
      "0 12px 26px rgba(66, 27, 14, 0.22), 0 3px 8px rgba(66, 27, 14, 0.10)",
  },
  googleButtonPressed: {
    backgroundColor: PALETTE.espressoPressed,
    transform: [{ scale: 0.97 }],
  },
  buttonDisabled: {
    opacity: 0.85,
  },
  buttonLoading: {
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
    fontSize: 16,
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
  demoButton: {
    width: "100%",
    borderRadius: 999,
    backgroundColor: PALETTE.cardWhite,
    borderWidth: 1,
    borderColor: "rgba(145, 110, 72, 0.22)",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingLeft: 7,
    paddingRight: 10,
    boxShadow:
      "0 4px 12px rgba(180, 120, 45, 0.08), 0 1px 4px rgba(63, 26, 13, 0.04)",
  },
  demoButtonPressed: {
    backgroundColor: "#FCF8F0",
    transform: [{ scale: 0.98 }],
  },
  demoIconCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: PALETTE.demoIconBg,
    borderWidth: 1,
    borderColor: "rgba(232, 141, 43, 0.28)",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  demoButtonText: {
    fontSize: 13.5,
    fontWeight: "700",
    letterSpacing: -0.1,
    color: PALETTE.espresso,
  },
  demoButtonLabel: {
    flexShrink: 1,
    marginHorizontal: 8,
    textAlign: "center",
  },
  demoTag: {
    backgroundColor: PALETTE.pillBg,
    borderWidth: 1,
    borderColor: "rgba(232, 141, 43, 0.34)",
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
    flexShrink: 0,
  },
  demoTagText: {
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 0.7,
    color: PALETTE.espresso,
  },
  dashRule: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4.5,
    paddingTop: 2,
  },
  dashSegment: {
    width: 8,
    height: 2.5,
    borderRadius: 1,
    backgroundColor: PALETTE.amberAccent,
  },
  resetDemoLink: {
    paddingVertical: 2,
  },
  resetDemoLinkPressed: {
    opacity: 0.65,
  },
  resetDemoLinkDisabled: {
    opacity: 0.5,
  },
  resetDemoLinkText: {
    fontSize: 12,
    fontWeight: "600",
    color: PALETTE.cocoa,
    textDecorationLine: "underline",
  },
  disclaimerText: {
    fontSize: 11.5,
    lineHeight: 16,
    color: PALETTE.cocoa,
    textAlign: "center",
    paddingHorizontal: 8,
  },
  disclaimerDomain: {
    fontWeight: "700",
    color: PALETTE.espresso,
  },
});
