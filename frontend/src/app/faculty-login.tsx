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
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import {
  GoogleSignin,
  isErrorWithCode,
  statusCodes,
} from "@react-native-google-signin/google-signin";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "../context/AuthContext";
import { ApiError } from "../services/api";
import { FadeInView, ScalePressable } from "../components/Motion";
import { CardElevation, Colors, Radii, Typography } from "../constants/theme";

const IS_DEMO_ENABLED =
  process.env.EXPO_PUBLIC_ENABLE_DEMO_FACULTY_LOGIN === "true";

const CAPABILITY_PILLS = [
  "Broadcast Channels",
  "Student DM Privacy Toggle",
  "Verified Staff Identity",
];

export default function FacultyLoginScreen() {
  const router = useRouter();
  const { signInWithGoogle, signInAsDemoFaculty } = useAuth();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isDemoSubmitting, setIsDemoSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleGoogleSignIn = async () => {
    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      if (Platform.OS !== "web") {
        await GoogleSignin.hasPlayServices({
          showPlayServicesUpdateDialog: true,
        });

        try {
          await GoogleSignin.signOut();
        } catch {
          // Ignore
        }

        const response = await GoogleSignin.signIn();
        const idToken =
          response.data?.idToken ||
          (response as unknown as { idToken?: string }).idToken;

        if (!idToken) {
          throw new Error("Could not retrieve Google ID Token.");
        }

        await signInWithGoogle("faculty", idToken);
      } else {
        setErrorMessage(
          "Native Google Sign-In is configured for mobile devices. Use Expo Dev Client on iOS/Android to authenticate with Google."
        );
      }
    } catch (err: unknown) {
      if (isErrorWithCode(err)) {
        if (err.code === statusCodes.SIGN_IN_CANCELLED) {
          return;
        }
        if (err.code === statusCodes.IN_PROGRESS) {
          setErrorMessage("Sign-in is already in progress.");
          return;
        }
        if (err.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) {
          setErrorMessage(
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
          setErrorMessage(msg);
          if (msg.toLowerCase().includes("student")) {
            Alert.alert("Wrong Portal", msg, [
              { text: "Cancel", style: "cancel" },
              {
                text: "Switch to Student Login",
                onPress: () => router.replace("/login"),
              },
            ]);
          }
          return;
        }
        setErrorMessage(err.message);
        return;
      }

      const msg =
        err instanceof Error ? err.message : "Failed to sign in with Google.";
      setErrorMessage(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDemoLogin = async (resetOnboarding: boolean) => {
    setIsDemoSubmitting(true);
    setErrorMessage(null);
    try {
      await signInAsDemoFaculty(resetOnboarding);
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        setErrorMessage(err.message);
      } else {
        setErrorMessage(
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
    <SafeAreaView style={styles.safeArea}>
      <ScrollView
        contentContainerStyle={styles.container}
        showsVerticalScrollIndicator={false}
      >
        {/* Top Navigation */}
        <View style={styles.topNavRow}>
          <Pressable
            style={({ pressed }) => [
              styles.backButton,
              pressed && styles.pressed,
            ]}
            onPress={() => router.replace("/role-select")}
            hitSlop={8}
          >
            <Ionicons name="arrow-back" size={20} color={Colors.textPrimary} />
          </Pressable>
          <Text style={styles.topNavTitle}>Faculty & Staff Portal</Text>
          <View style={{ width: 38 }} />
        </View>

        {/* Top Header & Emblem */}
        <FadeInView index={0} style={styles.header}>
          <View style={styles.emblemContainer}>
            <Ionicons name="briefcase" size={38} color={Colors.faculty} />
          </View>
          <Text style={styles.universityName}>Faculty & Staff Sign-In</Text>
          <Text style={styles.tagline}>
            DES Pune University • fname.lname@despu.edu.in
          </Text>

          <View style={styles.capabilityRow}>
            {CAPABILITY_PILLS.map((pill) => (
              <View key={pill} style={styles.capabilityPill}>
                <Text style={styles.capabilityPillText}>{pill}</Text>
              </View>
            ))}
          </View>
        </FadeInView>

        {/* Dismissible Error Banner */}
        {errorMessage && (
          <View style={styles.errorBanner}>
            <Ionicons name="alert-circle" size={20} color={Colors.danger} />
            <Text style={styles.errorText}>{errorMessage}</Text>
            <Pressable
              onPress={() => setErrorMessage(null)}
              hitSlop={10}
              style={styles.closeErrorButton}
            >
              <Ionicons name="close" size={18} color={Colors.textSecondary} />
            </Pressable>
          </View>
        )}

        {/* Feature Highlights */}
        <FadeInView index={1} style={styles.highlightsContainer}>
          <View style={styles.highlightRow}>
            <View style={styles.highlightIcon}>
              <Ionicons name="megaphone" size={18} color={Colors.faculty} />
            </View>
            <View style={styles.highlightTextContainer}>
              <Text style={styles.highlightTitle}>Broadcast Channels</Text>
              <Text style={styles.highlightSubtitle}>
                Publish official circulars and branch-wide announcements
              </Text>
            </View>
          </View>

          <View style={styles.divider} />

          <View style={styles.highlightRow}>
            <View style={styles.highlightIcon}>
              <Ionicons name="id-card" size={18} color={Colors.faculty} />
            </View>
            <View style={styles.highlightTextContainer}>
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
            <View style={styles.highlightIcon}>
              <Ionicons name="lock-closed" size={18} color={Colors.faculty} />
            </View>
            <View style={styles.highlightTextContainer}>
              <Text style={styles.highlightTitle}>
                Student DM Privacy Toggle
              </Text>
              <Text style={styles.highlightSubtitle}>
                Control incoming student direct messages anytime
              </Text>
            </View>
          </View>
        </FadeInView>

        {/* Sign In Action Area */}
        <FadeInView index={2} style={styles.actionSection}>
          <ScalePressable
            haptic
            style={[
              styles.googleButton,
              busy && styles.buttonDisabled,
            ]}
            onPress={handleGoogleSignIn}
            disabled={busy}
          >
            {isSubmitting ? (
              <ActivityIndicator size="small" color={Colors.inkOnAccent} />
            ) : (
              <>
                <Ionicons
                  name="logo-google"
                  size={20}
                  color={Colors.inkOnAccent}
                />
                <Text style={styles.googleButtonText}>
                  Continue with Google
                </Text>
              </>
            )}
          </ScalePressable>

          {IS_DEMO_ENABLED && (
            <>
              <ScalePressable
                haptic
                style={[
                  styles.demoButton,
                  busy && styles.buttonDisabled,
                ]}
                onPress={() => void handleDemoLogin(false)}
                disabled={busy}
              >
                {isDemoSubmitting ? (
                  <ActivityIndicator size="small" color={Colors.facultyLight} />
                ) : (
                  <>
                    <Ionicons
                      name="flask-outline"
                      size={18}
                      color={Colors.facultyLight}
                    />
                    <Text style={styles.demoButtonText}>
                      Test Faculty Login (Demo)
                    </Text>
                    <View style={styles.demoTag}>
                      <Text style={styles.demoTagText}>DEMO</Text>
                    </View>
                  </>
                )}
              </ScalePressable>

              <Pressable
                style={({ pressed }) => [
                  styles.resetDemoLink,
                  pressed && { opacity: 0.7 },
                ]}
                onPress={() => void handleDemoLogin(true)}
                disabled={busy}
                hitSlop={6}
              >
                <Text style={styles.resetDemoLinkText}>
                  Reset Demo Profile & Onboarding
                </Text>
              </Pressable>
            </>
          )}

          <Text style={styles.disclaimerText}>
            Sign in using your institutional{" "}
            <Text style={styles.boldText}>fname.lname@despu.edu.in</Text>{" "}
            credentials. Student PRN accounts must use the Student Portal.
          </Text>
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
  container: {
    flexGrow: 1,
    paddingHorizontal: 22,
    justifyContent: "space-between",
    paddingBottom: 24,
    paddingTop: 12,
    maxWidth: 520,
    width: "100%",
    alignSelf: "center",
    gap: 18,
  },
  topNavRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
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
  pressed: {
    opacity: 0.8,
    transform: [{ scale: 0.97 }],
  },
  topNavTitle: {
    fontSize: 15,
    fontWeight: "600",
    color: Colors.textSecondary,
  },
  header: {
    alignItems: "center",
    marginTop: 4,
  },
  emblemContainer: {
    width: 78,
    height: 78,
    borderRadius: 24,
    backgroundColor: Colors.facultySoft,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 14,
    borderWidth: 1,
    borderColor: Colors.facultyBorder,
  },
  universityName: {
    ...Typography.h1,
    fontSize: 25,
    color: Colors.textPrimary,
    textAlign: "center",
  },
  tagline: {
    fontSize: 13,
    color: Colors.textSecondary,
    marginTop: 4,
    fontWeight: "500",
    textAlign: "center",
  },
  capabilityRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: 6,
    marginTop: 12,
  },
  capabilityPill: {
    backgroundColor: Colors.facultySoft,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radii.pill,
    borderWidth: 1,
    borderColor: Colors.facultyBorder,
  },
  capabilityPillText: {
    color: Colors.facultyLight,
    fontSize: 11,
    fontWeight: "600",
  },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: Colors.dangerSoft,
    borderWidth: 1,
    borderColor: Colors.dangerBorder,
    padding: 12,
    borderRadius: Radii.md,
    gap: 10,
  },
  errorText: {
    flex: 1,
    color: Colors.dangerLight,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: "500",
  },
  closeErrorButton: {
    padding: 4,
  },
  highlightsContainer: {
    backgroundColor: Colors.card,
    borderRadius: Radii.xl,
    padding: 18,
    borderWidth: 1,
    borderColor: Colors.border,
    gap: 14,
    ...CardElevation,
  },
  divider: {
    height: 1,
    backgroundColor: Colors.borderSubtle,
  },
  highlightRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
  },
  highlightIcon: {
    width: 40,
    height: 40,
    borderRadius: Radii.md,
    backgroundColor: Colors.facultySoft,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: Colors.facultyBorder,
  },
  highlightTextContainer: {
    flex: 1,
  },
  highlightTitle: {
    fontSize: 15,
    fontWeight: "700",
    color: Colors.textPrimary,
  },
  highlightSubtitle: {
    ...Typography.caption,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  actionSection: {
    alignItems: "center",
    gap: 12,
  },
  googleButton: {
    width: "100%",
    height: 54,
    backgroundColor: Colors.textPrimary,
    borderRadius: Radii.md,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    ...CardElevation,
  },
  demoButton: {
    width: "100%",
    height: 50,
    backgroundColor: Colors.facultySoft,
    borderRadius: Radii.md,
    borderWidth: 1,
    borderColor: Colors.facultyBorder,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  demoButtonText: {
    color: Colors.facultyLight,
    fontSize: 14,
    fontWeight: "700",
  },
  demoTag: {
    backgroundColor: "rgba(168, 85, 247, 0.28)",
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  demoTagText: {
    color: Colors.textPrimary,
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 0.6,
  },
  resetDemoLink: {
    paddingVertical: 4,
  },
  resetDemoLinkText: {
    fontSize: 12,
    fontWeight: "600",
    color: Colors.textSecondary,
    textDecorationLine: "underline",
  },
  buttonPressed: {
    opacity: 0.92,
    transform: [{ scale: 0.985 }],
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  googleButtonText: {
    color: Colors.inkOnAccent,
    fontSize: 16,
    fontWeight: "700",
  },
  disclaimerText: {
    color: Colors.textMuted,
    fontSize: 12,
    textAlign: "center",
    lineHeight: 18,
    paddingHorizontal: 8,
  },
  boldText: {
    color: Colors.textSecondary,
    fontWeight: "600",
  },
});
