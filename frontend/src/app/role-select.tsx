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

export default function RoleSelectScreen() {
  const router = useRouter();

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.container}>
        {/* Top Navigation */}
        <View style={styles.navRow}>
          <Pressable
            style={styles.backButton}
            onPress={() => router.back()}
            hitSlop={8}
          >
            <Ionicons name="arrow-back" size={20} color="#F1F5F9" />
          </Pressable>
          <Text style={styles.navTitle}>Select Your Portal</Text>
          <View style={{ width: 36 }} />
        </View>

        {/* Content Header */}
        <View style={styles.header}>
          <Text style={styles.heading}>Choose Your Role</Text>
          <Text style={styles.subheading}>
            Select your university affiliation to access personalized campus services.
          </Text>
        </View>

        {/* Role Cards */}
        <View style={styles.cardsContainer}>
          {/* Student Card */}
          <Pressable
            style={({ pressed }) => [
              styles.card,
              pressed && styles.cardPressed,
            ]}
            onPress={() => router.push("/login")}
          >
            <View style={styles.cardIconBox}>
              <Ionicons name="school-outline" size={28} color="#38BDF8" />
            </View>
            <View style={styles.cardContent}>
              <View style={styles.cardTitleRow}>
                <Text style={styles.cardTitle}>Student Portal</Text>
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>PRN Login</Text>
                </View>
              </View>
              <Text style={styles.cardDescription}>
                For enrolled students. Sign in with your official university email (e.g. 1012511059@despu.edu.in).
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color="#64748B" />
          </Pressable>

          {/* Faculty / Staff Card */}
          <Pressable
            style={({ pressed }) => [
              styles.card,
              pressed && styles.cardPressed,
            ]}
            onPress={() => router.push("/faculty-login")}
          >
            <View style={[styles.cardIconBox, styles.facultyIconBox]}>
              <Ionicons name="briefcase-outline" size={28} color="#A855F7" />
            </View>
            <View style={styles.cardContent}>
              <View style={styles.cardTitleRow}>
                <Text style={styles.cardTitle}>Faculty & Staff</Text>
                <View style={[styles.badge, styles.facultyBadge]}>
                  <Text style={[styles.badgeText, styles.facultyBadgeText]}>
                    Staff ID
                  </Text>
                </View>
              </View>
              <Text style={styles.cardDescription}>
                For professors, HODs, academic deans, and administration staff.
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color="#64748B" />
          </Pressable>
        </View>

        {/* Bottom Note */}
        <View style={styles.footer}>
          <Ionicons name="information-circle-outline" size={16} color="#64748B" />
          <Text style={styles.footerText}>
            All university roles require authentic @despu.edu.in Google credentials.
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
    paddingHorizontal: 20,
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
  header: {
    marginTop: 20,
    marginBottom: 8,
  },
  heading: {
    fontSize: 28,
    fontWeight: "700",
    color: "#F8FAFC",
    letterSpacing: -0.5,
  },
  subheading: {
    fontSize: 14,
    color: "#94A3B8",
    marginTop: 8,
    lineHeight: 20,
  },
  cardsContainer: {
    gap: 16,
    marginVertical: "auto",
  },
  card: {
    backgroundColor: "#111827",
    borderRadius: 18,
    padding: 20,
    borderWidth: 1,
    borderColor: "#1E293B",
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
  },
  cardPressed: {
    borderColor: "#38BDF8",
    transform: [{ scale: 0.99 }],
  },
  cardIconBox: {
    width: 54,
    height: 54,
    borderRadius: 16,
    backgroundColor: "rgba(56, 189, 248, 0.12)",
    borderWidth: 1,
    borderColor: "rgba(56, 189, 248, 0.25)",
    alignItems: "center",
    justifyContent: "center",
  },
  facultyIconBox: {
    backgroundColor: "rgba(168, 85, 247, 0.12)",
    borderColor: "rgba(168, 85, 247, 0.25)",
  },
  cardContent: {
    flex: 1,
  },
  cardTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 4,
  },
  cardTitle: {
    fontSize: 17,
    fontWeight: "700",
    color: "#F8FAFC",
  },
  badge: {
    backgroundColor: "rgba(56, 189, 248, 0.15)",
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  badgeText: {
    fontSize: 10,
    fontWeight: "700",
    color: "#38BDF8",
    letterSpacing: 0.5,
  },
  facultyBadge: {
    backgroundColor: "rgba(168, 85, 247, 0.15)",
  },
  facultyBadgeText: {
    color: "#A855F7",
  },
  cardDescription: {
    fontSize: 12,
    color: "#94A3B8",
    lineHeight: 17,
  },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 16,
  },
  footerText: {
    fontSize: 11,
    color: "#64748B",
    textAlign: "center",
  },
});
