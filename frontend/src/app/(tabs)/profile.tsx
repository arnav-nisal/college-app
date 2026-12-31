import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  FadeOut,
  ReduceMotion,
} from "react-native-reanimated";
import { useAuth } from "../../context/AuthContext";
import {
  CardElevation,
  Colors,
  DASH_COUNT,
  Radii,
  SERIF_FONT,
  Spacing,
} from "../../constants/theme";
import {
  ApiError,
  testPushNotification,
  updateChatPrivacySettings,
} from "../../services/api";
import {
  getPushDiagnostics,
  PushDiagnostics,
  registerForPushNotificationsAsync,
} from "../../services/chatPush";
import {
  SOET_DEPARTMENT,
  SOET_DIVISIONS,
  SOET_SEMESTER_MAP,
  SOET_YEARS,
} from "../../constants/academics";

const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);

const idCardEnter = FadeInDown.duration(300)
  .easing(EASE_OUT)
  .withInitialValues({
    opacity: 0,
    transform: [{ translateY: 8 }],
  })
  .reduceMotion(ReduceMotion.System);

const bannerEnter = FadeIn.duration(200)
  .easing(EASE_OUT)
  .reduceMotion(ReduceMotion.System);

const bannerExit = FadeOut.duration(180)
  .easing(EASE_OUT)
  .reduceMotion(ReduceMotion.System);

const DASH_ITEMS = Array.from({ length: DASH_COUNT }, (_, i) => i);

const triggerSelectionHaptic = () => {
  if (Platform.OS === "web") return;
  Haptics.selectionAsync().catch(() => {});
};

const triggerImpactHaptic = (style: Haptics.ImpactFeedbackStyle) => {
  if (Platform.OS === "web") return;
  Haptics.impactAsync(style).catch(() => {});
};

const triggerNotificationHaptic = (
  type: Haptics.NotificationFeedbackType
) => {
  if (Platform.OS === "web") return;
  Haptics.notificationAsync(type).catch(() => {});
};

const showAlert = (title: string, message: string) => {
  if (Platform.OS === "web") {
    window.alert(`${title}\n\n${message}`);
    return;
  }
  Alert.alert(title, message);
};

type RoleTheme = {
  accent: string;
  headerBg: string;
  headerText: string;
  badgeBg: string;
  badgeText: string;
  soft: string;
  border: string;
  cardTitle: string;
};

const getRoleTheme = (role?: string, isFaculty?: boolean): RoleTheme => {
  switch (role?.toLowerCase()) {
    case "super_admin":
      return {
        accent: Colors.rose,
        headerBg: Colors.rose,
        headerText: Colors.inkOnDark,
        badgeBg: Colors.roseSoft,
        badgeText: Colors.rose,
        soft: Colors.roseSoft,
        border: Colors.roseBorder,
        cardTitle: isFaculty ? "DESPU FACULTY ID CARD" : "DESPU CAMPUS ID CARD",
      };
    case "head":
      return {
        accent: Colors.gold,
        headerBg: Colors.gold,
        headerText: Colors.inkOnDark,
        badgeBg: Colors.goldSoft,
        badgeText: Colors.gold,
        soft: Colors.goldSoft,
        border: Colors.goldBorder,
        cardTitle: "DESPU FACULTY ID CARD",
      };
    case "staff":
      return {
        accent: Colors.faculty,
        headerBg: Colors.faculty,
        headerText: Colors.inkOnDark,
        badgeBg: Colors.facultySoft,
        badgeText: Colors.faculty,
        soft: Colors.facultySoft,
        border: Colors.facultyBorder,
        cardTitle: "DESPU FACULTY ID CARD",
      };
    default:
      if (isFaculty) {
        return {
          accent: Colors.faculty,
          headerBg: Colors.faculty,
          headerText: Colors.inkOnDark,
          badgeBg: Colors.facultySoft,
          badgeText: Colors.faculty,
          soft: Colors.facultySoft,
          border: Colors.facultyBorder,
          cardTitle: "DESPU FACULTY ID CARD",
        };
      }
      return {
        accent: Colors.primary,
        headerBg: Colors.primaryBright,
        headerText: Colors.inkOnAccent,
        badgeBg: Colors.primarySoft,
        badgeText: Colors.primaryDeep,
        soft: Colors.primarySoft,
        border: Colors.primaryBorder,
        cardTitle: "DESPU STUDENT ID CARD",
      };
  }
};

