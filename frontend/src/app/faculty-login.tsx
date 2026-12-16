import React, { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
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

const IS_DEMO_ENABLED =
  process.env.EXPO_PUBLIC_ENABLE_DEMO_FACULTY_LOGIN === "true";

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

  const handleDemoLogin = async () => {
    setIsDemoSubmitting(true);
    setErrorMessage(null);
    try {
      await signInAsDemoFaculty(true);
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
      <View style={styles.container}>
        {/* Top Navigation */}
        <View style={styles.topNavRow}>
          <Pressable
            style={styles.backButton}
            onPress={() => router.replace("/role-select")}
            hitSlop={8}
          >
            <Ionicons name="arrow-back" size={20} color="#F1F5F9" />
          </Pressable>
          <Text style={styles.topNavTitle}>Faculty & Staff Portal</Text>
          <View style={{ width: 36 }} />
        </View>

        {/* Top Header & Emblem */}
        <View style={styles.header}>
          <View style={styles.emblemContainer}>
            <Ionicons name="briefcase" size={38} color="#A855F7" />
          </View>
          <Text style={styles.universityName}>Faculty & Staff Sign-In</Text>
          <Text style={styles.tagline}>
            DES Pune University • fname.lname@despu.edu.in
          </Text>
          <View style={styles.domainPill}>
            <Ionicons name="shield-checkmark" size={14} color="#C084FC" />
            <Text style={styles.domainPillText}>
              Teaching • Non-Teaching • HODs • Deans
            </Text>
          </View>
        </View>

        {/* Dismissible Error Banner */}
        {errorMessage && (
          <View style={styles.errorBanner}>
            <Ionicons name="alert-circle" size={20} color="#EF4444" />
            <Text style={styles.errorText}>{errorMessage}</Text>
            <Pressable
              onPress={() => setErrorMessage(null)}
              hitSlop={10}
              style={styles.closeErrorButton}
            >
              <Ionicons name="close" size={18} color="#94A3B8" />
            </Pressable>
          </View>
        )}

        {/* Feature Highlights */}
        <View style={styles.highlightsContainer}>
          <View style={styles.highlightRow}>
            <View style={styles.highlightIcon}>
              <Ionicons name="megaphone" size={18} color="#A855F7" />
            </View>
            <View style={styles.highlightTextContainer}>
              <Text style={styles.highlightTitle}>Department Broadcasts</Text>
              <Text style={styles.highlightSubtitle}>
                Publish official circulars and branch announcements
              </Text>
            </View>
          </View>

          <View style={styles.highlightRow}>
            <View style={styles.highlightIcon}>
              <Ionicons name="id-card" size={18} color="#A855F7" />
            </View>
            <View style={styles.highlightTextContainer}>
              <Text style={styles.highlightTitle}>Digital Faculty Pass</Text>
              <Text style={styles.highlightSubtitle}>
                Verified designation, department, and cabin details
              </Text>
            </View>
          </View>

          <View style={styles.highlightRow}>
            <View style={styles.highlightIcon}>
              <Ionicons name="lock-closed" size={18} color="#A855F7" />
            </View>
            <View style={styles.highlightTextContainer}>
              <Text style={styles.highlightTitle}>DM & Office-Hour Controls</Text>
              <Text style={styles.highlightSubtitle}>
                Manage student direct message availability anytime
              </Text>
            </View>
          </View>
        </View>

        {/* Sign In Action Area */}
        <View style={styles.actionSection}>
          <Pressable
            style={({ pressed }) => [
              styles.googleButton,
              pressed && styles.buttonPressed,
              busy && styles.buttonDisabled,
            ]}
            onPress={handleGoogleSignIn}
            disabled={busy}
          >
            {isSubmitting ? (
              <ActivityIndicator size="small" color="#0F172A" />
            ) : (
              <>
                <Ionicons name="logo-google" size={20} color="#0F172A" />
                <Text style={styles.googleButtonText}>
                  Continue with Google
                </Text>
              </>
            )}
          </Pressable>

          {IS_DEMO_ENABLED && (
            <Pressable
              style={({ pressed }) => [
                styles.demoButton,
                pressed && styles.buttonPressed,
                busy && styles.buttonDisabled,
              ]}
              onPress={handleDemoLogin}
              disabled={busy}
            >
              {isDemoSubmitting ? (
                <ActivityIndicator size="small" color="#C084FC" />
              ) : (
                <>
                  <Ionicons name="flask-outline" size={18} color="#C084FC" />
                  <Text style={styles.demoButtonText}>
                    Test Faculty Login (Demo)
                  </Text>
                </>
              )}
            </Pressable>
          )}

          <Text style={styles.disclaimerText}>
            Sign in using your institutional{" "}
            <Text style={styles.boldText}>fname.lname@despu.edu.in</Text>{" "}
            credentials. Student PRN accounts must use the Student Portal.
          </Text>
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: "#0A0F1D",
  },
  container: {
    flex: 1,
    paddingHorizontal: 24,
    justifyContent: "space-between",
    paddingBottom: 24,
    paddingTop: 12,
  },
  topNavRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  backButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "#111827",
    borderWidth: 1,
    borderColor: "#1E293B",
    alignItems: "center",
    justifyContent: "center",
  },
  topNavTitle: {
    fontSize: 15,
    fontWeight: "600",
    color: "#94A3B8",
  },
  header: {
    alignItems: "center",
    marginTop: 8,
  },
  emblemContainer: {
    width: 80,
    height: 80,
    borderRadius: 24,
    backgroundColor: "rgba(168, 85, 247, 0.12)",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
    borderWidth: 1,
    borderColor: "rgba(168, 85, 247, 0.25)",
  },
  universityName: {
    fontSize: 25,
    fontWeight: "700",
    color: "#F8FAFC",
    textAlign: "center",
    letterSpacing: -0.5,
  },
  tagline: {
    fontSize: 13,
    color: "#94A3B8",
    marginTop: 4,
    fontWeight: "500",
    textAlign: "center",
  },
  domainPill: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "rgba(168, 85, 247, 0.14)",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    marginTop: 14,
    gap: 6,
    borderWidth: 1,
    borderColor: "rgba(168, 85, 247, 0.3)",
  },
  domainPillText: {
    color: "#C084FC",
    fontSize: 12,
    fontWeight: "600",
  },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "rgba(239, 68, 68, 0.12)",
    borderWidth: 1,
    borderColor: "rgba(239, 68, 68, 0.3)",
    padding: 12,
    borderRadius: 12,
    marginTop: 12,
    gap: 10,
  },
  errorText: {
    flex: 1,
    color: "#FCA5A5",
    fontSize: 13,
    lineHeight: 18,
    fontWeight: "500",
  },
  closeErrorButton: {
    padding: 4,
  },
  highlightsContainer: {
    backgroundColor: "#111827",
    borderRadius: 20,
    padding: 20,
    borderWidth: 1,
    borderColor: "#1E293B",
    gap: 18,
  },
  highlightRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
  },
  highlightIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: "rgba(168, 85, 247, 0.1)",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "rgba(168, 85, 247, 0.2)",
  },
  highlightTextContainer: {
    flex: 1,
  },
  highlightTitle: {
    fontSize: 15,
    fontWeight: "600",
    color: "#F1F5F9",
  },
  highlightSubtitle: {
    fontSize: 12,
    color: "#94A3B8",
    marginTop: 2,
    lineHeight: 16,
  },
  actionSection: {
    alignItems: "center",
    gap: 12,
  },
  googleButton: {
    width: "100%",
    height: 52,
    backgroundColor: "#F8FAFC",
    borderRadius: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 4,
    elevation: 3,
  },
  demoButton: {
    width: "100%",
    height: 48,
    backgroundColor: "rgba(168, 85, 247, 0.12)",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "rgba(168, 85, 247, 0.35)",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  demoButtonText: {
    color: "#C084FC",
    fontSize: 14,
    fontWeight: "600",
  },
  buttonPressed: {
    opacity: 0.9,
    transform: [{ scale: 0.99 }],
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  googleButtonText: {
    color: "#0F172A",
    fontSize: 16,
    fontWeight: "600",
  },
  disclaimerText: {
    color: "#64748B",
    fontSize: 12,
    textAlign: "center",
    lineHeight: 18,
    paddingHorizontal: 8,
  },
  boldText: {
    color: "#94A3B8",
    fontWeight: "600",
  },
});
