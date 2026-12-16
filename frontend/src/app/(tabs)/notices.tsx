import React from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { FadeInView, ScalePressable } from "../../components/Motion";
import { CardElevation, Colors, Radii, Typography } from "../../constants/theme";

export default function NoticesScreen() {
  const router = useRouter();

  return (
    <SafeAreaView style={styles.safeArea}>
      {/* Top Header */}
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Official Circulars</Text>
        <Text style={styles.headerSubtitle}>
          Verified notices and university broadcasts
        </Text>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <FadeInView index={0} style={styles.moduleCard}>
          <View style={styles.moduleHeader}>
            <View style={styles.iconCircle}>
              <Ionicons
                name="megaphone-outline"
                size={28}
                color={Colors.gold}
              />
            </View>
            <View style={styles.badge}>
              <Text style={styles.badgeText}>UPCOMING MODULE</Text>
            </View>
          </View>

          <Text style={styles.moduleTitle}>Official Notices Portal</Text>
          <Text style={styles.moduleSubtitle}>
            Signed departmental circulars, academic calendars, and urgent
            campus-wide bulletins will be published here directly by HODs,
            Deans, and administration.
          </Text>

          <View style={styles.infoRow}>
            <Ionicons
              name="checkmark-circle-outline"
              size={16}
              color={Colors.emerald}
            />
            <Text style={styles.infoText}>
              Targeted by school, department, and semester
            </Text>
          </View>
        </FadeInView>

        <FadeInView index={1}>
          <ScalePressable
            haptic
            style={styles.ctaCard}
            onPress={() => router.push("/(tabs)/messages")}
          >
            <View style={styles.ctaIcon}>
              <Ionicons name="chatbubbles" size={20} color={Colors.primary} />
            </View>
            <View style={styles.ctaTextGroup}>
              <Text style={styles.ctaTitle}>Open Broadcast Channels</Text>
              <Text style={styles.ctaSubtitle}>
                Live official announcements are active today in Messages
              </Text>
            </View>
            <Ionicons
              name="chevron-forward"
              size={18}
              color={Colors.textMuted}
            />
          </ScalePressable>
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
    transform: [{ scale: 0.99 }],
  },
  header: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 12,
    backgroundColor: Colors.bgElevated,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  headerTitle: {
    fontSize: 22,
    fontWeight: "700",
    color: Colors.textPrimary,
  },
  headerSubtitle: {
    fontSize: 12,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  scrollContent: {
    padding: 18,
    gap: 14,
  },
  moduleCard: {
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radii.xl,
    padding: 20,
    gap: 12,
    ...CardElevation,
  },
  moduleHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  iconCircle: {
    width: 56,
    height: 56,
    borderRadius: 18,
    backgroundColor: Colors.goldSoft,
    borderWidth: 1,
    borderColor: Colors.goldBorder,
    alignItems: "center",
    justifyContent: "center",
  },
  badge: {
    backgroundColor: Colors.goldSoft,
    borderWidth: 1,
    borderColor: Colors.goldBorder,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  badgeText: {
    color: Colors.goldLight,
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 0.8,
  },
  moduleTitle: {
    fontSize: 18,
    fontWeight: "700",
    color: Colors.textPrimary,
  },
  moduleSubtitle: {
    ...Typography.body,
    fontSize: 13,
    color: Colors.textSecondary,
  },
  infoRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: Colors.borderSubtle,
  },
  infoText: {
    fontSize: 12,
    color: Colors.textSecondary,
  },
  ctaCard: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radii.lg,
    padding: 16,
    gap: 12,
    ...CardElevation,
  },
  ctaIcon: {
    width: 42,
    height: 42,
    borderRadius: Radii.md,
    backgroundColor: Colors.primarySoft,
    borderWidth: 1,
    borderColor: Colors.primaryBorder,
    alignItems: "center",
    justifyContent: "center",
  },
  ctaTextGroup: {
    flex: 1,
  },
  ctaTitle: {
    fontSize: 14,
    fontWeight: "700",
    color: Colors.textPrimary,
  },
  ctaSubtitle: {
    fontSize: 12,
    color: Colors.textSecondary,
    marginTop: 2,
  },
});
