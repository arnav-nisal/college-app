import React from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { FadeInView, ScalePressable } from "../components/Motion";
import { CardElevation, Colors, Radii, Typography } from "../constants/theme";

export default function RoleSelectScreen() {
  const router = useRouter();

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView
        contentContainerStyle={styles.container}
        showsVerticalScrollIndicator={false}
      >
        {/* Top Navigation */}
        <View style={styles.navRow}>
          <Pressable
            style={({ pressed }) => [
              styles.backButton,
              pressed && styles.pressed,
            ]}
            onPress={() => router.back()}
            hitSlop={8}
          >
            <Ionicons name="arrow-back" size={20} color={Colors.textPrimary} />
          </Pressable>
          <Text style={styles.navTitle}>Select Your Portal</Text>
          <View style={{ width: 38 }} />
        </View>

        {/* Content Header */}
        <FadeInView index={0} style={styles.header}>
          <Text style={styles.heading}>Choose Your Role</Text>
          <Text style={styles.subheading}>
            Sign in through your dedicated DESPU portal for tailored campus
            permissions and digital ID verification.
          </Text>
        </FadeInView>

        {/* Role Cards */}
        <View style={styles.cardsContainer}>
          {/* Student Portal Card */}
          <FadeInView index={1}>
            <ScalePressable
              haptic
              style={styles.card}
              onPress={() => router.push("/login")}
            >
              <View style={styles.cardTopRow}>
                <View style={styles.cardIconBox}>
                  <Ionicons
                    name="school-outline"
                    size={28}
                    color={Colors.primary}
                  />
                </View>
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>STUDENT PORTAL</Text>
                </View>
                <Ionicons
                  name="chevron-forward"
                  size={20}
                  color={Colors.textMuted}
                />
              </View>

              <Text style={styles.cardTitle}>Student Portal</Text>
              <Text style={styles.cardDescription}>
                For enrolled DESPU students. Access class broadcasts, encrypted
                DMs, schedules, and your Digital Student ID.
              </Text>

              <View style={styles.emailHintBox}>
                <Ionicons
                  name="mail-outline"
                  size={14}
                  color={Colors.primary}
                />
                <Text style={styles.emailHintText}>PRN@despu.edu.in</Text>
              </View>
            </ScalePressable>
          </FadeInView>

          {/* Faculty & Staff Portal Card */}
          <FadeInView index={2}>
            <ScalePressable
              haptic
              style={[styles.card, styles.facultyCard]}
              onPress={() => router.push("/faculty-login")}
            >
              <View style={styles.cardTopRow}>
                <View style={[styles.cardIconBox, styles.facultyIconBox]}>
                  <Ionicons
                    name="briefcase-outline"
                    size={28}
                    color={Colors.faculty}
                  />
                </View>
                <View style={[styles.badge, styles.facultyBadge]}>
                  <Text style={[styles.badgeText, styles.facultyBadgeText]}>
                    FACULTY & STAFF
                  </Text>
                </View>
                <Ionicons
                  name="chevron-forward"
                  size={20}
                  color={Colors.textMuted}
                />
              </View>

              <Text style={styles.cardTitle}>Faculty & Staff Portal</Text>
              <Text style={styles.cardDescription}>
                Teaching, Non-Teaching, HODs, Deans, and Leadership. Manage
                broadcasts, student DM privacy, and campus operations.
              </Text>

              <View style={[styles.emailHintBox, styles.facultyEmailHintBox]}>
                <Ionicons
                  name="mail-outline"
                  size={14}
                  color={Colors.facultyLight}
                />
                <Text
                  style={[styles.emailHintText, styles.facultyEmailHintText]}
                >
                  fname.lname@despu.edu.in
                </Text>
              </View>
            </ScalePressable>
          </FadeInView>
        </View>

        {/* Bottom Note */}
        <View style={styles.footer}>
          <Ionicons
            name="shield-checkmark-outline"
            size={15}
            color={Colors.textMuted}
          />
          <Text style={styles.footerText}>
            Both portals enforce verified @despu.edu.in Google authentication.
          </Text>
        </View>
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
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 24,
    justifyContent: "space-between",
    maxWidth: 520,
    width: "100%",
    alignSelf: "center",
    gap: 20,
  },
  navRow: {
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
  navTitle: {
    fontSize: 15,
    fontWeight: "600",
    color: Colors.textSecondary,
  },
  header: {
    marginTop: 4,
  },
  heading: {
    ...Typography.h1,
    fontSize: 28,
    color: Colors.textPrimary,
  },
  subheading: {
    ...Typography.body,
    color: Colors.textSecondary,
    marginTop: 8,
  },
  cardsContainer: {
    gap: 16,
  },
  card: {
    backgroundColor: Colors.card,
    borderRadius: Radii.xl,
    padding: 20,
    borderWidth: 1,
    borderColor: Colors.border,
    gap: 12,
    ...CardElevation,
  },
  facultyCard: {
    borderColor: "rgba(168, 85, 247, 0.28)",
  },
  studentCardPressed: {
    borderColor: Colors.primary,
    transform: [{ scale: 0.99 }],
  },
  facultyCardPressed: {
    borderColor: Colors.faculty,
    transform: [{ scale: 0.99 }],
  },
  cardTopRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  cardIconBox: {
    width: 52,
    height: 52,
    borderRadius: Radii.md,
    backgroundColor: Colors.primarySoft,
    borderWidth: 1,
    borderColor: Colors.primaryBorder,
    alignItems: "center",
    justifyContent: "center",
  },
  facultyIconBox: {
    backgroundColor: Colors.facultySoft,
    borderColor: Colors.facultyBorder,
  },
  badge: {
    flex: 1,
    alignSelf: "center",
    alignItems: "flex-start",
  },
  badgeText: {
    fontSize: 10,
    fontWeight: "700",
    color: Colors.primary,
    letterSpacing: 0.8,
    backgroundColor: Colors.primarySoft,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 6,
    overflow: "hidden",
  },
  facultyBadge: {},
  facultyBadgeText: {
    color: Colors.facultyLight,
    backgroundColor: Colors.facultySoft,
  },
  cardTitle: {
    fontSize: 18,
    fontWeight: "700",
    color: Colors.textPrimary,
  },
  cardDescription: {
    ...Typography.caption,
    color: Colors.textSecondary,
    lineHeight: 18,
  },
  emailHintBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: Colors.cardMuted,
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: Radii.sm,
    alignSelf: "flex-start",
  },
  facultyEmailHintBox: {
    borderColor: "rgba(168, 85, 247, 0.22)",
  },
  emailHintText: {
    fontSize: 12,
    fontWeight: "600",
    color: Colors.primary,
  },
  facultyEmailHintText: {
    color: Colors.facultyLight,
  },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 12,
  },
  footerText: {
    fontSize: 11,
    color: Colors.textMuted,
    textAlign: "center",
  },
});
