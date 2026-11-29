import React from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "../../context/AuthContext";

export default function HomeScreen() {
  const { user } = useAuth();

  const firstName = user?.full_name?.split(" ")[0] || "Student";
  const academicInfo = [user?.program || user?.department, user?.academic_year]
    .filter(Boolean)
    .join(" • ") || "DES Pune University";

  return (
    <SafeAreaView style={styles.safeArea}>
      {/* Top App Bar */}
      <View style={styles.topBar}>
        <View style={styles.branding}>
          <Ionicons name="school" size={24} color="#38BDF8" />
          <Text style={styles.brandTitle}>DESPU Campus</Text>
        </View>
        <View style={styles.topBarActions}>
          <Pressable style={styles.iconButton} hitSlop={8}>
            <Ionicons name="notifications-outline" size={22} color="#F1F5F9" />
          </Pressable>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Welcome Greeting */}
        <View style={styles.greetingCard}>
          <Text style={styles.greetingText}>
            Welcome back,{" "}
            <Text style={styles.userNameHighlight}>{firstName}</Text>
          </Text>
          <Text style={styles.greetingSubtext}>{academicInfo}</Text>
        </View>

        {/* Clean Empty Feed State */}
        <View style={styles.emptyContainer}>
          <View style={styles.emptyIconCircle}>
            <Ionicons name="newspaper-outline" size={36} color="#38BDF8" />
          </View>
          <Text style={styles.emptyTitle}>No Campus Posts Yet</Text>
          <Text style={styles.emptySubtitle}>
            Updates from your department, university clubs, and campus events will appear here.
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: "#0A0F1D",
  },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#1E293B",
  },
  branding: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  brandTitle: {
    fontSize: 18,
    fontWeight: "700",
    color: "#F8FAFC",
    letterSpacing: -0.3,
  },
  topBarActions: {
    flexDirection: "row",
    alignItems: "center",
  },
  iconButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "#111827",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "#1E293B",
  },
  scrollContent: {
    paddingBottom: 32,
    flexGrow: 1,
  },
  greetingCard: {
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 12,
  },
  greetingText: {
    fontSize: 20,
    fontWeight: "700",
    color: "#F8FAFC",
  },
  userNameHighlight: {
    color: "#38BDF8",
  },
  greetingSubtext: {
    fontSize: 12,
    color: "#94A3B8",
    marginTop: 2,
  },
  emptyContainer: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 32,
    paddingTop: 60,
    paddingBottom: 40,
  },
  emptyIconCircle: {
    width: 72,
    height: 72,
    borderRadius: 24,
    backgroundColor: "rgba(56, 189, 248, 0.1)",
    borderWidth: 1,
    borderColor: "rgba(56, 189, 248, 0.25)",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: "700",
    color: "#F8FAFC",
    textAlign: "center",
    marginBottom: 8,
  },
  emptySubtitle: {
    fontSize: 13,
    color: "#94A3B8",
    textAlign: "center",
    lineHeight: 19,
  },
});
