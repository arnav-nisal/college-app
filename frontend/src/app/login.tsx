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

export default function LoginScreen() {
  const router = useRouter();
  const { signInWithGoogle } = useAuth();
  const [isSubmitting, setIsSubmitting] = useState(false);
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

        await signInWithGoogle("student", idToken);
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
            "Access Restricted: Only verified @despu.edu.in accounts are permitted to sign in.";
          setErrorMessage(msg);
          if (msg.toLowerCase().includes("faculty")) {
            Alert.alert("Wrong Portal", msg, [
              { text: "Cancel", style: "cancel" },
              {
                text: "Switch to Faculty Login",
                onPress: () => router.replace("/faculty-login"),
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
          <Text style={styles.topNavTitle}>Student Portal</Text>
          <View style={{ width: 38 }} />
        </View>

        {/* Top Header & Emblem */}
        <FadeInView index={0} style={styles.header}>
          <View style={styles.emblemContainer}>
            <Ionicons name="school" size={38} color={Colors.primary} />
          </View>
          <Text style={styles.universityName}>Student Sign-In</Text>
          <Text style={styles.tagline}>
            DES Pune University • PRN@despu.edu.in
          </Text>
          <View style={styles.domainPill}>
            <Ionicons
              name="shield-checkmark"
              size={14}
              color={Colors.primary}
            />
            <Text style={styles.domainPillText}>PRN-Verified Login</Text>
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
              <Ionicons
                name="notifications"
                size={18}
                color={Colors.primary}
              />
            </View>
            <View style={styles.highlightTextContainer}>
              <Text style={styles.highlightTitle}>Official Circulars</Text>
              <Text style={styles.highlightSubtitle}>
                Instant exam, department, and campus notifications
              </Text>
            </View>
          </View>

          <View style={styles.divider} />

          <View style={styles.highlightRow}>
            <View style={styles.highlightIcon}>
              <Ionicons name="id-card" size={18} color={Colors.primary} />
            </View>
            <View style={styles.highlightTextContainer}>
              <Text style={styles.highlightTitle}>Digital Campus Pass</Text>
              <Text style={styles.highlightSubtitle}>
                Verified student profile with automatic PRN sync
              </Text>
            </View>
          </View>

          <View style={styles.divider} />

          <View style={styles.highlightRow}>
            <View style={styles.highlightIcon}>
              <Ionicons name="chatbubbles" size={18} color={Colors.primary} />
            </View>
            <View style={styles.highlightTextContainer}>
              <Text style={styles.highlightTitle}>
                Encrypted Direct Messaging
              </Text>
              <Text style={styles.highlightSubtitle}>
                Protected communication with peers and faculty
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
              isSubmitting && styles.googleButtonDisabled,
            ]}
            onPress={handleGoogleSignIn}
            disabled={isSubmitting}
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

          <Text style={styles.disclaimerText}>
            Sign in using your institutional{" "}
            <Text style={styles.boldText}>@despu.edu.in</Text> credentials.
            Personal Gmail and faculty accounts are routed separately.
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
    backgroundColor: Colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 14,
    borderWidth: 1,
    borderColor: Colors.primaryBorder,
  },
  universityName: {
    ...Typography.h1,
    fontSize: 26,
    color: Colors.textPrimary,
    textAlign: "center",
  },
  tagline: {
    fontSize: 13,
    color: Colors.textSecondary,
    marginTop: 4,
    fontWeight: "500",
  },
  domainPill: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: Colors.primarySoft,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radii.pill,
    marginTop: 12,
    gap: 6,
    borderWidth: 1,
    borderColor: Colors.primaryBorder,
  },
  domainPillText: {
    color: Colors.primary,
    fontSize: 12,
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
    backgroundColor: Colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: Colors.primaryBorder,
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
    gap: 14,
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
  googleButtonPressed: {
    opacity: 0.92,
    transform: [{ scale: 0.985 }],
  },
  googleButtonDisabled: {
    opacity: 0.65,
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