export default function ProfileScreen() {
  const router = useRouter();
  const {
    user,
    updateProfile,
    setHideNotificationPreviewsLocal,
    setSilenceStudentNotificationsLocal,
    signOut,
  } = useAuth();
  const isFaculty = user?.account_type === "faculty";
  const canSilenceStudentAlerts =
    isFaculty ||
    user?.role === "staff" ||
    user?.role === "head" ||
    user?.role === "super_admin";
  const fp = user?.faculty_profile;
  const [isSigningOut, setIsSigningOut] = useState(false);

  // Edit modal state (student + faculty)
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [academicYear, setAcademicYear] = useState(user?.academic_year || "");
  const [semester, setSemester] = useState(user?.semester || "");
  const [division, setDivision] = useState(user?.division || "");
  const [designation, setDesignation] = useState(fp?.designation || "");
  const [school, setSchool] = useState(fp?.school || "");
  const [facultyDepartment, setFacultyDepartment] = useState(
    fp?.department || user?.department || ""
  );
  const [officeLocation, setOfficeLocation] = useState(
    fp?.office_location || ""
  );
  const [bio, setBio] = useState(user?.bio || "");
  const [isSaving, setIsSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [saveBanner, setSaveBanner] = useState<string | null>(null);

  // Notification privacy & quiet hours toggle state
  const [isTogglingQuietHours, setIsTogglingQuietHours] = useState(false);
  const [isTogglingPrivacy, setIsTogglingPrivacy] = useState(false);

  // Push diagnostics & test state
  const [pushDiag, setPushDiag] = useState<PushDiagnostics>(() =>
    getPushDiagnostics()
  );
  const [isTestingPush, setIsTestingPush] = useState(false);

  const extractedPrn =
    user?.college_id || (user?.email ? user.email.split("@")[0] : "");

  useEffect(() => {
    if (!saveBanner) return;
    const timer = setTimeout(() => setSaveBanner(null), 3000);
    return () => clearTimeout(timer);
  }, [saveBanner]);

  const openEditModal = () => {
    triggerImpactHaptic(Haptics.ImpactFeedbackStyle.Light);
    setAcademicYear(user?.academic_year || "");
    setSemester(user?.semester || "");
    setDivision(user?.division || "");
    setDesignation(fp?.designation || "");
    setSchool(fp?.school || "");
    setFacultyDepartment(fp?.department || user?.department || "");
    setOfficeLocation(fp?.office_location || "");
    setBio(user?.bio || "");
    setEditError(null);
    setIsEditOpen(true);
  };

  const handleSelectYear = (yr: string) => {
    triggerSelectionHaptic();
    setAcademicYear(yr);
    if (!SOET_SEMESTER_MAP[yr]?.includes(semester)) {
      setSemester("");
    }
  };

  const availableSemesters = academicYear
    ? SOET_SEMESTER_MAP[academicYear] || []
    : [];
  const isEditValid = isFaculty
    ? Boolean(facultyDepartment.trim())
    : Boolean(academicYear && semester && division);

  const handleSaveProfile = async () => {
    setEditError(null);
    if (!isEditValid) {
      triggerNotificationHaptic(Haptics.NotificationFeedbackType.Error);
      setEditError(
        isFaculty
          ? "Please enter your department."
          : "Please complete Year, Semester, and Division."
      );
      return;
    }

    triggerImpactHaptic(Haptics.ImpactFeedbackStyle.Light);
    setIsSaving(true);
    try {
      if (isFaculty) {
        await updateProfile({
          department: facultyDepartment.trim(),
          designation: designation.trim(),
          school: school.trim(),
          office_location: officeLocation.trim(),
          bio: bio.trim(),
        });
      } else {
        await updateProfile({
          college_id: extractedPrn || undefined,
          department: user?.department || SOET_DEPARTMENT,
          academic_year: academicYear,
          semester,
          division,
          bio: bio.trim(),
        });
      }
      triggerNotificationHaptic(Haptics.NotificationFeedbackType.Success);
      setIsEditOpen(false);
      setSaveBanner("Profile updated");
    } catch (err: unknown) {
      triggerNotificationHaptic(Haptics.NotificationFeedbackType.Error);
      if (err instanceof ApiError) {
        setEditError(err.message);
      } else if (err instanceof Error) {
        setEditError(err.message);
      } else {
        setEditError("Failed to update profile. Please try again.");
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleQuietHours = async (nextValue: boolean) => {
    if (isTogglingQuietHours) return;
    triggerSelectionHaptic();
    setIsTogglingQuietHours(true);
    setSilenceStudentNotificationsLocal(nextValue);
    try {
      const res = await updateChatPrivacySettings({
        silence_student_notifications_after_hours: nextValue,
      });
      setSilenceStudentNotificationsLocal(
        res.silence_student_notifications_after_hours
      );
    } catch (err) {
      triggerNotificationHaptic(Haptics.NotificationFeedbackType.Error);
      setSilenceStudentNotificationsLocal(!nextValue);
      showAlert(
        "Notification Setting Error",
        err instanceof Error
          ? err.message
          : "Failed to update after-hours quiet mode setting."
      );
    } finally {
      setIsTogglingQuietHours(false);
    }
  };

  const handleTestPushNotification = async () => {
    if (isTestingPush) return;
    triggerImpactHaptic(Haptics.ImpactFeedbackStyle.Light);
    setIsTestingPush(true);
    try {
      if (pushDiag.status !== "registered") {
        await registerForPushNotificationsAsync();
        setPushDiag(getPushDiagnostics());
      }
      const res = await testPushNotification();
      setPushDiag(getPushDiagnostics());
      triggerNotificationHaptic(Haptics.NotificationFeedbackType.Success);
      showAlert(
        "Test Notification Sent",
        `Dispatched to ${res.tokens_targeted} registered device(s).`
      );
    } catch (err: unknown) {
      setPushDiag(getPushDiagnostics());
      triggerNotificationHaptic(Haptics.NotificationFeedbackType.Error);
      const msg =
        err instanceof ApiError || err instanceof Error
          ? err.message
          : "Failed to send test notification.";
      showAlert("Push Test Failed", msg);
    } finally {
      setIsTestingPush(false);
    }
  };

  const getPushStatusLabel = (): string => {
    switch (pushDiag.status) {
      case "registered":
        return pushDiag.tokenPreview
          ? `Registered (${pushDiag.tokenPreview})`
          : "Registered";
      case "denied":
        return "Permission Denied";
      case "unavailable":
        return pushDiag.error || "Unavailable on this device";
      case "error":
        return `Error: ${pushDiag.error || "Registration failed"}`;
      default:
        return "Not registered yet";
    }
  };

  const handleSignOut = async () => {
    triggerImpactHaptic(Haptics.ImpactFeedbackStyle.Medium);
    setIsSigningOut(true);
    try {
      await signOut();
    } catch (err) {
      console.warn("Sign out error:", err);
    } finally {
      setIsSigningOut(false);
    }
  };

  const getAccessLevelLabel = (level?: number) => {
    switch (level) {
      case 100:
        return "Level 100: Super Admin";
      case 3:
        return "Level 3: Leadership";
      case 2:
        return "Level 2: HOD";
      case 1:
        return "Level 1: Teaching";
      default:
        return "Level 0: Staff";
    }
  };

  const getFacultyCategoryLabel = (cat?: string) => {
    switch (cat) {
      case "non_teaching":
        return "Non-Teaching Staff";
      case "leadership":
        return "Leadership";
      default:
        return "Teaching Staff";
    }
  };

  const roleTheme = getRoleTheme(user?.role, isFaculty);
  const initials = (user?.full_name || "DP")
    .split(" ")
    .map((n) => n[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <SafeAreaView style={styles.safeArea} edges={["top"]}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Top Header */}
        <View style={styles.header}>
          <View>
            <Text style={styles.headerEyebrow}>Campus Dossier</Text>
            <Text style={styles.headerTitle}>Profile</Text>
          </View>
          <View style={styles.headerRight}>
            <View style={styles.domainBadge}>
              <Ionicons
                name="shield-checkmark"
                size={13}
                color={Colors.emerald}
              />
              <Text style={styles.domainBadgeText}>despu.edu.in</Text>
            </View>
            <Pressable
              style={({ pressed }) => [
                styles.editHeaderButton,
                pressed && styles.pressedScale,
              ]}
              onPress={openEditModal}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Edit profile"
            >
              <Ionicons
                name="create-outline"
                size={15}
                color={Colors.faculty}
              />
              <Text style={styles.editHeaderButtonText}>Edit</Text>
            </Pressable>
          </View>
        </View>

        {/* Save Confirmation Banner */}
        {saveBanner && (
          <Animated.View
            entering={bannerEnter}
            exiting={bannerExit}
            style={styles.successBanner}
          >
            <Ionicons
              name="checkmark-circle"
              size={16}
              color={Colors.emerald}
            />
            <Text style={styles.successBannerText}>{saveBanner}</Text>
          </Animated.View>
        )}

        {/* HERO: Digital Campus ID Card */}
        <Animated.View
          entering={idCardEnter}
          style={[
            styles.identityCard,
            { borderColor: roleTheme.border },
          ]}
        >
          {/* Role Accent Header Strip */}
          <View
            style={[
              styles.cardAccentBar,
              { backgroundColor: roleTheme.headerBg },
            ]}
          >
            <View style={styles.cardAccentLeft}>
              <View
                style={[
                  styles.cardAccentDot,
                  { backgroundColor: roleTheme.headerText },
                ]}
              />
              <Text
                style={[
                  styles.cardAccentTitle,
                  { color: roleTheme.headerText },
                ]}
              >
                {roleTheme.cardTitle}
              </Text>
            </View>

            <View
              style={[
                styles.cardAccentPill,
                isFaculty ||
                user?.role === "head" ||
                user?.role === "super_admin"
                  ? styles.cardAccentPillDark
                  : styles.cardAccentPillAmber,
              ]}
            >
              <Text
                style={[
                  styles.cardAccentPillText,
                  { color: roleTheme.headerText },
                ]}
              >
                {isFaculty
                  ? getFacultyCategoryLabel(fp?.faculty_category)
                  : "ESTD. 1884"}
              </Text>
            </View>
          </View>

          {/* Double-rim inner dossier container */}
          <View style={styles.dossierOuterPad}>
            <View style={styles.dossierFrame}>
              {/* Four L-shaped corner brackets */}
              <View pointerEvents="none" style={styles.cornerTopLeft} />
              <View pointerEvents="none" style={styles.cornerTopRight} />
              <View pointerEvents="none" style={styles.cornerBottomLeft} />
              <View pointerEvents="none" style={styles.cornerBottomRight} />

              {/* Subtle Devanagari / DESPU watermark */}
              <View pointerEvents="none" style={styles.watermarkLayer}>
                <Text style={styles.watermarkDevanagari}>ज्ञानानुसन्धाने</Text>
                <Text style={styles.watermarkLatin}>DESPU</Text>
              </View>

              {/* Identity Top Row */}
              <View style={styles.identityTopRow}>
                {user?.avatar_url ? (
                  <Image
                    source={{ uri: user.avatar_url }}
                    style={[
                      styles.avatarImage,
                      { borderColor: roleTheme.accent },
                    ]}
                  />
                ) : (
                  <View
                    style={[
                      styles.avatarFallback,
                      {
                        backgroundColor: roleTheme.soft,
                        borderColor: roleTheme.accent,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.avatarInitials,
                        { color: roleTheme.badgeText },
                      ]}
                    >
                      {initials}
                    </Text>
                  </View>
                )}

                <View style={styles.identityMeta}>
                  <Text style={styles.fullName} numberOfLines={2}>
                    {user?.full_name || "Campus Member"}
                  </Text>
                  <Text style={styles.emailText} numberOfLines={1} selectable>
                    {user?.email}
                  </Text>
                  <Text style={styles.mottoLine} numberOfLines={1}>
                    Deccan Education Society · Pune
                  </Text>

                  <View style={styles.badgeRow}>
                    {isFaculty ? (
                      <>
                        <View
                          style={[
                            styles.roleBadge,
                            {
                              backgroundColor: roleTheme.badgeBg,
                              borderColor: roleTheme.border,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.roleBadgeText,
                              { color: roleTheme.badgeText },
                            ]}
                          >
                            {getAccessLevelLabel(user?.access_level)}
                          </Text>
                        </View>
                        {user?.access_level === 100 && (
                          <View style={styles.superAdminControlsBadge}>
                            <Ionicons
                              name="shield-checkmark"
                              size={11}
                              color={Colors.rose}
                            />
                            <Text style={styles.superAdminControlsText}>
                              Super Admin Controls
                            </Text>
                          </View>
                        )}
                      </>
                    ) : (
                      <>
                        <View
                          style={[
                            styles.roleBadge,
                            {
                              backgroundColor: roleTheme.badgeBg,
                              borderColor: roleTheme.border,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.roleBadgeText,
                              { color: roleTheme.badgeText },
                            ]}
                          >
                            {(user?.role || "student").toUpperCase()}
                          </Text>
                        </View>
                        {extractedPrn ? (
                          <View style={styles.prnPill}>
                            <Text style={styles.prnPillText} selectable>
                              PRN {extractedPrn}
                            </Text>
                          </View>
                        ) : null}
                      </>
                    )}
                  </View>
                </View>
              </View>

              {/* Signature 9-dash amber rule */}
              <View style={styles.dashRuleRow} accessibilityElementsHidden>
                {DASH_ITEMS.map((idx) => (
                  <View key={idx} style={styles.dashSegment} />
                ))}
              </View>

              {/* Academic / Faculty Details */}
              {isFaculty ? (
                <View style={styles.detailsSection}>
                  <View style={styles.fullRowItem}>
                    <Text style={styles.detailLabel}>DESIGNATION</Text>
                    <Text
                      style={[
                        styles.detailValue,
                        !fp?.designation && styles.detailPlaceholder,
                      ]}
                    >
                      {fp?.designation || "Not set — tap Edit to add"}
                    </Text>
                  </View>

                  <View style={styles.fullRowItem}>
                    <Text style={styles.detailLabel}>DEPARTMENT</Text>
                    <Text style={styles.detailValue}>
                      {fp?.department || user?.department || "Not set"}
                    </Text>
                  </View>

                  <View style={styles.fullRowItem}>
                    <Text style={styles.detailLabel}>SCHOOL</Text>
                    <Text
                      style={[
                        styles.detailValue,
                        !fp?.school && styles.detailPlaceholder,
                      ]}
                    >
                      {fp?.school || "Not set"}
                    </Text>
                  </View>

                  <View style={styles.twoColRow}>
                    <View style={styles.colItem}>
                      <Text style={styles.detailLabel}>OFFICE / CABIN</Text>
                      <Text
                        style={[
                          styles.detailValue,
                          !fp?.office_location && styles.detailPlaceholder,
                        ]}
                      >
                        {fp?.office_location || "Not set"}
                      </Text>
                    </View>

                    <View style={styles.colItem}>
                      <Text style={styles.detailLabel}>EMPLOYEE ID</Text>
                      <Text
                        style={[
                          styles.detailValue,
                          !(fp?.employee_id || user?.college_id) &&
                            styles.detailPlaceholder,
                        ]}
                        selectable
                      >
                        {fp?.employee_id || user?.college_id || "Not assigned"}
                      </Text>
                    </View>
                  </View>
                </View>
              ) : (
                <View style={styles.detailsSection}>
                  <View style={styles.fullRowItem}>
                    <Text style={styles.detailLabel}>ACADEMIC PROGRAM</Text>
                    <Text
                      style={[
                        styles.detailValue,
                        !user?.program && styles.detailPlaceholder,
                      ]}
                    >
                      {user?.program || "Not selected — tap Edit to set"}
                    </Text>
                  </View>

                  <View style={styles.fullRowItem}>
                    <Text style={styles.detailLabel}>
                      SCHOOL / DEPARTMENT
                    </Text>
                    <Text style={styles.detailValue}>
                      {user?.department || SOET_DEPARTMENT}
                    </Text>
                  </View>

                  <View style={styles.twoColRow}>
                    <View style={styles.colItem}>
                      <Text style={styles.detailLabel}>ACADEMIC YEAR</Text>
                      <Text
                        style={[
                          styles.detailValue,
                          !user?.academic_year && styles.detailPlaceholder,
                        ]}
                      >
                        {user?.academic_year || "Not set"}
                      </Text>
                    </View>

                    <View style={styles.colItem}>
                      <Text style={styles.detailLabel}>SEMESTER</Text>
                      <Text
                        style={[
                          styles.detailValue,
                          !user?.semester && styles.detailPlaceholder,
                        ]}
                      >
                        {user?.semester || "Not set"}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.twoColRow}>
                    <View style={styles.colItem}>
                      <Text style={styles.detailLabel}>CLASS DIVISION</Text>
                      <Text
                        style={[
                          styles.detailValue,
                          !user?.division && styles.detailPlaceholder,
                        ]}
                      >
                        {user?.division || "Not set"}
                      </Text>
                    </View>

                    <View style={styles.colItem}>
                      <Text style={styles.detailLabel}>COLLEGE ID / PRN</Text>
                      <Text style={styles.detailValue} selectable>
                        {extractedPrn || "Not assigned"}
                      </Text>
                    </View>
                  </View>
                </View>
              )}

              {/* Bio Section */}
              <Pressable
                style={({ pressed }) => [
                  styles.bioContainer,
                  pressed && styles.bioContainerPressed,
                ]}
                onPress={openEditModal}
                accessibilityRole="button"
                accessibilityLabel="Edit bio"
              >
                <View style={styles.bioHeaderRow}>
                  <Text style={styles.detailLabel}>ABOUT</Text>
                  <Ionicons
                    name="pencil-outline"
                    size={13}
                    color={Colors.textMuted}
                  />
                </View>
                {user?.bio ? (
                  <Text style={styles.bioText}>{user.bio}</Text>
                ) : (
                  <Text style={styles.bioEmptyText}>
                    Add a short bio so peers and faculty know your interests.
                  </Text>
                )}
              </Pressable>

              {/* Subtle dossier colophon */}
              <View style={styles.dossierFooter}>
                <Text style={styles.dossierFooterMotto}>Union is Strength</Text>
                <Text style={styles.dossierFooterMeta}>
                  {user?.is_profile_complete ? "VERIFIED ID" : "DRAFT ID"}
                </Text>
              </View>
            </View>
          </View>
        </Animated.View>

        {/* Campus Preferences */}
        <View style={styles.sectionCard}>
          <Text style={styles.sectionHeader}>Campus Preferences</Text>

          {canSilenceStudentAlerts && (
            <>
              <View style={styles.preferenceRow}>
                <View style={styles.preferenceLeft}>
                  <View style={[styles.prefIconBox, styles.prefIconBoxFaculty]}>
                    <Ionicons
                      name="moon-outline"
                      size={18}
                      color={Colors.faculty}
                    />
                  </View>
                  <View style={styles.prefTextGroup}>
                    <Text style={styles.preferenceTitle}>
                      Silence Student Notifications
                    </Text>
                    <Text style={styles.preferenceSubtitle}>
                      Mute student alerts outside Mon–Fri, 9 AM – 5 PM IST
                    </Text>
                  </View>
                </View>
                <Switch
                  value={Boolean(user?.silence_student_notifications_after_hours)}
                  onValueChange={handleToggleQuietHours}
                  disabled={isTogglingQuietHours}
                  trackColor={{
                    false: Colors.border,
                    true: Colors.faculty,
                  }}
                  thumbColor={Colors.card}
                  ios_backgroundColor={Colors.border}
                  accessibilityLabel="Silence student notifications after hours"
                />
              </View>

              <View style={styles.divider} />
            </>
          )}

          <View style={styles.preferenceRow}>
            <View style={styles.preferenceLeft}>
              <View style={[styles.prefIconBox, styles.prefIconBoxGreen]}>
                <Ionicons
                  name="checkmark-done-circle-outline"
                  size={18}
                  color={Colors.emerald}
                />
              </View>
              <View style={styles.prefTextGroup}>
                <Text style={styles.preferenceTitle}>Onboarding Status</Text>
                <Text style={styles.preferenceSubtitle}>
                  Verified @despu.edu.in academic profile
                </Text>
              </View>
            </View>
            <View style={styles.statusPillActive}>
              <Text style={styles.statusPillTextActive}>
                {user?.is_profile_complete ? "Complete" : "Pending"}
              </Text>
            </View>
          </View>

          <View style={styles.divider} />

          <View style={styles.preferenceRow}>
            <View style={styles.preferenceLeft}>
              <View style={[styles.prefIconBox, styles.prefIconBoxFaculty]}>
                <Ionicons
                  name="eye-off-outline"
                  size={18}
                  color={Colors.faculty}
                />
              </View>
              <View style={styles.prefTextGroup}>
                <Text style={styles.preferenceTitle}>
                  Hide message previews on lock screen
                </Text>
                <Text style={styles.preferenceSubtitle}>
                  Show only sender name in push notifications
                </Text>
              </View>
            </View>
            <Switch
              value={Boolean(user?.hide_notification_previews)}
              onValueChange={async (nextVal) => {
                if (isTogglingPrivacy) return;
                triggerSelectionHaptic();
                setIsTogglingPrivacy(true);
                setHideNotificationPreviewsLocal(nextVal);
                try {
                  const res = await updateChatPrivacySettings({
                    hide_notification_previews: nextVal,
                  });
                  setHideNotificationPreviewsLocal(
                    res.hide_notification_previews
                  );
                } catch (err) {
                  triggerNotificationHaptic(
                    Haptics.NotificationFeedbackType.Error
                  );
                  setHideNotificationPreviewsLocal(!nextVal);
                  showAlert(
                    "Privacy Setting Error",
                    err instanceof Error
                      ? err.message
                      : "Failed to update notification privacy setting."
                  );
                } finally {
                  setIsTogglingPrivacy(false);
                }
              }}
              disabled={isTogglingPrivacy}
              trackColor={{
                false: Colors.border,
                true: Colors.faculty,
              }}
              thumbColor={Colors.card}
              ios_backgroundColor={Colors.border}
            />
          </View>

          <View style={styles.divider} />

          <View style={styles.preferenceRow}>
            <View style={styles.preferenceLeft}>
              <View style={[styles.prefIconBox, styles.prefIconBoxAmber]}>
                <Ionicons
                  name="notifications-outline"
                  size={18}
                  color={Colors.primary}
                />
              </View>
              <View style={styles.prefTextGroup}>
                <Text style={styles.preferenceTitle}>Push Notifications</Text>
                <Text
                  style={styles.preferenceSubtitle}
                  numberOfLines={2}
                  selectable
                >
                  {getPushStatusLabel()}
                </Text>
              </View>
            </View>
            <Pressable
              style={({ pressed }) => [
                styles.testPushButton,
                pressed && styles.pressedScale,
                isTestingPush && styles.disabledOpacity,
              ]}
              onPress={handleTestPushNotification}
              disabled={isTestingPush}
              accessibilityRole="button"
              accessibilityLabel="Test push notification"
            >
              {isTestingPush ? (
                <ActivityIndicator size="small" color={Colors.primaryDeep} />
              ) : (
                <Text style={styles.testPushButtonText}>Test Notification</Text>
              )}
            </Pressable>
          </View>

          {(user?.access_level === 100 || user?.role === "super_admin") && (
            <>
              <View style={styles.divider} />
              <Pressable
                style={({ pressed }) => [
                  styles.preferenceRow,
                  styles.interactiveRow,
                  pressed && styles.interactiveRowPressed,
                ]}
                onPress={() => {
                  triggerImpactHaptic(Haptics.ImpactFeedbackStyle.Light);
                  router.push("/moderation-reports");
                }}
                accessibilityRole="button"
                accessibilityLabel="Open moderation reports"
              >
                <View style={styles.preferenceLeft}>
                  <View style={[styles.prefIconBox, styles.prefIconBoxRose]}>
                    <Ionicons
                      name="shield-half-outline"
                      size={18}
                      color={Colors.rose}
                    />
                  </View>
                  <View style={styles.prefTextGroup}>
                    <Text style={styles.preferenceTitle}>
                      Moderation Reports
                    </Text>
                    <Text style={styles.preferenceSubtitle}>
                      Review safety reports & isolated message snapshots
                    </Text>
                  </View>
                </View>
                <Ionicons
                  name="chevron-forward"
                  size={18}
                  color={Colors.textMuted}
                />
              </Pressable>
            </>
          )}
        </View>

        {/* Sign Out */}
        <View style={styles.signOutSection}>
          <Pressable
            style={({ pressed }) => [
              styles.signOutButton,
              pressed && styles.pressedScale,
              isSigningOut && styles.signOutButtonDisabled,
            ]}
            onPress={handleSignOut}
            disabled={isSigningOut}
            accessibilityRole="button"
            accessibilityLabel="Sign out of DESPU account"
          >
            {isSigningOut ? (
              <ActivityIndicator size="small" color={Colors.danger} />
            ) : (
              <>
                <Ionicons
                  name="log-out-outline"
                  size={19}
                  color={Colors.danger}
                />
                <Text style={styles.signOutText}>
                  Sign Out of DESPU Account
                </Text>
              </>
            )}
          </Pressable>

          <Text style={styles.signOutHint}>
            Signing out clears your local session so you can switch accounts.
          </Text>
        </View>
      </ScrollView>

      {/* Edit Profile Modal */}
      <Modal
        visible={isEditOpen}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setIsEditOpen(false)}
      >
        <SafeAreaView style={styles.modalSafeArea}>
          <KeyboardAvoidingView
            style={styles.modalFlex}
            behavior={Platform.OS === "ios" ? "padding" : "height"}
          >
            {/* Modal Top Bar */}
            <View style={styles.modalHeader}>
              <Pressable
                onPress={() => setIsEditOpen(false)}
                hitSlop={10}
                style={({ pressed }) => [
                  styles.modalCancelBtn,
                  pressed && styles.pressedOpacity,
                ]}
                accessibilityRole="button"
                accessibilityLabel="Cancel editing profile"
              >
                <Text style={styles.modalCancelText}>Cancel</Text>
              </Pressable>
              <Text style={styles.modalTitle}>Edit Academic Profile</Text>
              <Pressable
                onPress={handleSaveProfile}
                disabled={!isEditValid || isSaving}
                hitSlop={10}
                style={({ pressed }) => [
                  styles.modalSaveBtn,
                  (!isEditValid || isSaving) && styles.modalSaveBtnDisabled,
                  pressed &&
                    isEditValid &&
                    !isSaving &&
                    styles.modalSaveBtnPressed,
                ]}
                accessibilityRole="button"
                accessibilityLabel="Save profile changes"
              >
                {isSaving ? (
                  <ActivityIndicator size="small" color={Colors.inkOnDark} />
                ) : (
                  <Text style={styles.modalSaveText}>Save</Text>
                )}
              </Pressable>
            </View>

            <ScrollView
              contentContainerStyle={styles.modalScroll}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              {editError && (
                <Animated.View
                  entering={bannerEnter}
                  exiting={bannerExit}
                  style={styles.errorBanner}
                >
                  <Ionicons
                    name="alert-circle"
                    size={18}
                    color={Colors.danger}
                  />
                  <Text style={styles.errorText} selectable>
                    {editError}
                  </Text>
                </Animated.View>
              )}

              {isFaculty ? (
                <>
                  <View style={styles.fieldGroup}>
                    <Text style={styles.fieldLabel}>Designation</Text>
                    <TextInput
                      style={styles.input}
                      placeholder="e.g. Assistant Professor"
                      placeholderTextColor={Colors.textMuted}
                      value={designation}
                      onChangeText={setDesignation}
                      maxLength={128}
                    />
                  </View>

                  <View style={styles.fieldGroup}>
                    <Text style={styles.fieldLabel}>Department</Text>
                    <TextInput
                      style={styles.input}
                      placeholder="e.g. Computer Science & Engineering"
                      placeholderTextColor={Colors.textMuted}
                      value={facultyDepartment}
                      onChangeText={setFacultyDepartment}
                      maxLength={128}
                    />
                  </View>

                  <View style={styles.fieldGroup}>
                    <Text style={styles.fieldLabel}>School</Text>
                    <TextInput
                      style={styles.input}
                      placeholder="e.g. School of Engineering & Technology"
                      placeholderTextColor={Colors.textMuted}
                      value={school}
                      onChangeText={setSchool}
                      maxLength={128}
                    />
                  </View>

                  <View style={styles.fieldGroup}>
                    <Text style={styles.fieldLabel}>
                      Office / Cabin Location
                    </Text>
                    <TextInput
                      style={styles.input}
                      placeholder="e.g. SOET Block B, Room 304"
                      placeholderTextColor={Colors.textMuted}
                      value={officeLocation}
                      onChangeText={setOfficeLocation}
                      maxLength={128}
                    />
                  </View>
                </>
              ) : (
                <>
                  {/* Locked Academic Program */}
                  {user?.program ? (
                    <View style={styles.fieldGroup}>
                      <Text style={styles.fieldLabel}>
                        SOET Academic Program
                      </Text>
                      <View style={styles.lockedProgramBox}>
                        <Text style={styles.lockedProgramText}>
                          {user.program}
                        </Text>
                        <Ionicons
                          name="lock-closed-outline"
                          size={16}
                          color={Colors.textMuted}
                        />
                      </View>
                    </View>
                  ) : null}

                  {/* Academic Year */}
                  <View style={styles.fieldGroup}>
                    <Text style={styles.fieldLabel}>Academic Year</Text>
                    <View style={styles.chipGrid}>
                      {SOET_YEARS.map((yr) => {
                        const selected = academicYear === yr;
                        return (
                          <Pressable
                            key={yr}
                            style={({ pressed }) => [
                              styles.gridChip,
                              selected && styles.optionCardSelected,
                              pressed && styles.pressedScale,
                            ]}
                            onPress={() => handleSelectYear(yr)}
                          >
                            <Text
                              style={[
                                styles.chipLabel,
                                selected && styles.optionTextSelected,
                              ]}
                            >
                              {yr}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>

                  {/* Current Semester */}
                  <View style={styles.fieldGroup}>
                    <Text style={styles.fieldLabel}>Current Semester</Text>
                    {availableSemesters.length > 0 ? (
                      <View style={styles.chipGrid}>
                        {availableSemesters.map((sem) => {
                          const selected = semester === sem;
                          return (
                            <Pressable
                              key={sem}
                              style={({ pressed }) => [
                                styles.gridChip,
                                selected && styles.optionCardSelected,
                                pressed && styles.pressedScale,
                              ]}
                              onPress={() => {
                                triggerSelectionHaptic();
                                setSemester(sem);
                              }}
                            >
                              <Text
                                style={[
                                  styles.chipLabel,
                                  selected && styles.optionTextSelected,
                                ]}
                              >
                                {sem}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    ) : (
                      <View style={styles.awaitingBox}>
                        <Ionicons
                          name="information-circle-outline"
                          size={16}
                          color={Colors.textMuted}
                        />
                        <Text style={styles.awaitingText}>
                          Select an academic year above to choose your semester.
                        </Text>
                      </View>
                    )}
                  </View>

                  {/* Class Division */}
                  <View style={styles.fieldGroup}>
                    <Text style={styles.fieldLabel}>Class Division</Text>
                    <View style={styles.divisionRow}>
                      {SOET_DIVISIONS.map((div) => {
                        const selected = division === div;
                        return (
                          <Pressable
                            key={div}
                            style={({ pressed }) => [
                              styles.divisionChip,
                              selected && styles.optionCardSelected,
                              pressed && styles.pressedScale,
                            ]}
                            onPress={() => {
                              triggerSelectionHaptic();
                              setDivision(div);
                            }}
                          >
                            <Text
                              style={[
                                styles.chipLabel,
                                selected && styles.optionTextSelected,
                              ]}
                            >
                              {div}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                </>
              )}

              {/* Bio */}
              <View style={styles.fieldGroup}>
                <View style={styles.labelRow}>
                  <Text style={styles.fieldLabel}>Bio (Optional)</Text>
                  <Text style={styles.charCount}>{bio.length}/280</Text>
                </View>
                <TextInput
                  style={[styles.input, styles.multilineInput]}
                  placeholder="Introduce yourself to peers and professors..."
                  placeholderTextColor={Colors.textMuted}
                  value={bio}
                  onChangeText={setBio}
                  multiline
                  numberOfLines={3}
                  maxLength={280}
                />
              </View>
            </ScrollView>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: Colors.bg,
  },
  scrollContent: {
    padding: 18,
    paddingBottom: 36,
    gap: Spacing.lg,
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-end",
    paddingVertical: 4,
  },
  headerEyebrow: {
    fontFamily: SERIF_FONT,
    fontStyle: "italic",
    fontSize: 12,
    color: Colors.textMuted,
    marginBottom: 1,
  },
  headerTitle: {
    fontSize: 26,
    fontWeight: "800",
    color: Colors.textPrimary,
    letterSpacing: -0.5,
  },
  headerRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    paddingBottom: 2,
  },
  domainBadge: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: Colors.emeraldSoft,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radii.pill,
    borderCurve: "continuous",
    gap: 5,
    borderWidth: 1,
    borderColor: Colors.emeraldBorder,
  },
  domainBadgeText: {
    fontSize: 11,
    fontWeight: "600",
    color: Colors.emerald,
  },
  editHeaderButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radii.pill,
    borderCurve: "continuous",
  },
  editHeaderButtonText: {
    fontSize: 12,
    fontWeight: "700",
    color: Colors.faculty,
  },
  pressedScale: {
    transform: [{ scale: 0.98 }],
    opacity: 0.88,
  },
  pressedOpacity: {
    opacity: 0.65,
  },
  disabledOpacity: {
    opacity: 0.6,
  },
  successBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    backgroundColor: Colors.emeraldSoft,
    borderWidth: 1,
    borderColor: Colors.emeraldBorder,
    borderRadius: Radii.md,
    borderCurve: "continuous",
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  successBannerText: {
    fontSize: 13,
    fontWeight: "600",
    color: Colors.emerald,
  },

  // HERO Digital ID Card
  identityCard: {
    backgroundColor: Colors.card,
    borderRadius: Radii.xl,
    borderCurve: "continuous",
    borderWidth: 1,
    borderColor: Colors.border,
    overflow: "hidden",
    ...CardElevation,
  },
  cardAccentBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  cardAccentLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  cardAccentDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  cardAccentTitle: {
    fontSize: 10.5,
    fontWeight: "800",
    letterSpacing: 1.1,
  },
  cardAccentPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderCurve: "continuous",
    borderWidth: 1,
  },
  cardAccentPillDark: {
    backgroundColor: "rgba(251, 247, 240, 0.14)",
    borderColor: "rgba(251, 247, 240, 0.28)",
  },
  cardAccentPillAmber: {
    backgroundColor: "rgba(59, 22, 10, 0.08)",
    borderColor: "rgba(59, 22, 10, 0.20)",
  },
  cardAccentPillText: {
    fontSize: 9.5,
    fontWeight: "700",
    letterSpacing: 0.7,
  },
  dossierOuterPad: {
    padding: 10,
  },
  dossierFrame: {
    position: "relative",
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
    borderRadius: Radii.md,
    borderCurve: "continuous",
    paddingHorizontal: 15,
    paddingTop: 16,
    paddingBottom: 14,
    overflow: "hidden",
  },
  cornerTopLeft: {
    position: "absolute",
    top: 6,
    left: 6,
    width: 11,
    height: 11,
    borderTopWidth: 1.5,
    borderLeftWidth: 1.5,
    borderColor: Colors.bracket,
  },
  cornerTopRight: {
    position: "absolute",
    top: 6,
    right: 6,
    width: 11,
    height: 11,
    borderTopWidth: 1.5,
    borderRightWidth: 1.5,
    borderColor: Colors.bracket,
  },
  cornerBottomLeft: {
    position: "absolute",
    bottom: 6,
    left: 6,
    width: 11,
    height: 11,
    borderBottomWidth: 1.5,
    borderLeftWidth: 1.5,
    borderColor: Colors.bracket,
  },
  cornerBottomRight: {
    position: "absolute",
    bottom: 6,
    right: 6,
    width: 11,
    height: 11,
    borderBottomWidth: 1.5,
    borderRightWidth: 1.5,
    borderColor: Colors.bracket,
  },
  watermarkLayer: {
    position: "absolute",
    top: 8,
    right: 12,
    alignItems: "flex-end",
    opacity: 0.45,
  },
  watermarkDevanagari: {
    fontSize: 22,
    fontWeight: "700",
    color: Colors.watermark,
    letterSpacing: 0.6,
  },
  watermarkLatin: {
    fontFamily: SERIF_FONT,
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 2.6,
    color: Colors.watermark,
    marginTop: -2,
  },
  identityTopRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    marginTop: 2,
  },
  avatarImage: {
    width: 68,
    height: 68,
    borderRadius: 34,
    borderWidth: 2,
    borderColor: Colors.primary,
  },
  avatarFallback: {
    width: 68,
    height: 68,
    borderRadius: 34,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: Colors.primary,
  },
  avatarInitials: {
    fontSize: 22,
    fontWeight: "800",
  },
  identityMeta: {
    flex: 1,
  },
  fullName: {
    fontSize: 19,
    fontWeight: "800",
    color: Colors.textPrimary,
    letterSpacing: -0.3,
  },
  emailText: {
    fontSize: 12,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  mottoLine: {
    fontFamily: SERIF_FONT,
    fontStyle: "italic",
    fontSize: 11,
    color: Colors.textMuted,
    marginTop: 2,
  },
  badgeRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
    marginTop: 8,
  },
  roleBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderCurve: "continuous",
    borderWidth: 1,
  },
  roleBadgeText: {
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 0.4,
  },
  superAdminControlsBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: Colors.roseSoft,
    borderWidth: 1,
    borderColor: Colors.roseBorder,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderCurve: "continuous",
  },
  superAdminControlsText: {
    fontSize: 10,
    fontWeight: "700",
    color: Colors.rose,
  },
  prnPill: {
    backgroundColor: Colors.cardMuted,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderCurve: "continuous",
  },
  prnPillText: {
    fontSize: 10.5,
    fontWeight: "700",
    color: Colors.textSecondary,
    letterSpacing: 0.2,
  },
  dashRuleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginVertical: 15,
    paddingHorizontal: 2,
  },
  dashSegment: {
    flex: 1,
    height: 1.5,
    marginHorizontal: 3,
    borderRadius: 1,
    backgroundColor: Colors.dashAmber,
    opacity: 0.55,
  },
  detailsSection: {
    gap: 13,
  },
  fullRowItem: {
    width: "100%",
  },
  twoColRow: {
    flexDirection: "row",
    gap: Spacing.md,
  },
  colItem: {
    flex: 1,
  },
  detailLabel: {
    fontSize: 10,
    color: Colors.textMuted,
    fontWeight: "700",
    letterSpacing: 0.8,
  },
  detailValue: {
    fontSize: 14,
    fontWeight: "600",
    color: Colors.textPrimary,
    marginTop: 3,
    lineHeight: 19,
  },
  detailPlaceholder: {
    color: Colors.textMuted,
    fontWeight: "500",
    fontStyle: "italic",
  },
  bioContainer: {
    borderTopWidth: 1,
    borderTopColor: Colors.borderSubtle,
    paddingTop: 12,
    marginTop: 14,
    borderRadius: Radii.sm,
    borderCurve: "continuous",
  },
  bioContainerPressed: {
    backgroundColor: Colors.cardHover,
    opacity: 0.85,
  },
  bioHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  bioText: {
    fontSize: 13,
    color: Colors.textSecondary,
    lineHeight: 19,
    marginTop: 4,
  },
  bioEmptyText: {
    fontSize: 13,
    color: Colors.textMuted,
    fontStyle: "italic",
    lineHeight: 19,
    marginTop: 4,
  },
  dossierFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: Colors.borderSubtle,
  },
  dossierFooterMotto: {
    fontFamily: SERIF_FONT,
    fontStyle: "italic",
    fontSize: 11,
    color: Colors.textMuted,
  },
  dossierFooterMeta: {
    fontSize: 9.5,
    fontWeight: "700",
    letterSpacing: 1.2,
    color: Colors.textMuted,
  },

  // Settings / Preferences Card
  sectionCard: {
    backgroundColor: Colors.card,
    borderRadius: Radii.xl,
    borderCurve: "continuous",
    padding: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    ...CardElevation,
  },
  sectionHeader: {
    fontSize: 13,
    fontWeight: "800",
    color: Colors.textSecondary,
    textTransform: "uppercase",
    letterSpacing: 0.8,
    marginBottom: 14,
  },
  preferenceRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  interactiveRow: {
    borderRadius: Radii.md,
    borderCurve: "continuous",
    marginHorizontal: -6,
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  interactiveRowPressed: {
    backgroundColor: Colors.cardHover,
  },
  preferenceLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.md,
    flex: 1,
    marginRight: Spacing.md,
  },
  prefIconBox: {
    width: 36,
    height: 36,
    borderRadius: Radii.sm,
    borderCurve: "continuous",
    backgroundColor: Colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  prefIconBoxAmber: {
    backgroundColor: Colors.primarySoft,
  },
  prefIconBoxFaculty: {
    backgroundColor: Colors.facultySoft,
  },
  prefIconBoxGreen: {
    backgroundColor: Colors.emeraldSoft,
  },
  prefIconBoxRose: {
    backgroundColor: Colors.roseSoft,
  },
  prefTextGroup: {
    flex: 1,
  },
  preferenceTitle: {
    fontSize: 14,
    fontWeight: "600",
    color: Colors.textPrimary,
  },
  preferenceSubtitle: {
    fontSize: 12,
    color: Colors.textMuted,
    marginTop: 2,
    lineHeight: 16,
  },
  divider: {
    height: 1,
    backgroundColor: Colors.borderSubtle,
    marginVertical: 14,
  },
  statusPillActive: {
    backgroundColor: Colors.emeraldSoft,
    borderWidth: 1,
    borderColor: Colors.emeraldBorder,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radii.sm,
    borderCurve: "continuous",
  },
  statusPillTextActive: {
    fontSize: 11,
    color: Colors.emerald,
    fontWeight: "700",
  },
  testPushButton: {
    backgroundColor: Colors.primarySoft,
    borderWidth: 1,
    borderColor: Colors.primaryBorder,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: Radii.sm,
    borderCurve: "continuous",
    minWidth: 112,
    alignItems: "center",
  },
  testPushButtonText: {
    fontSize: 11,
    fontWeight: "700",
    color: Colors.primaryDeep,
  },

  // Sign Out
  signOutSection: {
    marginTop: 4,
    alignItems: "center",
    gap: Spacing.sm,
  },
  signOutButton: {
    width: "100%",
    height: 48,
    borderRadius: Radii.md,
    borderCurve: "continuous",
    backgroundColor: Colors.dangerSoft,
    borderWidth: 1,
    borderColor: Colors.dangerBorder,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.sm,
  },
  signOutButtonDisabled: {
    opacity: 0.6,
  },
  signOutText: {
    fontSize: 14,
    fontWeight: "700",
    color: Colors.danger,
  },
  signOutHint: {
    fontSize: 11.5,
    color: Colors.textMuted,
    textAlign: "center",
    lineHeight: 16,
    paddingHorizontal: 16,
  },

  // Modal Styles (Warm Parchment Sheet)
  modalSafeArea: {
    flex: 1,
    backgroundColor: Colors.card,
  },
  modalFlex: {
    flex: 1,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: Colors.borderSubtle,
    backgroundColor: Colors.bgElevated,
  },
  modalCancelBtn: {
    paddingVertical: 4,
    paddingRight: 8,
  },
  modalCancelText: {
    fontSize: 15,
    color: Colors.textSecondary,
    fontWeight: "500",
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: "700",
    color: Colors.textPrimary,
  },
  modalSaveBtn: {
    backgroundColor: Colors.faculty,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: Radii.sm,
    borderCurve: "continuous",
    minWidth: 66,
    alignItems: "center",
  },
  modalSaveBtnPressed: {
    backgroundColor: Colors.espressoPressed,
    transform: [{ scale: 0.98 }],
  },
  modalSaveBtnDisabled: {
    opacity: 0.45,
  },
  modalSaveText: {
    fontSize: 13,
    fontWeight: "700",
    color: Colors.inkOnDark,
  },
  modalScroll: {
    padding: 18,
    paddingBottom: 40,
    gap: 20,
    backgroundColor: Colors.card,
  },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    backgroundColor: Colors.dangerSoft,
    borderWidth: 1,
    borderColor: Colors.dangerBorder,
    borderRadius: Radii.md,
    borderCurve: "continuous",
    padding: 12,
  },
  errorText: {
    flex: 1,
    fontSize: 13,
    color: Colors.danger,
  },
  fieldGroup: {
    gap: 10,
  },
  labelRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: "700",
    color: Colors.textPrimary,
  },
  charCount: {
    fontSize: 11,
    color: Colors.textMuted,
  },
  lockedProgramBox: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: Colors.cardMuted,
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
    borderRadius: Radii.md,
    borderCurve: "continuous",
    paddingHorizontal: 14,
    paddingVertical: 13,
    gap: Spacing.md,
  },
  lockedProgramText: {
    flex: 1,
    fontSize: 14,
    fontWeight: "500",
    color: Colors.textSecondary,
  },
  optionCardSelected: {
    backgroundColor: Colors.primarySoft,
    borderColor: Colors.primary,
  },
  optionTextSelected: {
    color: Colors.primaryDeep,
    fontWeight: "700",
  },
  chipGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: Spacing.sm,
  },
  gridChip: {
    width: "48.5%",
    backgroundColor: Colors.cardMuted,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radii.md,
    borderCurve: "continuous",
    paddingVertical: 12,
    alignItems: "center",
  },
  chipLabel: {
    fontSize: 13,
    fontWeight: "500",
    color: Colors.textSecondary,
  },
  divisionRow: {
    flexDirection: "row",
    gap: Spacing.sm,
  },
  divisionChip: {
    flex: 1,
    backgroundColor: Colors.cardMuted,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radii.md,
    borderCurve: "continuous",
    paddingVertical: 12,
    alignItems: "center",
  },
  awaitingBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    backgroundColor: Colors.cardMuted,
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
    borderRadius: Radii.md,
    borderCurve: "continuous",
    padding: 12,
  },
  awaitingText: {
    flex: 1,
    fontSize: 12,
    color: Colors.textMuted,
  },
  input: {
    backgroundColor: Colors.cardMuted,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radii.md,
    borderCurve: "continuous",
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
    color: Colors.textPrimary,
  },
  multilineInput: {
    minHeight: 88,
    textAlignVertical: "top",
  },
});
