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
import { useAuth } from "../../context/AuthContext";
import { CardElevation, Colors, Radii } from "../../constants/theme";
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

export default function ProfileScreen() {
  const router = useRouter();
  const {
    user,
    updateProfile,
    setHideNotificationPreviewsLocal,
    signOut,
  } = useAuth();
  const isFaculty = user?.account_type === "faculty";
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

  // Direct messaging toggle state
  const [isTogglingDm, setIsTogglingDm] = useState(false);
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
      setEditError(
        isFaculty
          ? "Please enter your department."
          : "Please complete Year, Semester, and Division."
      );
      return;
    }

    setIsSaving(true);
    try {
      if (isFaculty) {
        await updateProfile({
          department: facultyDepartment.trim(),
          designation: designation.trim() || null,
          school: school.trim() || null,
          office_location: officeLocation.trim() || null,
          bio: bio.trim() || null,
        });
      } else {
        await updateProfile({
          college_id: extractedPrn || undefined,
          department: user?.department || SOET_DEPARTMENT,
          academic_year: academicYear,
          semester,
          division,
          bio: bio.trim() || null,
        });
      }
      setIsEditOpen(false);
      setSaveBanner("Profile updated");
    } catch (err: unknown) {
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

  const handleToggleDm = async (nextValue: boolean) => {
    if (isTogglingDm) return;
    setIsTogglingDm(true);
    try {
      await updateProfile({
        ...(isFaculty ? {} : { college_id: extractedPrn || undefined }),
        department: user?.department || SOET_DEPARTMENT,
        dm_enabled: nextValue,
      });
    } catch (err: unknown) {
      console.warn("Failed to toggle DM preference:", err);
    } finally {
      setIsTogglingDm(false);
    }
  };

  const handleTestPushNotification = async () => {
    if (isTestingPush) return;
    setIsTestingPush(true);
    try {
      if (pushDiag.status !== "registered") {
        await registerForPushNotificationsAsync();
        setPushDiag(getPushDiagnostics());
      }
      const res = await testPushNotification();
      setPushDiag(getPushDiagnostics());
      Alert.alert(
        "Test Notification Sent",
        `Dispatched to ${res.tokens_targeted} registered device(s).`
      );
    } catch (err: unknown) {
      setPushDiag(getPushDiagnostics());
      const msg =
        err instanceof ApiError || err instanceof Error
          ? err.message
          : "Failed to send test notification.";
      Alert.alert("Push Test Failed", msg);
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
    setIsSigningOut(true);
    try {
      await signOut();
    } catch (err) {
      console.warn("Sign out error:", err);
    } finally {
      setIsSigningOut(false);
    }
  };

  const getRoleColor = (role?: string) => {
    switch (role?.toLowerCase()) {
      case "super_admin":
        return "#F43F5E";
      case "head":
        return "#A855F7";
      case "staff":
        return "#10B981";
      default:
        return "#38BDF8";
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

  const roleColor = getRoleColor(user?.role);
  const initials = (user?.full_name || "DP")
    .split(" ")
    .map((n) => n[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Top Header */}
        <View style={styles.header}>
          <Text style={styles.headerTitle}>Profile</Text>
          <View style={styles.headerRight}>
            <View style={styles.domainBadge}>
              <Ionicons name="shield-checkmark" size={13} color="#10B981" />
              <Text style={styles.domainBadgeText}>despu.edu.in</Text>
            </View>
            <Pressable
              style={({ pressed }) => [
                styles.editHeaderButton,
                pressed && styles.pressedScale,
              ]}
              onPress={openEditModal}
              hitSlop={8}
            >
              <Ionicons name="create-outline" size={16} color="#38BDF8" />
              <Text style={styles.editHeaderButtonText}>Edit</Text>
            </Pressable>
          </View>
        </View>

        {/* Save Confirmation Banner */}
        {saveBanner && (
          <View style={styles.successBanner}>
            <Ionicons name="checkmark-circle" size={16} color="#10B981" />
            <Text style={styles.successBannerText}>{saveBanner}</Text>
          </View>
        )}

        {/* Digital Campus ID Card */}
        <View
          style={[
            styles.identityCard,
            isFaculty && styles.facultyIdentityCard,
          ]}
        >
          {isFaculty && (
            <View style={styles.facultyCardHeader}>
              <Text style={styles.facultyCardHeaderText}>
                DESPU FACULTY ID CARD
              </Text>
              <View style={styles.facultyCategoryBadge}>
                <Text style={styles.facultyCategoryBadgeText}>
                  {getFacultyCategoryLabel(fp?.faculty_category)}
                </Text>
              </View>
            </View>
          )}

          <View style={styles.identityTopRow}>
            {user?.avatar_url ? (
              <Image
                source={{ uri: user.avatar_url }}
                style={[
                  styles.avatarImage,
                  isFaculty && { borderColor: roleColor },
                ]}
              />
            ) : (
              <View
                style={[
                  styles.avatarFallback,
                  { backgroundColor: `${roleColor}20` },
                  isFaculty && { borderColor: roleColor },
                ]}
              >
                <Text style={[styles.avatarInitials, { color: roleColor }]}>
                  {initials}
                </Text>
              </View>
            )}

            <View style={styles.identityMeta}>
              <Text style={styles.fullName} numberOfLines={2}>
                {user?.full_name || "Campus Member"}
              </Text>
              <Text style={styles.emailText} numberOfLines={1}>
                {user?.email}
              </Text>
              <View style={styles.badgeRow}>
                {isFaculty ? (
                  <>
                    <View
                      style={[
                        styles.roleBadge,
                        {
                          backgroundColor: `${roleColor}18`,
                          borderColor: `${roleColor}40`,
                        },
                      ]}
                    >
                      <Text style={[styles.roleBadgeText, { color: roleColor }]}>
                        {getAccessLevelLabel(user?.access_level)}
                      </Text>
                    </View>
                    {user?.access_level === 100 && (
                      <View style={styles.superAdminControlsBadge}>
                        <Ionicons
                          name="shield-checkmark"
                          size={11}
                          color="#F43F5E"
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
                          backgroundColor: `${roleColor}18`,
                          borderColor: `${roleColor}40`,
                        },
                      ]}
                    >
                      <Text style={[styles.roleBadgeText, { color: roleColor }]}>
                        {(user?.role || "student").toUpperCase()}
                      </Text>
                    </View>
                    {extractedPrn ? (
                      <View style={styles.prnPill}>
                        <Text style={styles.prnPillText}>PRN {extractedPrn}</Text>
                      </View>
                    ) : null}
                  </>
                )}
              </View>
            </View>
          </View>

          {/* Academic / Faculty Details */}
          {isFaculty ? (
            <View style={styles.detailsSection}>
              <View style={styles.fullRowItem}>
                <Text style={styles.detailLabel}>Designation</Text>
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
                <Text style={styles.detailLabel}>Department</Text>
                <Text style={styles.detailValue}>
                  {fp?.department || user?.department || "Not set"}
                </Text>
              </View>

              <View style={styles.fullRowItem}>
                <Text style={styles.detailLabel}>School</Text>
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
                  <Text style={styles.detailLabel}>Office / Cabin</Text>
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
                  <Text style={styles.detailLabel}>Employee ID</Text>
                  <Text
                    style={[
                      styles.detailValue,
                      !(fp?.employee_id || user?.college_id) &&
                        styles.detailPlaceholder,
                    ]}
                  >
                    {fp?.employee_id || user?.college_id || "Not assigned"}
                  </Text>
                </View>
              </View>
            </View>
          ) : (
            <View style={styles.detailsSection}>
              <View style={styles.fullRowItem}>
                <Text style={styles.detailLabel}>Academic Program</Text>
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
                <Text style={styles.detailLabel}>School / Department</Text>
                <Text style={styles.detailValue}>
                  {user?.department || SOET_DEPARTMENT}
                </Text>
              </View>

              <View style={styles.twoColRow}>
                <View style={styles.colItem}>
                  <Text style={styles.detailLabel}>Academic Year</Text>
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
                  <Text style={styles.detailLabel}>Semester</Text>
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
                  <Text style={styles.detailLabel}>Class Division</Text>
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
                  <Text style={styles.detailLabel}>College ID / PRN</Text>
                  <Text style={styles.detailValue}>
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
              pressed && { opacity: 0.75 },
            ]}
            onPress={openEditModal}
          >
            <View style={styles.bioHeaderRow}>
              <Text style={styles.detailLabel}>About</Text>
              <Ionicons name="pencil-outline" size={13} color="#64748B" />
            </View>
            {user?.bio ? (
              <Text style={styles.bioText}>{user.bio}</Text>
            ) : (
              <Text style={styles.bioEmptyText}>
                Add a short bio so peers and faculty know your interests.
              </Text>
            )}
          </Pressable>
        </View>

        {/* Campus Preferences */}
        <View style={styles.sectionCard}>
          <Text style={styles.sectionHeader}>Campus Preferences</Text>

          <View style={styles.preferenceRow}>
            <View style={styles.preferenceLeft}>
              <View style={styles.prefIconBox}>
                <Ionicons name="chatbubbles-outline" size={18} color="#38BDF8" />
              </View>
              <View style={styles.prefTextGroup}>
                <Text style={styles.preferenceTitle}>Direct Messaging</Text>
                <Text style={styles.preferenceSubtitle}>
                  Allow messages from campus peers & faculty
                </Text>
              </View>
            </View>
            <Switch
              value={Boolean(user?.dm_enabled)}
              onValueChange={handleToggleDm}
              disabled={isTogglingDm}
              trackColor={{ false: "#1E293B", true: "rgba(56, 189, 248, 0.4)" }}
              thumbColor={user?.dm_enabled ? "#38BDF8" : "#64748B"}
            />
          </View>

          <View style={styles.divider} />

          <View style={styles.preferenceRow}>
            <View style={styles.preferenceLeft}>
              <View style={[styles.prefIconBox, styles.prefIconBoxGreen]}>
                <Ionicons
                  name="checkmark-done-circle-outline"
                  size={18}
                  color="#10B981"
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
              <View style={styles.prefIconBox}>
                <Ionicons name="eye-off-outline" size={18} color="#38BDF8" />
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
                  setHideNotificationPreviewsLocal(!nextVal);
                  Alert.alert(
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
              trackColor={{ false: "#1E293B", true: "rgba(56, 189, 248, 0.4)" }}
              thumbColor={
                user?.hide_notification_previews ? "#38BDF8" : "#64748B"
              }
            />
          </View>

          <View style={styles.divider} />

          <View style={styles.preferenceRow}>
            <View style={styles.preferenceLeft}>
              <View style={styles.prefIconBox}>
                <Ionicons
                  name="notifications-outline"
                  size={18}
                  color="#38BDF8"
                />
              </View>
              <View style={styles.prefTextGroup}>
                <Text style={styles.preferenceTitle}>Push Notifications</Text>
                <Text style={styles.preferenceSubtitle} numberOfLines={2}>
                  {getPushStatusLabel()}
                </Text>
              </View>
            </View>
            <Pressable
              style={({ pressed }) => [
                styles.testPushButton,
                pressed && styles.pressedScale,
                isTestingPush && { opacity: 0.6 },
              ]}
              onPress={handleTestPushNotification}
              disabled={isTestingPush}
            >
              {isTestingPush ? (
                <ActivityIndicator size="small" color="#38BDF8" />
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
                  pressed && { opacity: 0.8 },
                ]}
                onPress={() => router.push("/moderation-reports")}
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
          >
            {isSigningOut ? (
              <ActivityIndicator size="small" color="#EF4444" />
            ) : (
              <>
                <Ionicons name="log-out-outline" size={19} color="#EF4444" />
                <Text style={styles.signOutText}>Sign Out of DESPU Account</Text>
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
                style={styles.modalCancelBtn}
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
                  pressed && styles.pressedScale,
                ]}
              >
                {isSaving ? (
                  <ActivityIndicator size="small" color="#0A0F1D" />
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
                <View style={styles.errorBanner}>
                  <Ionicons name="alert-circle" size={18} color="#EF4444" />
                  <Text style={styles.errorText}>{editError}</Text>
                </View>
              )}

              {isFaculty ? (
                <>
                  <View style={styles.fieldGroup}>
                    <Text style={styles.fieldLabel}>Designation</Text>
                    <TextInput
                      style={styles.input}
                      placeholder="e.g. Assistant Professor"
                      placeholderTextColor="#64748B"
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
                      placeholderTextColor="#64748B"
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
                      placeholderTextColor="#64748B"
                      value={school}
                      onChangeText={setSchool}
                      maxLength={128}
                    />
                  </View>

                  <View style={styles.fieldGroup}>
                    <Text style={styles.fieldLabel}>Office / Cabin Location</Text>
                    <TextInput
                      style={styles.input}
                      placeholder="e.g. SOET Block B, Room 304"
                      placeholderTextColor="#64748B"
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
                      <Text style={styles.fieldLabel}>SOET Academic Program</Text>
                      <View style={styles.lockedProgramBox}>
                        <Text style={styles.lockedProgramText}>{user.program}</Text>
                        <Ionicons name="lock-closed-outline" size={16} color="#64748B" />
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
                            style={[
                              styles.gridChip,
                              selected && styles.optionCardSelected,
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
                              style={[
                                styles.gridChip,
                                selected && styles.optionCardSelected,
                              ]}
                              onPress={() => setSemester(sem)}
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
                          color="#64748B"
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
                            style={[
                              styles.divisionChip,
                              selected && styles.optionCardSelected,
                            ]}
                            onPress={() => setDivision(div)}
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
                  placeholderTextColor="#64748B"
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
    gap: 16,
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 4,
  },
  headerTitle: {
    fontSize: 24,
    fontWeight: "700",
    color: "#F8FAFC",
    letterSpacing: -0.3,
  },
  headerRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  domainBadge: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "rgba(16, 185, 129, 0.12)",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
    gap: 5,
    borderWidth: 1,
    borderColor: "rgba(16, 185, 129, 0.25)",
  },
  domainBadgeText: {
    fontSize: 11,
    fontWeight: "600",
    color: "#10B981",
  },
  editHeaderButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "rgba(56, 189, 248, 0.12)",
    borderWidth: 1,
    borderColor: "rgba(56, 189, 248, 0.3)",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
  },
  editHeaderButtonText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#38BDF8",
  },
  pressedScale: {
    transform: [{ scale: 0.98 }],
    opacity: 0.85,
  },
  successBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "rgba(16, 185, 129, 0.12)",
    borderWidth: 1,
    borderColor: "rgba(16, 185, 129, 0.3)",
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  successBannerText: {
    fontSize: 13,
    fontWeight: "600",
    color: "#10B981",
  },
  identityCard: {
    backgroundColor: Colors.card,
    borderRadius: Radii.xl,
    padding: 18,
    borderWidth: 1,
    borderColor: Colors.border,
    ...CardElevation,
  },
  facultyIdentityCard: {
    borderColor: Colors.goldBorder,
  },
  facultyCardHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 14,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: Colors.borderSubtle,
  },
  facultyCardHeaderText: {
    fontSize: 11,
    fontWeight: "800",
    color: Colors.goldLight,
    letterSpacing: 0.9,
  },
  facultyCategoryBadge: {
    backgroundColor: Colors.goldSoft,
    borderWidth: 1,
    borderColor: Colors.goldBorder,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  facultyCategoryBadgeText: {
    fontSize: 10,
    fontWeight: "700",
    color: Colors.goldLight,
  },
  superAdminControlsBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "rgba(244, 63, 94, 0.14)",
    borderWidth: 1,
    borderColor: "rgba(244, 63, 94, 0.35)",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  superAdminControlsText: {
    fontSize: 10,
    fontWeight: "700",
    color: "#F43F5E",
  },
  identityTopRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    marginBottom: 18,
  },
  avatarImage: {
    width: 68,
    height: 68,
    borderRadius: 34,
    borderWidth: 2,
    borderColor: "#38BDF8",
  },
  avatarFallback: {
    width: 68,
    height: 68,
    borderRadius: 34,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: "#38BDF8",
  },
  avatarInitials: {
    fontSize: 22,
    fontWeight: "700",
  },
  identityMeta: {
    flex: 1,
  },
  fullName: {
    fontSize: 19,
    fontWeight: "700",
    color: "#F8FAFC",
    letterSpacing: -0.2,
  },
  emailText: {
    fontSize: 12,
    color: "#94A3B8",
    marginTop: 2,
  },
  badgeRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 8,
  },
  roleBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
  },
  roleBadgeText: {
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 0.4,
  },
  prnPill: {
    backgroundColor: "#1E293B",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  prnPillText: {
    fontSize: 11,
    fontWeight: "600",
    color: "#CBD5E1",
  },
  detailsSection: {
    borderTopWidth: 1,
    borderTopColor: "#1E293B",
    paddingTop: 16,
    gap: 14,
  },
  fullRowItem: {
    width: "100%",
  },
  twoColRow: {
    flexDirection: "row",
    gap: 12,
  },
  colItem: {
    flex: 1,
  },
  detailLabel: {
    fontSize: 11,
    color: "#64748B",
    fontWeight: "500",
  },
  detailValue: {
    fontSize: 14,
    fontWeight: "600",
    color: "#F1F5F9",
    marginTop: 3,
    lineHeight: 19,
  },
  detailPlaceholder: {
    color: "#64748B",
    fontWeight: "500",
  },
  bioContainer: {
    borderTopWidth: 1,
    borderTopColor: "#1E293B",
    paddingTop: 14,
    marginTop: 16,
  },
  bioHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  bioText: {
    fontSize: 13,
    color: "#CBD5E1",
    lineHeight: 19,
    marginTop: 4,
  },
  bioEmptyText: {
    fontSize: 13,
    color: "#64748B",
    lineHeight: 19,
    marginTop: 4,
  },
  sectionCard: {
    backgroundColor: "#111827",
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: "#1E293B",
  },
  sectionHeader: {
    fontSize: 14,
    fontWeight: "700",
    color: "#F8FAFC",
    marginBottom: 14,
  },
  preferenceRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  preferenceLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    flex: 1,
    marginRight: 12,
  },
  prefIconBox: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: "rgba(56, 189, 248, 0.1)",
    alignItems: "center",
    justifyContent: "center",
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
    color: "#F1F5F9",
  },
  preferenceSubtitle: {
    fontSize: 12,
    color: "#64748B",
    marginTop: 2,
  },
  divider: {
    height: 1,
    backgroundColor: "#1E293B",
    marginVertical: 14,
  },
  statusPillActive: {
    backgroundColor: "rgba(16, 185, 129, 0.15)",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  statusPillTextActive: {
    fontSize: 11,
    color: "#10B981",
    fontWeight: "600",
  },
  testPushButton: {
    backgroundColor: "rgba(56, 189, 248, 0.12)",
    borderWidth: 1,
    borderColor: "rgba(56, 189, 248, 0.35)",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    minWidth: 108,
    alignItems: "center",
  },
  testPushButtonText: {
    fontSize: 11,
    fontWeight: "600",
    color: "#38BDF8",
  },
  signOutSection: {
    marginTop: 4,
    alignItems: "center",
    gap: 8,
  },
  signOutButton: {
    width: "100%",
    height: 48,
    borderRadius: 14,
    backgroundColor: "rgba(239, 68, 68, 0.1)",
    borderWidth: 1,
    borderColor: "rgba(239, 68, 68, 0.3)",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  signOutButtonDisabled: {
    opacity: 0.6,
  },
  signOutText: {
    fontSize: 14,
    fontWeight: "600",
    color: "#EF4444",
  },
  signOutHint: {
    fontSize: 11,
    color: "#64748B",
    textAlign: "center",
    lineHeight: 16,
    paddingHorizontal: 16,
  },
  // Modal Styles
  modalSafeArea: {
    flex: 1,
    backgroundColor: "#0A0F1D",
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
    borderBottomColor: "#1E293B",
  },
  modalCancelBtn: {
    paddingVertical: 4,
    paddingRight: 8,
  },
  modalCancelText: {
    fontSize: 15,
    color: "#94A3B8",
    fontWeight: "500",
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: "700",
    color: "#F8FAFC",
  },
  modalSaveBtn: {
    backgroundColor: "#38BDF8",
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 10,
    minWidth: 64,
    alignItems: "center",
  },
  modalSaveBtnDisabled: {
    opacity: 0.45,
  },
  modalSaveText: {
    fontSize: 13,
    fontWeight: "700",
    color: "#0A0F1D",
  },
  modalScroll: {
    padding: 18,
    paddingBottom: 40,
    gap: 20,
  },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "rgba(239, 68, 68, 0.12)",
    borderWidth: 1,
    borderColor: "rgba(239, 68, 68, 0.35)",
    borderRadius: 12,
    padding: 12,
  },
  errorText: {
    flex: 1,
    fontSize: 13,
    color: "#FCA5A5",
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
    fontWeight: "600",
    color: "#CBD5E1",
  },
  charCount: {
    fontSize: 11,
    color: "#64748B",
  },
  lockedProgramBox: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#111827",
    borderWidth: 1,
    borderColor: "#1E293B",
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 13,
    gap: 12,
    opacity: 0.85,
  },
  lockedProgramText: {
    flex: 1,
    fontSize: 14,
    fontWeight: "500",
    color: "#94A3B8",
  },
  optionCardSelected: {
    backgroundColor: "rgba(56, 189, 248, 0.1)",
    borderColor: "#38BDF8",
  },
  optionTextSelected: {
    color: "#38BDF8",
    fontWeight: "600",
  },
  chipGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  gridChip: {
    width: "48.5%",
    backgroundColor: "#111827",
    borderWidth: 1,
    borderColor: "#1E293B",
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: "center",
  },
  chipLabel: {
    fontSize: 13,
    fontWeight: "500",
    color: "#CBD5E1",
  },
  divisionRow: {
    flexDirection: "row",
    gap: 8,
  },
  divisionChip: {
    flex: 1,
    backgroundColor: "#111827",
    borderWidth: 1,
    borderColor: "#1E293B",
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: "center",
  },
  awaitingBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#111827",
    borderWidth: 1,
    borderColor: "#1E293B",
    borderRadius: 12,
    padding: 12,
  },
  awaitingText: {
    flex: 1,
    fontSize: 12,
    color: "#64748B",
  },
  input: {
    backgroundColor: "#111827",
    borderWidth: 1,
    borderColor: "#1E293B",
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
    color: "#F8FAFC",
  },
  multilineInput: {
    minHeight: 88,
    textAlignVertical: "top",
  },
});
