import React, { ComponentRef, useRef, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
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
import * as Haptics from "expo-haptics";
import { Feather, Ionicons } from "@expo/vector-icons";
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  FadeOutUp,
  ReduceMotion,
} from "react-native-reanimated";
import { useAuth } from "../context/AuthContext";
import { ApiError } from "../services/api";
import { FacultyCategory } from "../types/auth";
import {
  CardElevation,
  Colors,
  Radii,
  SERIF_FONT,
  Spacing,
} from "../constants/theme";
import {
  SOET_DEPARTMENT,
  SOET_DIVISIONS,
  SOET_PROGRAMS,
  SOET_SEMESTER_MAP,
  SOET_YEARS,
} from "../constants/academics";

const FACULTY_CATEGORIES: { value: FacultyCategory; label: string }[] = [
  { value: "teaching", label: "Teaching Staff" },
  { value: "non_teaching", label: "Non-Teaching Staff" },
  { value: "leadership", label: "Leadership" },
];

const REQUESTED_LEVELS: { value: number; label: string }[] = [
  { value: 0, label: "0: Basic Staff" },
  { value: 1, label: "1: Teaching Staff" },
  { value: 2, label: "2: HOD" },
  { value: 3, label: "3: Leadership" },
];

const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);

const fadeEnter = (delay: number, duration = 300) =>
  FadeIn.delay(delay)
    .duration(duration)
    .easing(EASE_OUT)
    .reduceMotion(ReduceMotion.System);

const riseEnter = (delay: number, duration = 340, offsetY = 10) =>
  FadeInDown.delay(delay)
    .duration(duration)
    .easing(EASE_OUT)
    .withInitialValues({
      opacity: 0,
      transform: [{ translateY: offsetY }],
    })
    .reduceMotion(ReduceMotion.System);

const errorEnter = FadeInDown.duration(220)
  .easing(EASE_OUT)
  .withInitialValues({
    opacity: 0,
    transform: [{ translateY: -6 }],
  })
  .reduceMotion(ReduceMotion.System);

const errorExit = FadeOutUp.duration(180)
  .easing(EASE_OUT)
  .reduceMotion(ReduceMotion.System);

const semesterRevealEnter = FadeInDown.duration(240)
  .easing(EASE_OUT)
  .withInitialValues({
    opacity: 0,
    transform: [{ translateY: 6 }],
  })
  .reduceMotion(ReduceMotion.System);

const triggerSelectionHaptic = () => {
  if (Platform.OS !== "web") {
    Haptics.selectionAsync().catch(() => {});
  }
};

const triggerLightHaptic = () => {
  if (Platform.OS !== "web") {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  }
};

const triggerErrorHaptic = () => {
  if (Platform.OS !== "web") {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(
      () => {}
    );
  }
};

const triggerSuccessHaptic = () => {
  if (Platform.OS !== "web") {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
      () => {}
    );
  }
};

