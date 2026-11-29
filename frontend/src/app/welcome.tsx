import React from "react";
import {
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

export default function WelcomeScreen() {
  const router = useRouter();

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.container}>
        {/* Top Branding Section */}
        <View style={styles.topSection}>
          <View style={styles.emblemContainer}>
            <Ionicons name="school" size={44} color="#38BDF8" />
          </View>
          <View style={styles.domainPill}>
            <Ionicons name="shield-checkmark" size={14} color="#0284C7" />
            <Text style={styles.domainPillText}>@despu.edu.in Verified</Text>
          </View>
          <Text style={styles.title}>DESPU Connect</Text>
          <Text style={styles.subtitle}>
            The official unified campus network for DES Pune University students, faculty, and academic cells.
          </Text>
        </View>

        {/* Feature Cards */}
        <View style={styles.featuresContainer}>
          <View style={styles.featureRow}>
            <View style={styles.featureIconBox}>
              <Ionicons name="notifications-outline" size={20} color="#38BDF8" />
            </View>
            <View style={styles.featureTextGroup}>
              <Text style={styles.featureTitle}>Instant Circulars & Notices</Text>
              <Text style={styles.featureSubtitle}>
                Departmental broadcasts, exam circulars, and university news.
              </Text>
            </View>
          </View>

          <View style={styles.featureRow}>
            <View style={styles.featureIconBox}>
              <Ionicons name="id-card-outline" size={20} color="#38BDF8" />
            </View>
            <View style={styles.featureTextGroup}>
              <Text style={styles.featureTitle}>Digital Student Identity</Text>
              <Text style={styles.featureSubtitle}>
                Auto-extracted PRN profile, dynamic timetables & hall tickets.
              </Text>
            </View>
          </View>

          <View style={styles.featureRow}>
            <View style={styles.featureIconBox}>
              <Ionicons name="chatbubbles-outline" size={20} color="#38BDF8" />
            </View>
            <View style={styles.featureTextGroup}>
              <Text style={styles.featureTitle}>Campus Messaging</Text>
              <Text style={styles.featureSubtitle}>
                Protected peer discussions and faculty office-hour communications.
              </Text>
            </View>
          </View>
        </View>

        {/* Action Button */}
        <View style={styles.actionSection}>
          <Pressable
            style={({ pressed }) => [
              styles.primaryButton,
              pressed && styles.primaryButtonPressed,
            ]}
            onPress={() => router.push("/role-select")}
          >
            <Text style={styles.primaryButtonText}>Get Started</Text>
            <Ionicons name="arrow-forward" size={18} color="#0F172A" />
          </Pressable>
          <Text style={styles.footerNote}>
            Deccan Education Society Pune • Academic Year 2026–27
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
    paddingTop: 20,
    paddingBottom: 24,
    justifyContent: "space-between",
  },
  topSection: {
    alignItems: "center",
    marginTop: 20,
  },
  emblemContainer: {
    width: 88,
    height: 88,
    borderRadius: 28,
    backgroundColor: "rgba(56, 189, 248, 0.12)",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
    borderWidth: 1,
    borderColor: "rgba(56, 189, 248, 0.25)",
  },
  domainPill: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "rgba(2, 132, 199, 0.15)",
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 16,
    marginBottom: 14,
    gap: 6,
    borderWidth: 1,
    borderColor: "rgba(2, 132, 199, 0.3)",
  },
  domainPillText: {
    color: "#38BDF8",
    fontSize: 12,
    fontWeight: "600",
  },
  title: {
    fontSize: 32,
    fontWeight: "800",
    color: "#F8FAFC",
    textAlign: "center",
    letterSpacing: -0.5,
  },
  subtitle: {
    fontSize: 14,
    color: "#94A3B8",
    textAlign: "center",
    marginTop: 10,
    lineHeight: 20,
    paddingHorizontal: 12,
  },
  featuresContainer: {
    backgroundColor: "#111827",
    borderRadius: 20,
    padding: 20,
    borderWidth: 1,
    borderColor: "#1E293B",
    gap: 18,
  },
  featureRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 14,
  },
  featureIconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: "rgba(56, 189, 248, 0.1)",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "rgba(56, 189, 248, 0.2)",
    marginTop: 2,
  },
  featureTextGroup: {
    flex: 1,
  },
  featureTitle: {
    fontSize: 15,
    fontWeight: "600",
    color: "#F1F5F9",
  },
  featureSubtitle: {
    fontSize: 12,
    color: "#94A3B8",
    marginTop: 2,
    lineHeight: 16,
  },
  actionSection: {
    alignItems: "center",
    gap: 12,
  },
  primaryButton: {
    width: "100%",
    height: 52,
    backgroundColor: "#38BDF8",
    borderRadius: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  primaryButtonPressed: {
    opacity: 0.9,
    transform: [{ scale: 0.99 }],
  },
  primaryButtonText: {
    color: "#0F172A",
    fontSize: 16,
    fontWeight: "700",
  },
  footerNote: {
    color: "#64748B",
    fontSize: 11,
    fontWeight: "500",
  },
});
