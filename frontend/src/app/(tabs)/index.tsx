import React from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "../../context/AuthContext";
import { FadeInView, ScalePressable } from "../../components/Motion";
import { CardElevation, Colors, Radii, Typography } from "../../constants/theme";

export default function HomeScreen() {
  const router = useRouter();
  const { user } = useAuth();

  const isFaculty = user?.account_type === "faculty";
  const firstName = user?.full_name?.split(" ")[0] || "Member";
  const subtitleText = isFaculty
    ? [
        user?.faculty_profile?.designation || "Faculty & Staff",
        user?.faculty_profile?.department || user?.department,
      ]
        .filter(Boolean)
        .join(" • ")
    : [user?.program || user?.department, user?.academic_year]
        .filter(Boolean)
        .join(" • ") || "DES Pune University";

  return (
    <SafeAreaView style={styles.safeArea}>
      {/* Top App Bar */}
      <View style={styles.topBar}>
        <View style={styles.branding}>
          <View style={styles.brandIcon}>
            <Ionicons name="school" size={18} color={Colors.primary} />
          </View>
          <Text style={styles.brandTitle}>DESPU Connect</Text>
        </View>
        <Pressable
          style={({ pressed }) => [styles.idChip, pressed && styles.pressed]}
          onPress={() => router.push("/(tabs)/profile")}
        >
          <Ionicons
            name="id-card-outline"
            size={15}
            color={isFaculty ? Colors.goldLight : Colors.primary}
          />
          <Text
            style={[
              styles.idChipText,
              isFaculty && { color: Colors.goldLight },
            ]}
          >
            {isFaculty ? "Faculty ID" : "Campus ID"}
          </Text>
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Welcome Hero Card */}
        <FadeInView index={0} style={styles.greetingCard}>
          <Text style={styles.greetingOverline}>
            {isFaculty ? "FACULTY & STAFF WORKSPACE" : "STUDENT WORKSPACE"}
          </Text>
          <Text style={styles.greetingText}>
            Welcome back,{" "}
            <Text style={styles.userNameHighlight}>{firstName}</Text>
          </Text>
          <Text style={styles.greetingSubtext}>{subtitleText}</Text>
        </FadeInView>

        {/* Quick Actions */}
        <FadeInView index={1} style={styles.quickGrid}>
          <ScalePressable
            haptic
            style={styles.quickTile}
            onPress={() => router.push("/(tabs)/messages")}
          >
            <View
              style={[
                styles.quickIconBox,
                {
                  backgroundColor: Colors.primarySoft,
                  borderColor: Colors.primaryBorder,
                },
              ]}
            >
              <Ionicons name="chatbubbles" size={22} color={Colors.primary} />
            </View>
            <Text style={styles.quickTitle}>Messages</Text>
            <Text style={styles.quickSubtitle}>
              Groups, broadcasts & E2EE DMs
            </Text>
          </ScalePressable>

          <ScalePressable
            haptic
            style={styles.quickTile}
            onPress={() => router.push("/(tabs)/profile")}
          >
            <View
              style={[
                styles.quickIconBox,
                {
                  backgroundColor: isFaculty
                    ? Colors.goldSoft
                    : Colors.emeraldSoft,
                  borderColor: isFaculty
                    ? Colors.goldBorder
                    : Colors.emeraldBorder,
                },
              ]}
            >
              <Ionicons
                name="shield-checkmark"
                size={22}
                color={isFaculty ? Colors.goldLight : Colors.emerald}
              />
            </View>
            <Text style={styles.quickTitle}>Digital ID</Text>
            <Text style={styles.quickSubtitle}>
              {isFaculty ? "Credentials & DM controls" : "PRN & academic card"}
            </Text>
          </ScalePressable>
        </FadeInView>

        {/* Upcoming Campus Feed Preview */}
        <FadeInView index={2} style={styles.moduleCard}>
          <View style={styles.moduleHeader}>
            <View style={styles.moduleBadge}>
              <Text style={styles.moduleBadgeText}>UPCOMING MODULE</Text>
            </View>
            <Ionicons
              name="newspaper-outline"
              size={18}
              color={Colors.primary}
            />
          </View>
          <Text style={styles.moduleTitle}>Campus Activity Feed</Text>
          <Text style={styles.moduleSubtitle}>
            Department highlights, club events, research showcases, and
            campus-wide photo updates will appear here in the next release.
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
  pressed: {
    opacity: 0.85,
    transform: [{ scale: 0.985 }],
  },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingVertical: 12,
    backgroundColor: Colors.bgElevated,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  branding: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  brandIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: Colors.primarySoft,
    borderWidth: 1,
    borderColor: Colors.primaryBorder,
    alignItems: "center",
    justifyContent: "center",
  },
  brandTitle: {
    fontSize: 18,
    fontWeight: "700",
    color: Colors.textPrimary,
    letterSpacing: -0.3,
  },
  idChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radii.pill,
  },
  idChipText: {
    fontSize: 12,
    fontWeight: "600",
    color: Colors.primary,
  },
  scrollContent: {
    padding: 18,
    paddingBottom: 32,
    gap: 16,
  },
  greetingCard: {
    backgroundColor: Colors.card,
    borderRadius: Radii.xl,
    padding: 18,
    borderWidth: 1,
    borderColor: Colors.border,
    gap: 4,
    ...CardElevation,
  },
  greetingOverline: {
    fontSize: 10,
    fontWeight: "700",
    color: Colors.textMuted,
    letterSpacing: 0.9,
  },
  greetingText: {
    ...Typography.h1,
    fontSize: 22,
    color: Colors.textPrimary,
  },
  userNameHighlight: {
    color: Colors.primary,
  },
  greetingSubtext: {
    ...Typography.caption,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  quickGrid: {
    flexDirection: "row",
    gap: 12,
  },
  quickTile: {
    flex: 1,
    backgroundColor: Colors.card,
    borderRadius: Radii.lg,
    padding: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    gap: 8,
    ...CardElevation,
  },
  quickIconBox: {
    width: 42,
    height: 42,
    borderRadius: Radii.md,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 2,
  },
  quickTitle: {
    fontSize: 15,
    fontWeight: "700",
    color: Colors.textPrimary,
  },
  quickSubtitle: {
    ...Typography.caption,
    color: Colors.textSecondary,
  },
  moduleCard: {
    backgroundColor: Colors.card,
    borderRadius: Radii.xl,
    padding: 18,
    borderWidth: 1,
    borderColor: Colors.border,
    gap: 8,
    ...CardElevation,
  },
  moduleHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  moduleBadge: {
    backgroundColor: Colors.primarySoft,
    borderWidth: 1,
    borderColor: Colors.primaryBorder,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 6,
  },
  moduleBadgeText: {
    color: Colors.primary,
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 0.7,
  },
  moduleTitle: {
    fontSize: 17,
    fontWeight: "700",
    color: Colors.textPrimary,
    marginTop: 2,
  },
  moduleSubtitle: {
    ...Typography.body,
    fontSize: 13,
    color: Colors.textSecondary,
  },
});
