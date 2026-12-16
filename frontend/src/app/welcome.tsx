import React from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { FadeInView, ScalePressable } from "../components/Motion";
import { CardElevation, Colors, Radii, Typography } from "../constants/theme";

const VALUE_HIGHLIGHTS = [
  {
    icon: "lock-closed-outline" as const,
    accent: Colors.emerald,
    softBg: Colors.emeraldSoft,
    border: Colors.emeraldBorder,
    title: "Encrypted Direct Messages",
    subtitle:
      "End-to-end encrypted peer & faculty conversations with tamper-proof reporting.",
  },
  {
    icon: "megaphone-outline" as const,
    accent: Colors.gold,
    softBg: Colors.goldSoft,
    border: Colors.goldBorder,
    title: "Official Campus Broadcasts",
    subtitle:
      "Departmental circulars, academic announcements, and instant push alerts.",
  },
  {
    icon: "shield-checkmark-outline" as const,
    accent: Colors.primary,
    softBg: Colors.primarySoft,
    border: Colors.primaryBorder,
    title: "Verified Campus Directory",
    subtitle:
      "Exclusive @despu.edu.in digital ID cards for students, faculty, and leadership.",
  },
];

export default function WelcomeScreen() {
  const router = useRouter();

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Hero Wordmark & Emblem */}
        <FadeInView index={0} style={styles.heroSection}>
          <View style={styles.emblemOuter}>
            <View style={styles.emblemInner}>
              <Ionicons name="school" size={42} color={Colors.primary} />
            </View>
          </View>

          <View style={styles.domainPill}>
            <Ionicons name="shield-checkmark" size={13} color={Colors.primary} />
            <Text style={styles.domainPillText}>
              DES Pune University • @despu.edu.in
            </Text>
          </View>

          <Text style={styles.title}>DESPU Connect</Text>
          <Text style={styles.subtitle}>
            The official unified campus platform for students, faculty, HODs,
            and university leadership.
          </Text>
        </FadeInView>

        {/* Value Highlights Card */}
        <FadeInView index={1} style={styles.featuresCard}>
          {VALUE_HIGHLIGHTS.map((item, idx) => (
            <React.Fragment key={item.title}>
              {idx > 0 && <View style={styles.divider} />}
              <View style={styles.featureRow}>
                <View
                  style={[
                    styles.featureIconBox,
                    { backgroundColor: item.softBg, borderColor: item.border },
                  ]}
                >
                  <Ionicons name={item.icon} size={20} color={item.accent} />
                </View>
                <View style={styles.featureTextGroup}>
                  <Text style={styles.featureTitle}>{item.title}</Text>
                  <Text style={styles.featureSubtitle}>{item.subtitle}</Text>
                </View>
              </View>
            </React.Fragment>
          ))}
        </FadeInView>

        {/* Primary CTA */}
        <FadeInView index={2} style={styles.actionSection}>
          <ScalePressable
            haptic
            style={styles.primaryButton}
            onPress={() => router.push("/role-select")}
          >
            <Text style={styles.primaryButtonText}>Get Started</Text>
            <Ionicons
              name="arrow-forward"
              size={18}
              color={Colors.inkOnAccent}
            />
          </ScalePressable>
          <Text style={styles.footerNote}>
            Deccan Education Society Pune • Academic Year 2026–27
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
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: 22,
    paddingTop: 20,
    paddingBottom: 28,
    justifyContent: "space-between",
    maxWidth: 520,
    width: "100%",
    alignSelf: "center",
    gap: 24,
  },
  heroSection: {
    alignItems: "center",
    marginTop: 12,
  },
  emblemOuter: {
    width: 96,
    height: 96,
    borderRadius: 30,
    backgroundColor: "rgba(56, 189, 248, 0.08)",
    borderWidth: 1,
    borderColor: Colors.primaryBorder,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 18,
  },
  emblemInner: {
    width: 74,
    height: 74,
    borderRadius: 22,
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  domainPill: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: Colors.primarySoft,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radii.pill,
    marginBottom: 14,
    gap: 6,
    borderWidth: 1,
    borderColor: Colors.primaryBorder,
  },
  domainPillText: {
    color: Colors.primary,
    fontSize: 12,
    fontWeight: "600",
  },
  title: {
    ...Typography.hero,
    color: Colors.textPrimary,
    textAlign: "center",
  },
  subtitle: {
    ...Typography.body,
    color: Colors.textSecondary,
    textAlign: "center",
    marginTop: 10,
    paddingHorizontal: 10,
  },
  featuresCard: {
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
  featureRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 14,
  },
  featureIconBox: {
    width: 42,
    height: 42,
    borderRadius: Radii.md,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    marginTop: 2,
  },
  featureTextGroup: {
    flex: 1,
  },
  featureTitle: {
    fontSize: 15,
    fontWeight: "700",
    color: Colors.textPrimary,
  },
  featureSubtitle: {
    ...Typography.caption,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  actionSection: {
    alignItems: "center",
    gap: 12,
  },
  primaryButton: {
    width: "100%",
    height: 54,
    backgroundColor: Colors.primary,
    borderRadius: Radii.md,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    ...CardElevation,
  },
  primaryButtonPressed: {
    opacity: 0.92,
    transform: [{ scale: 0.985 }],
  },
  primaryButtonText: {
    color: Colors.inkOnAccent,
    fontSize: 16,
    fontWeight: "700",
  },
  footerNote: {
    color: Colors.textMuted,
    fontSize: 11,
    fontWeight: "500",
  },
});
