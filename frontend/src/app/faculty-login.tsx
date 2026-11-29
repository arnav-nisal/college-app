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

export default function FacultyLoginScreen() {
  const router = useRouter();

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.container}>
        {/* Top Back Nav */}
        <View style={styles.navRow}>
          <Pressable
            style={styles.backButton}
            onPress={() => router.back()}
            hitSlop={8}
          >
            <Ionicons name="arrow-back" size={20} color="#F1F5F9" />
          </Pressable>
          <Text style={styles.navTitle}>Faculty Portal</Text>
          <View style={{ width: 36 }} />
        </View>

        {/* Placeholder Content */}
        <View style={styles.centerBox}>
          <View style={styles.iconCircle}>
            <Ionicons name="briefcase-outline" size={44} color="#A855F7" />
          </View>
          <Text style={styles.title}>Faculty Portal</Text>
          <View style={styles.badge}>
            <Text style={styles.badgeText}>Coming Soon</Text>
          </View>
          <Text style={styles.description}>
            The dedicated Faculty & Staff administration portal for DES Pune University is currently under active development.
          </Text>
          <Text style={styles.subDescription}>
            Upcoming features include notice publishing, attendance management, examination moderation, and student office hours.
          </Text>
        </View>

        {/* Back CTA */}
        <View style={styles.actionSection}>
          <Pressable
            style={styles.backCTA}
            onPress={() => router.back()}
          >
            <Ionicons name="arrow-back" size={16} color="#A855F7" />
            <Text style={styles.backCTAText}>Return to Role Selection</Text>
          </Pressable>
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
    paddingTop: 12,
    paddingBottom: 24,
    justifyContent: "space-between",
  },
  navRow: {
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
  navTitle: {
    fontSize: 15,
    fontWeight: "600",
    color: "#94A3B8",
  },
  centerBox: {
    alignItems: "center",
    paddingHorizontal: 16,
  },
  iconCircle: {
    width: 84,
    height: 84,
    borderRadius: 28,
    backgroundColor: "rgba(168, 85, 247, 0.12)",
    borderWidth: 1,
    borderColor: "rgba(168, 85, 247, 0.25)",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 20,
  },
  title: {
    fontSize: 26,
    fontWeight: "700",
    color: "#F8FAFC",
  },
  badge: {
    backgroundColor: "rgba(168, 85, 247, 0.15)",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    marginTop: 8,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: "rgba(168, 85, 247, 0.3)",
  },
  badgeText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#C084FC",
    letterSpacing: 0.5,
  },
  description: {
    fontSize: 14,
    color: "#94A3B8",
    textAlign: "center",
    lineHeight: 20,
  },
  subDescription: {
    fontSize: 12,
    color: "#64748B",
    textAlign: "center",
    marginTop: 12,
    lineHeight: 18,
  },
  actionSection: {
    alignItems: "center",
  },
  backCTA: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: 12,
    backgroundColor: "rgba(168, 85, 247, 0.1)",
    borderWidth: 1,
    borderColor: "rgba(168, 85, 247, 0.25)",
  },
  backCTAText: {
    fontSize: 14,
    fontWeight: "600",
    color: "#C084FC",
  },
});