export default function OnboardingScreen() {
  const { user, updateProfile, signOut } = useAuth();
  const isFaculty = user?.account_type === "faculty";
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);

  const extractedPrn =
    user?.college_id || (user?.email ? user.email.split("@")[0] : "");

  // Student fields
  const [program, setProgram] = useState<string>("");
  const [academicYear, setAcademicYear] = useState<string>("");
  const [semester, setSemester] = useState<string>("");
  const [division, setDivision] = useState<string>("");
  const [bio, setBio] = useState<string>("");

  // Faculty fields
  const [facultyCategory, setFacultyCategory] =
    useState<FacultyCategory>("teaching");
  const [designation, setDesignation] = useState<string>("");
  const [school, setSchool] = useState<string>(SOET_DEPARTMENT);
  const [department, setDepartment] = useState<string>("");
  const [employeeId, setEmployeeId] = useState<string>("");
  const [officeLocation, setOfficeLocation] = useState<string>("");
  const [requestedLevel, setRequestedLevel] = useState<number>(1);
  const [silenceAfterHours, setSilenceAfterHours] = useState<boolean>(
    user?.silence_student_notifications_after_hours ?? false
  );

  const [focusedField, setFocusedField] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const availableSemesters = academicYear
    ? SOET_SEMESTER_MAP[academicYear] || []
    : [];

  const showError = (message: string) => {
    triggerErrorHaptic();
    setErrorMessage(message);
    scrollRef.current?.scrollTo({ y: 0, animated: true });
  };

  const handleSelectYear = (yr: string) => {
    triggerSelectionHaptic();
    setAcademicYear(yr);
    if (!SOET_SEMESTER_MAP[yr]?.includes(semester)) {
      setSemester("");
    }
  };

  const totalRequired = isFaculty ? 3 : 4;
  const completedCount = isFaculty
    ? [
        Boolean(facultyCategory),
        Boolean(designation.trim()),
        Boolean(department.trim()),
      ].filter(Boolean).length
    : [
        Boolean(program),
        Boolean(academicYear),
        Boolean(semester),
        Boolean(division),
      ].filter(Boolean).length;

  const isFormValid = isFaculty
    ? Boolean(facultyCategory && designation.trim() && department.trim())
    : Boolean(program && academicYear && semester && division);

  const inputStyle = (field: string, multiline = false) => [
    styles.input,
    multiline && styles.multilineInput,
    focusedField === field &&
      (isFaculty ? styles.inputFocusedFaculty : styles.inputFocusedStudent),
  ];

  const handleSubmit = async () => {
    triggerLightHaptic();
    setErrorMessage(null);

    if (isFaculty) {
      if (!designation.trim()) {
        showError("Please enter your designation.");
        return;
      }
      if (!department.trim()) {
        showError("Please enter your department.");
        return;
      }

      setIsSubmitting(true);
      try {
        await updateProfile({
          faculty_category: facultyCategory,
          designation: designation.trim(),
          school: school.trim() || undefined,
          department: department.trim(),
          employee_id: employeeId.trim() || undefined,
          office_location: officeLocation.trim() || undefined,
          requested_level: requestedLevel,
          bio: bio.trim() || undefined,
          silence_student_notifications_after_hours: silenceAfterHours,
        });
        triggerSuccessHaptic();
      } catch (err: unknown) {
        if (err instanceof ApiError) {
          showError(err.message);
          return;
        }
        showError(
          err instanceof Error
            ? err.message
            : "Failed to complete faculty onboarding. Please try again."
        );
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    if (!program) {
      showError("Please select your academic program.");
      return;
    }
    if (!academicYear) {
      showError("Please select your academic year.");
      return;
    }
    if (!semester) {
      showError("Please select your current semester.");
      return;
    }
    if (!division) {
      showError("Please select your class division.");
      return;
    }

    setIsSubmitting(true);
    try {
      await updateProfile({
        college_id: extractedPrn || undefined,
        program,
        department: SOET_DEPARTMENT,
        academic_year: academicYear,
        semester,
        division,
        bio: bio.trim() || undefined,
      });
      triggerSuccessHaptic();
      // Route gate in _layout automatically transitions to /(tabs)
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        if (err.status === 409) {
          showError(
            "This College ID / PRN is already registered to another account. Please contact campus admin."
          );
          return;
        }
        showError(err.message);
        return;
      }
      const msg =
        err instanceof Error
          ? err.message
          : "Failed to complete onboarding. Please try again.";
      showError(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={["top", "bottom"]}>
      <KeyboardAvoidingView
        style={styles.keyboardContainer}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {/* Editorial Framed Hero Header */}
          <Animated.View
            entering={fadeEnter(0, 320)}
            style={styles.heroFrame}
          >
            {/* L-Shaped Corner Brackets */}
            <View pointerEvents="none" style={styles.cornerTopLeft} />
            <View pointerEvents="none" style={styles.cornerTopRight} />
            <View pointerEvents="none" style={styles.cornerBottomLeft} />
            <View pointerEvents="none" style={styles.cornerBottomRight} />

            {/* Watermark Metadata Row */}
            <View style={styles.metaRow}>
              <Text style={styles.metaCaps}>UNION IS STRENGTH</Text>
              <Text style={styles.devanagariMark}>ज्ञानानुसन्धाने</Text>
            </View>

            {/* Centered Hero Identity */}
            <View style={styles.header}>
              <View
                style={[
                  styles.iconTile,
                  isFaculty ? styles.facultyIconTile : styles.studentIconTile,
                ]}
              >
                {isFaculty ? (
                  <Feather
                    name="briefcase"
                    size={22}
                    color={Colors.primaryBright}
                  />
                ) : (
                  <Ionicons
                    name="sparkles"
                    size={24}
                    color={Colors.primary}
                  />
                )}
              </View>

              <Text style={styles.eyebrow}>
                {isFaculty
                  ? "Verify your faculty credentials"
                  : "Set up your academic profile"}
              </Text>

              <View style={styles.titleRow}>
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  style={styles.title}
                >
                  {isFaculty
                    ? "Faculty & Staff Setup"
                    : "Student Academic Setup"}
                </Text>
                <View style={styles.headingAccentSquare} />
              </View>

              <Text style={styles.subtitle}>
                {isFaculty
                  ? "Complete your campus office details and student messaging preferences for DES Pune University."
                  : "Verify your credentials and select your academic division for DES Pune University."}
              </Text>

              {/* Verified Google Name Chip + Progress Pill */}
              <View style={styles.headerChipsRow}>
                <View style={styles.googleNameChip}>
                  <Ionicons
                    name="logo-google"
                    size={12}
                    color={Colors.emerald}
                  />
                  <Text style={styles.googleNameChipText} numberOfLines={1}>
                    {user?.full_name || "DESPU Member"}
                  </Text>
                </View>
                <View
                  style={[
                    styles.progressPill,
                    isFaculty && styles.facultyProgressPill,
                  ]}
                >
                  <Text
                    style={[
                      styles.progressPillText,
                      isFaculty && styles.facultyProgressPillText,
                    ]}
                  >
                    {completedCount}/{totalRequired} required
                  </Text>
                </View>
              </View>

              {/* Segmented Completion Indicator */}
              <View
                style={styles.progressSegmentsRow}
                accessibilityLabel={`${completedCount} of ${totalRequired} required fields completed`}
              >
                {Array.from({ length: totalRequired }).map((_, idx) => {
                  const filled = idx < completedCount;
                  return (
                    <View
                      key={idx}
                      style={[
                        styles.progressSegment,
                        filled &&
                          (isFaculty
                            ? styles.progressSegmentFaculty
                            : styles.progressSegmentStudent),
                      ]}
                    />
                  );
                })}
              </View>
            </View>
          </Animated.View>

          {/* Error Banner */}
          {errorMessage && (
            <Animated.View
              entering={errorEnter}
              exiting={errorExit}
              style={styles.errorBanner}
              accessibilityRole="alert"
            >
              <Ionicons
                name="alert-circle"
                size={18}
                color={Colors.danger}
              />
              <Text selectable style={styles.errorText}>
                {errorMessage}
              </Text>
              <Pressable
                onPress={() => setErrorMessage(null)}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Dismiss error"
                style={({ pressed }) => [
                  styles.closeErrorButton,
                  pressed && styles.pressedFade,
                ]}
              >
                <Ionicons name="close" size={16} color={Colors.textMuted} />
              </Pressable>
            </Animated.View>
          )}

          {/* Verified Identity Card */}
          <Animated.View
            entering={riseEnter(60, 320, 8)}
            style={styles.verifiedCard}
          >
            <View style={styles.verifiedTopRow}>
              <View style={styles.verifiedBadge}>
                <Ionicons
                  name="shield-checkmark"
                  size={13}
                  color={Colors.emerald}
                />
                <Text style={styles.verifiedBadgeText}>
                  {isFaculty ? "Verified Faculty" : "Verified PRN"}
                </Text>
              </View>
              <Text style={styles.lockNotice}>Bound to @despu.edu.in</Text>
            </View>

            <View style={styles.identityRow}>
              <View
                style={[
                  styles.identityIconBox,
                  isFaculty
                    ? styles.identityIconBoxFaculty
                    : styles.identityIconBoxStudent,
                ]}
              >
                <Ionicons
                  name={isFaculty ? "person-outline" : "id-card-outline"}
                  size={22}
                  color={isFaculty ? Colors.inkOnDark : Colors.primary}
                />
              </View>
              <View style={styles.identityTextGroup}>
                <Text style={styles.identityLabel}>
                  {isFaculty
                    ? "Full Name (from Google)"
                    : "Permanent Registration Number"}
                </Text>
                <Text selectable style={styles.identityValue}>
                  {isFaculty
                    ? user?.full_name || "Faculty Member"
                    : extractedPrn || "Auto-Parsed PRN"}
                </Text>
              </View>
            </View>

            <View style={styles.identityMetaRow}>
              <Text style={styles.identityMetaName} numberOfLines={1}>
                {isFaculty ? "Faculty & Staff" : user?.full_name}
              </Text>
              <Text style={styles.identityMetaDot}> • </Text>
              <Text
                selectable
                style={styles.identityMetaEmail}
                numberOfLines={1}
              >
                {user?.email}
              </Text>
            </View>
          </Animated.View>

          {/* Dynamic Role-Specific Form */}
          {isFaculty ? (
            <Animated.View
              entering={riseEnter(110, 360, 10)}
              style={styles.form}
            >
              {/* Role & Department Card */}
              <View style={styles.sectionCard}>
                {/* Staff Category */}
                <View style={styles.fieldGroup}>
                  <View style={styles.labelRow}>
                    <Text style={styles.fieldLabel}>Staff Category</Text>
                    <Text style={styles.requiredStarFaculty}>*</Text>
                  </View>
                  <View style={styles.categoryWrapRow}>
                    {FACULTY_CATEGORIES.map((cat) => {
                      const selected = facultyCategory === cat.value;
                      return (
                        <Pressable
                          key={cat.value}
                          accessibilityRole="button"
                          accessibilityState={{ selected }}
                          style={({ pressed }) => [
                            styles.categoryChip,
                            selected && styles.facultyChipSelected,
                            pressed && styles.chipPressed,
                          ]}
                          onPress={() => {
                            triggerSelectionHaptic();
                            setFacultyCategory(cat.value);
                          }}
                        >
                          <Text
                            style={[
                              styles.chipLabel,
                              selected && styles.facultyTextSelected,
                            ]}
                            numberOfLines={1}
                          >
                            {cat.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                <View style={styles.sectionDivider} />

                {/* Designation */}
                <View style={styles.fieldGroup}>
                  <View style={styles.labelRow}>
                    <Text style={styles.fieldLabel}>Designation</Text>
                    <Text style={styles.requiredStarFaculty}>*</Text>
                  </View>
                  <TextInput
                    style={inputStyle("designation")}
                    placeholder="e.g. Assistant Professor, HOD, Dean, Lab Assistant"
                    placeholderTextColor={Colors.textMuted}
                    value={designation}
                    onChangeText={setDesignation}
                    onFocus={() => setFocusedField("designation")}
                    onBlur={() => setFocusedField(null)}
                    maxLength={128}
                  />
                </View>

                {/* School */}
                <View style={styles.fieldGroup}>
                  <Text style={styles.fieldLabel}>School</Text>
                  <TextInput
                    style={inputStyle("school")}
                    placeholder="e.g. School of Engineering & Technology"
                    placeholderTextColor={Colors.textMuted}
                    value={school}
                    onChangeText={setSchool}
                    onFocus={() => setFocusedField("school")}
                    onBlur={() => setFocusedField(null)}
                    maxLength={128}
                  />
                </View>

                {/* Department */}
                <View style={styles.fieldGroup}>
                  <View style={styles.labelRow}>
                    <Text style={styles.fieldLabel}>Department</Text>
                    <Text style={styles.requiredStarFaculty}>*</Text>
                  </View>
                  <TextInput
                    style={inputStyle("department")}
                    placeholder="e.g. Computer Science & Engineering"
                    placeholderTextColor={Colors.textMuted}
                    value={department}
                    onChangeText={setDepartment}
                    onFocus={() => setFocusedField("department")}
                    onBlur={() => setFocusedField(null)}
                    maxLength={128}
                  />
                </View>
              </View>

              {/* Office & Access Card */}
              <View style={styles.sectionCard}>
                {/* Employee ID */}
                <View style={styles.fieldGroup}>
                  <Text style={styles.fieldLabel}>Employee ID</Text>
                  <TextInput
                    style={inputStyle("employeeId")}
                    placeholder="e.g. DESPU-FAC-042"
                    placeholderTextColor={Colors.textMuted}
                    value={employeeId}
                    onChangeText={setEmployeeId}
                    onFocus={() => setFocusedField("employeeId")}
                    onBlur={() => setFocusedField(null)}
                    autoCapitalize="characters"
                    maxLength={50}
                  />
                </View>

                {/* Office / Cabin Location */}
                <View style={styles.fieldGroup}>
                  <Text style={styles.fieldLabel}>
                    Office / Cabin Location
                  </Text>
                  <TextInput
                    style={inputStyle("officeLocation")}
                    placeholder="e.g. SOET Block B, Room 304"
                    placeholderTextColor={Colors.textMuted}
                    value={officeLocation}
                    onChangeText={setOfficeLocation}
                    onFocus={() => setFocusedField("officeLocation")}
                    onBlur={() => setFocusedField(null)}
                    maxLength={128}
                  />
                </View>

                <View style={styles.sectionDivider} />

                {/* Requested Access Level */}
                <View style={styles.fieldGroup}>
                  <Text style={styles.fieldLabel}>Requested Access Level</Text>
                  <View style={styles.chipGrid}>
                    {REQUESTED_LEVELS.map((lvl) => {
                      const selected = requestedLevel === lvl.value;
                      return (
                        <Pressable
                          key={lvl.value}
                          accessibilityRole="button"
                          accessibilityState={{ selected }}
                          style={({ pressed }) => [
                            styles.gridChip,
                            selected && styles.facultyChipSelected,
                            pressed && styles.chipPressed,
                          ]}
                          onPress={() => {
                            triggerSelectionHaptic();
                            setRequestedLevel(lvl.value);
                          }}
                        >
                          <Text
                            style={[
                              styles.chipLabel,
                              selected && styles.facultyTextSelected,
                            ]}
                            numberOfLines={1}
                            adjustsFontSizeToFit
                          >
                            {lvl.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              </View>

              {/* Communication & Bio Card */}
              <View style={styles.sectionCard}>
                {/* Silence Student Notifications After Hours Toggle */}
                <View style={styles.toggleRow}>
                  <View style={styles.toggleIconTile}>
                    <Ionicons
                      name="moon-outline"
                      size={18}
                      color={Colors.faculty}
                    />
                  </View>
                  <View style={styles.toggleTextGroup}>
                    <Text style={styles.fieldLabel}>
                      Silence Student Notifications After Hours
                    </Text>
                    <Text style={styles.toggleSubtext}>
                      Mute student push alerts outside working hours (Mon–Fri, 9 AM – 5 PM IST). Messages still arrive in your inbox.
                    </Text>
                  </View>
                  <Switch
                    value={silenceAfterHours}
                    accessibilityLabel="Silence Student Notifications After Hours"
                    onValueChange={(value) => {
                      triggerSelectionHaptic();
                      setSilenceAfterHours(value);
                    }}
                    trackColor={{
                      false: Colors.border,
                      true: Colors.faculty,
                    }}
                    thumbColor={
                      silenceAfterHours ? Colors.primaryBright : Colors.card
                    }
                    ios_backgroundColor={Colors.border}
                  />
                </View>

                <View style={styles.sectionDivider} />

                {/* Bio Input (Optional) */}
                <View style={styles.fieldGroup}>
                  <View style={styles.labelRow}>
                    <Text style={styles.fieldLabel}>Bio (Optional)</Text>
                    <Text style={styles.charCount}>{bio.length}/280</Text>
                  </View>
                  <TextInput
                    style={inputStyle("bio", true)}
                    placeholder="Share your research interests or office hours..."
                    placeholderTextColor={Colors.textMuted}
                    value={bio}
                    onChangeText={setBio}
                    onFocus={() => setFocusedField("bio")}
                    onBlur={() => setFocusedField(null)}
                    multiline
                    numberOfLines={3}
                    maxLength={280}
                  />
                </View>
              </View>
            </Animated.View>
          ) : (
            <Animated.View
              entering={riseEnter(110, 360, 10)}
              style={styles.form}
            >
              {/* Program Card */}
              <View style={styles.sectionCard}>
                <View style={styles.fieldGroup}>
                  <View style={styles.labelRow}>
                    <Text style={styles.fieldLabel}>
                      SOET Academic Program
                    </Text>
                    <Text style={styles.requiredStarStudent}>*</Text>
                  </View>
                  <View style={styles.optionColumn}>
                    {SOET_PROGRAMS.map((prog) => {
                      const selected = program === prog;
                      return (
                        <Pressable
                          key={prog}
                          accessibilityRole="button"
                          accessibilityState={{ selected }}
                          style={({ pressed }) => [
                            styles.programCard,
                            selected && styles.studentProgramSelected,
                            pressed && styles.chipPressed,
                          ]}
                          onPress={() => {
                            triggerSelectionHaptic();
                            setProgram(prog);
                          }}
                        >
                          <View style={styles.programCardContent}>
                            <Text
                              style={[
                                styles.programCardTitle,
                                selected && styles.programCardTitleSelected,
                              ]}
                            >
                              {prog}
                            </Text>
                            <Text
                              style={[
                                styles.programDepartment,
                                selected && styles.programDepartmentSelected,
                              ]}
                            >
                              School of Engineering & Technology
                            </Text>
                          </View>
                          <View
                            style={[
                              styles.programCheckCircle,
                              selected && styles.programCheckCircleSelected,
                            ]}
                          >
                            {selected && (
                              <Feather
                                name="check"
                                size={13}
                                color={Colors.inkOnAccent}
                              />
                            )}
                          </View>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              </View>

              {/* Year, Semester & Division Card */}
              <View style={styles.sectionCard}>
                {/* Academic Year */}
                <View style={styles.fieldGroup}>
                  <View style={styles.labelRow}>
                    <Text style={styles.fieldLabel}>Academic Year</Text>
                    <Text style={styles.requiredStarStudent}>*</Text>
                  </View>
                  <View style={styles.chipGrid}>
                    {SOET_YEARS.map((yr) => {
                      const selected = academicYear === yr;
                      return (
                        <Pressable
                          key={yr}
                          accessibilityRole="button"
                          accessibilityState={{ selected }}
                          style={({ pressed }) => [
                            styles.gridChip,
                            selected && styles.studentChipSelected,
                            pressed && styles.chipPressed,
                          ]}
                          onPress={() => handleSelectYear(yr)}
                        >
                          <Text
                            style={[
                              styles.chipLabel,
                              selected && styles.studentChipTextSelected,
                            ]}
                          >
                            {yr}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                <View style={styles.sectionDivider} />

                {/* Current Semester (Cascades dynamically from Year) */}
                <View style={styles.fieldGroup}>
                  <View style={styles.labelRow}>
                    <Text style={styles.fieldLabel}>Current Semester</Text>
                    <Text style={styles.requiredStarStudent}>*</Text>
                  </View>

                  {availableSemesters.length > 0 ? (
                    <Animated.View
                      key={academicYear}
                      entering={semesterRevealEnter}
                      style={styles.chipGrid}
                    >
                      {availableSemesters.map((sem) => {
                        const selected = semester === sem;
                        return (
                          <Pressable
                            key={sem}
                            accessibilityRole="button"
                            accessibilityState={{ selected }}
                            style={({ pressed }) => [
                              styles.gridChip,
                              selected && styles.studentChipSelected,
                              pressed && styles.chipPressed,
                            ]}
                            onPress={() => {
                              triggerSelectionHaptic();
                              setSemester(sem);
                            }}
                          >
                            <Text
                              style={[
                                styles.chipLabel,
                                selected && styles.studentChipTextSelected,
                              ]}
                            >
                              {sem}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </Animated.View>
                  ) : (
                    <View style={styles.awaitingBox}>
                      <Ionicons
                        name="information-circle-outline"
                        size={16}
                        color={Colors.textMuted}
                      />
                      <Text style={styles.awaitingText}>
                        Select an academic year above to reveal current
                        semesters.
                      </Text>
                    </View>
                  )}
                </View>

                <View style={styles.sectionDivider} />

                {/* Class Division */}
                <View style={styles.fieldGroup}>
                  <View style={styles.labelRow}>
                    <Text style={styles.fieldLabel}>Class Division</Text>
                    <Text style={styles.requiredStarStudent}>*</Text>
                  </View>
                  <View style={styles.divisionRow}>
                    {SOET_DIVISIONS.map((div) => {
                      const selected = division === div;
                      return (
                        <Pressable
                          key={div}
                          accessibilityRole="button"
                          accessibilityState={{ selected }}
                          style={({ pressed }) => [
                            styles.divisionChip,
                            selected && styles.studentChipSelected,
                            pressed && styles.chipPressed,
                          ]}
                          onPress={() => {
                            triggerSelectionHaptic();
                            setDivision(div);
                          }}
                        >
                          <Text
                            style={[
                              styles.chipLabel,
                              selected && styles.studentChipTextSelected,
                            ]}
                          >
                            {div}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              </View>

              {/* Bio Card */}
              <View style={styles.sectionCard}>
                <View style={styles.fieldGroup}>
                  <View style={styles.labelRow}>
                    <Text style={styles.fieldLabel}>Bio (Optional)</Text>
                    <Text style={styles.charCount}>{bio.length}/280</Text>
                  </View>
                  <TextInput
                    style={inputStyle("bio", true)}
                    placeholder="Introduce yourself to peers and professors..."
                    placeholderTextColor={Colors.textMuted}
                    value={bio}
                    onChangeText={setBio}
                    onFocus={() => setFocusedField("bio")}
                    onBlur={() => setFocusedField(null)}
                    multiline
                    numberOfLines={3}
                    maxLength={280}
                  />
                </View>
              </View>
            </Animated.View>
          )}
        </ScrollView>

        {/* Sticky Action Footer */}
        <View style={styles.stickyFooter}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Complete Setup"
            accessibilityState={{
              disabled: !isFormValid || isSubmitting,
              busy: isSubmitting,
            }}
            style={({ pressed }) => [
              styles.submitButton,
              isSubmitting && styles.submitButtonLoading,
              pressed &&
                isFormValid &&
                !isSubmitting &&
                styles.submitButtonPressed,
              (!isFormValid || isSubmitting) && styles.submitButtonDisabled,
            ]}
            onPress={handleSubmit}
            disabled={!isFormValid || isSubmitting}
          >
            {isSubmitting ? (
              <ActivityIndicator size="small" color={Colors.inkOnDark} />
            ) : (
              <>
                <View style={styles.submitLeftSpacer} />
                <Text style={styles.submitButtonText}>Complete Setup</Text>
                <View style={styles.submitArrowCircle}>
                  <Feather
                    name="arrow-up-right"
                    size={18}
                    color={Colors.inkOnAccent}
                  />
                </View>
              </>
            )}
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Sign Out and Switch Account"
            style={({ pressed }) => [
              styles.signOutButton,
              pressed && styles.pressedFade,
            ]}
            onPress={() => {
              triggerLightHaptic();
              signOut();
            }}
          >
            <Ionicons
              name="log-out-outline"
              size={15}
              color={Colors.textSecondary}
            />
            <Text style={styles.signOutButtonText}>
              Sign Out & Switch Account
            </Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: Colors.bg,
  },
  keyboardContainer: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.xxl,
    maxWidth: 560,
    width: "100%",
    alignSelf: "center",
    gap: Spacing.lg,
  },
  heroFrame: {
    position: "relative",
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.lg,
  },
  cornerTopLeft: {
    position: "absolute",
    top: 2,
    left: 2,
    width: 12,
    height: 12,
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderColor: Colors.bracket,
  },
  cornerTopRight: {
    position: "absolute",
    top: 2,
    right: 2,
    width: 12,
    height: 12,
    borderTopWidth: 1,
    borderRightWidth: 1,
    borderColor: Colors.bracket,
  },
  cornerBottomLeft: {
    position: "absolute",
    bottom: 2,
    left: 2,
    width: 12,
    height: 12,
    borderBottomWidth: 1,
    borderLeftWidth: 1,
    borderColor: Colors.bracket,
  },
  cornerBottomRight: {
    position: "absolute",
    bottom: 2,
    right: 2,
    width: 12,
    height: 12,
    borderBottomWidth: 1,
    borderRightWidth: 1,
    borderColor: Colors.bracket,
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: Spacing.md,
    paddingHorizontal: 2,
  },
  metaCaps: {
    fontSize: 9.5,
    fontWeight: "600",
    letterSpacing: 1.3,
    color: Colors.watermark,
  },
  devanagariMark: {
    fontSize: 13.5,
    fontWeight: "700",
    color: Colors.watermark,
  },
  header: {
    alignItems: "center",
  },
  iconTile: {
    width: 54,
    height: 54,
    borderRadius: Radii.lg,
    borderCurve: "continuous",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: Spacing.md,
  },
  studentIconTile: {
    backgroundColor: Colors.primarySoft,
    borderWidth: 1,
    borderColor: Colors.primaryBorder,
  },
  facultyIconTile: {
    backgroundColor: Colors.faculty,
  },
  eyebrow: {
    fontFamily: SERIF_FONT,
    fontStyle: "italic",
    fontSize: 15,
    lineHeight: 20,
    color: Colors.textSecondary,
    textAlign: "center",
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "center",
    maxWidth: "100%",
    marginTop: 2,
  },
  title: {
    fontSize: 25,
    fontWeight: "800",
    letterSpacing: -0.6,
    color: Colors.textPrimary,
    textAlign: "center",
    flexShrink: 1,
  },
  headingAccentSquare: {
    width: 6,
    height: 6,
    borderRadius: 1.5,
    backgroundColor: Colors.primaryBright,
    marginLeft: 3,
    marginBottom: 6,
  },
  subtitle: {
    fontSize: 13,
    lineHeight: 19,
    color: Colors.textSecondary,
    textAlign: "center",
    marginTop: 6,
    paddingHorizontal: Spacing.sm,
    maxWidth: 400,
  },
  headerChipsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    marginTop: Spacing.md,
    flexWrap: "wrap",
    justifyContent: "center",
  },
  googleNameChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: Colors.emeraldSoft,
    borderWidth: 1,
    borderColor: Colors.emeraldBorder,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radii.pill,
  },
  googleNameChipText: {
    fontSize: 11.5,
    fontWeight: "600",
    color: Colors.emerald,
  },
  progressPill: {
    backgroundColor: Colors.primarySoft,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: Radii.pill,
    borderWidth: 1,
    borderColor: Colors.primaryBorder,
  },
  progressPillText: {
    fontSize: 11.5,
    fontWeight: "700",
    color: Colors.primaryDeep,
  },
  facultyProgressPill: {
    backgroundColor: Colors.facultySoft,
    borderColor: Colors.facultyBorder,
  },
  facultyProgressPillText: {
    color: Colors.faculty,
  },
  progressSegmentsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    marginTop: Spacing.md,
    width: "100%",
    maxWidth: 200,
  },
  progressSegment: {
    flex: 1,
    height: 4,
    borderRadius: Radii.pill,
    backgroundColor: Colors.border,
  },
  progressSegmentStudent: {
    backgroundColor: Colors.primaryBright,
  },
  progressSegmentFaculty: {
    backgroundColor: Colors.faculty,
  },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: Colors.dangerSoft,
    borderWidth: 1,
    borderColor: Colors.dangerBorder,
    paddingVertical: 11,
    paddingHorizontal: 12,
    borderRadius: Radii.md,
    borderCurve: "continuous",
    gap: Spacing.sm,
  },
  errorText: {
    flex: 1,
    color: Colors.dangerLight,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: "600",
  },
  closeErrorButton: {
    padding: 4,
  },
  verifiedCard: {
    backgroundColor: Colors.card,
    borderRadius: Radii.lg,
    borderCurve: "continuous",
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    ...CardElevation,
  },
  verifiedTopRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: Spacing.md,
    gap: Spacing.sm,
  },
  verifiedBadge: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: Colors.emeraldSoft,
    borderWidth: 1,
    borderColor: Colors.emeraldBorder,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: Radii.pill,
    gap: 4,
  },
  verifiedBadgeText: {
    color: Colors.emerald,
    fontSize: 11,
    fontWeight: "700",
  },
  lockNotice: {
    color: Colors.textMuted,
    fontSize: 11,
    fontWeight: "500",
  },
  identityRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.md,
    paddingVertical: 2,
  },
  identityIconBox: {
    width: 44,
    height: 44,
    borderRadius: Radii.md,
    borderCurve: "continuous",
    alignItems: "center",
    justifyContent: "center",
  },
  identityIconBoxStudent: {
    backgroundColor: Colors.primarySoft,
    borderWidth: 1,
    borderColor: Colors.primaryBorder,
  },
  identityIconBoxFaculty: {
    backgroundColor: Colors.faculty,
  },
  identityTextGroup: {
    flex: 1,
  },
  identityLabel: {
    fontSize: 11.5,
    color: Colors.textSecondary,
    fontWeight: "500",
  },
  identityValue: {
    fontSize: 18,
    fontWeight: "800",
    color: Colors.textPrimary,
    letterSpacing: 0.2,
    marginTop: 2,
  },
  identityMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    borderTopWidth: 1,
    borderTopColor: Colors.borderSubtle,
    paddingTop: 10,
    marginTop: Spacing.md,
  },
  identityMetaName: {
    fontSize: 12,
    color: Colors.textPrimary,
    fontWeight: "600",
    flexShrink: 0,
  },
  identityMetaDot: {
    fontSize: 12,
    color: Colors.textMuted,
  },
  identityMetaEmail: {
    fontSize: 12,
    color: Colors.textSecondary,
    flexShrink: 1,
  },
  form: {
    gap: Spacing.lg,
  },
  sectionCard: {
    backgroundColor: Colors.card,
    borderRadius: Radii.lg,
    borderCurve: "continuous",
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    gap: Spacing.lg,
    ...CardElevation,
  },
  sectionDivider: {
    height: 1,
    backgroundColor: Colors.borderSubtle,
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
    fontSize: 13.5,
    fontWeight: "700",
    color: Colors.textPrimary,
  },
  requiredStarStudent: {
    color: Colors.primary,
    fontSize: 15,
    fontWeight: "700",
  },
  requiredStarFaculty: {
    color: Colors.faculty,
    fontSize: 15,
    fontWeight: "700",
  },
  charCount: {
    fontSize: 11,
    fontWeight: "600",
    color: Colors.textMuted,
  },
  optionColumn: {
    gap: Spacing.sm,
  },
  programCard: {
    backgroundColor: Colors.cardMuted,
    borderWidth: 1.5,
    borderColor: Colors.border,
    borderRadius: Radii.md,
    borderCurve: "continuous",
    padding: 13,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  studentProgramSelected: {
    backgroundColor: Colors.primarySoft,
    borderColor: Colors.primary,
  },
  programCardContent: {
    flex: 1,
  },
  programCardTitle: {
    fontSize: 13.5,
    fontWeight: "600",
    color: Colors.textPrimary,
  },
  programCardTitleSelected: {
    fontWeight: "700",
    color: Colors.textPrimary,
  },
  programDepartment: {
    fontSize: 11.5,
    color: Colors.textMuted,
    marginTop: 2,
  },
  programDepartmentSelected: {
    color: Colors.textSecondary,
  },
  programCheckCircle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    borderColor: Colors.border,
    backgroundColor: Colors.card,
    alignItems: "center",
    justifyContent: "center",
  },
  programCheckCircleSelected: {
    borderColor: Colors.primaryDeep,
    backgroundColor: Colors.primaryBright,
  },
  chipGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    rowGap: Spacing.sm,
  },
  gridChip: {
    width: "48.5%",
    backgroundColor: Colors.cardMuted,
    borderWidth: 1.5,
    borderColor: Colors.border,
    borderRadius: Radii.sm,
    borderCurve: "continuous",
    paddingVertical: 12,
    paddingHorizontal: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  divisionRow: {
    flexDirection: "row",
    gap: Spacing.sm,
  },
  divisionChip: {
    flex: 1,
    backgroundColor: Colors.cardMuted,
    borderWidth: 1.5,
    borderColor: Colors.border,
    borderRadius: Radii.sm,
    borderCurve: "continuous",
    paddingVertical: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  categoryWrapRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: Spacing.sm,
  },
  categoryChip: {
    flexGrow: 1,
    minWidth: 104,
    backgroundColor: Colors.cardMuted,
    borderWidth: 1.5,
    borderColor: Colors.border,
    borderRadius: Radii.sm,
    borderCurve: "continuous",
    paddingVertical: 11,
    paddingHorizontal: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  chipPressed: {
    opacity: 0.88,
    transform: [{ scale: 0.98 }],
  },
  chipLabel: {
    fontSize: 13,
    fontWeight: "600",
    color: Colors.textSecondary,
  },
  studentChipSelected: {
    backgroundColor: Colors.primaryBright,
    borderColor: Colors.primaryDeep,
  },
  studentChipTextSelected: {
    color: Colors.inkOnAccent,
    fontWeight: "700",
  },
  facultyChipSelected: {
    backgroundColor: Colors.faculty,
    borderColor: Colors.faculty,
  },
  facultyTextSelected: {
    color: Colors.inkOnDark,
    fontWeight: "700",
  },
  awaitingBox: {
    backgroundColor: Colors.cardMuted,
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
    borderRadius: Radii.sm,
    borderCurve: "continuous",
    padding: 13,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
  },
  awaitingText: {
    fontSize: 12.5,
    lineHeight: 17,
    color: Colors.textSecondary,
    flex: 1,
  },
  input: {
    backgroundColor: Colors.cardMuted,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radii.sm,
    borderCurve: "continuous",
    paddingHorizontal: 14,
    paddingVertical: 12,
    color: Colors.textPrimary,
    fontSize: 14,
  },
  inputFocusedStudent: {
    backgroundColor: Colors.card,
    borderColor: Colors.primary,
  },
  inputFocusedFaculty: {
    backgroundColor: Colors.card,
    borderColor: Colors.faculty,
  },
  multilineInput: {
    minHeight: 84,
    textAlignVertical: "top",
  },
  toggleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: Spacing.md,
  },
  toggleIconTile: {
    width: 36,
    height: 36,
    borderRadius: Radii.sm,
    borderCurve: "continuous",
    backgroundColor: Colors.facultySoft,
    borderWidth: 1,
    borderColor: Colors.facultyBorder,
    alignItems: "center",
    justifyContent: "center",
  },
  toggleTextGroup: {
    flex: 1,
  },
  toggleSubtext: {
    fontSize: 12,
    lineHeight: 16.5,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  stickyFooter: {
    paddingHorizontal: Spacing.xl,
    paddingTop: Spacing.md,
    paddingBottom: 14,
    backgroundColor: Colors.bgElevated,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    gap: 8,
    alignItems: "center",
    boxShadow: "0 -6px 18px rgba(66, 27, 14, 0.05)",
  },
  submitButton: {
    width: "100%",
    maxWidth: 520,
    height: 54,
    backgroundColor: Colors.faculty,
    borderRadius: Radii.pill,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 8,
    boxShadow:
      "0 8px 20px rgba(66, 27, 14, 0.16), 0 2px 6px rgba(66, 27, 14, 0.08)",
  },
  submitButtonLoading: {
    justifyContent: "center",
  },
  submitButtonPressed: {
    backgroundColor: Colors.espressoPressed,
    transform: [{ scale: 0.97 }],
  },
  submitButtonDisabled: {
    opacity: 0.45,
  },
  submitLeftSpacer: {
    width: 38,
    height: 38,
  },
  submitButtonText: {
    fontSize: 15.5,
    fontWeight: "700",
    color: Colors.inkOnDark,
    letterSpacing: -0.2,
  },
  submitArrowCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: Colors.primaryBright,
    alignItems: "center",
    justifyContent: "center",
  },
  signOutButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
  signOutButtonText: {
    fontSize: 13,
    color: Colors.textSecondary,
    fontWeight: "600",
  },
  pressedFade: {
    opacity: 0.65,
  },
});
