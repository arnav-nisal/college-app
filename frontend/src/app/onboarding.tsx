import React, { useState } from "react";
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
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "../context/AuthContext";
import { ApiError } from "../services/api";
import { FacultyCategory } from "../types/auth";
import { FadeInView, ScalePressable } from "../components/Motion";
import { CardElevation, Colors, Radii, Typography } from "../constants/theme";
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

export default function OnboardingScreen() {
  const { user, updateProfile, signOut } = useAuth();
  const isFaculty = user?.account_type === "faculty";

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
  const [dmEnabled, setDmEnabled] = useState<boolean>(
    user?.dm_enabled ?? true
  );

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const availableSemesters = academicYear ? SOET_SEMESTER_MAP[academicYear] || [] : [];

  const handleSelectYear = (yr: string) => {
    setAcademicYear(yr);
    if (!SOET_SEMESTER_MAP[yr]?.includes(semester)) {
      setSemester("");
    }
  };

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

  const handleSubmit = async () => {
    setErrorMessage(null);

    if (isFaculty) {
      if (!designation.trim()) {
        setErrorMessage("Please enter your designation.");
        return;
      }
      if (!department.trim()) {
        setErrorMessage("Please enter your department.");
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
          dm_enabled: dmEnabled,
        });
      } catch (err: unknown) {
        if (err instanceof ApiError) {
          setErrorMessage(err.message);
          return;
        }
        setErrorMessage(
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
      setErrorMessage("Please select your academic program.");
      return;
    }
    if (!academicYear) {
      setErrorMessage("Please select your academic year.");
      return;
    }
    if (!semester) {
      setErrorMessage("Please select your current semester.");
      return;
    }
    if (!division) {
      setErrorMessage("Please select your class division.");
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
      // Route gate in _layout automatically transitions to /(tabs)
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        if (err.status === 409) {
          setErrorMessage(
            "This College ID / PRN is already registered to another account. Please contact campus admin."
          );
          return;
        }
        setErrorMessage(err.message);
        return;
      }
      const msg =
        err instanceof Error
          ? err.message
          : "Failed to complete onboarding. Please try again.";
      setErrorMessage(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView
        style={styles.keyboardContainer}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {/* Header */}
          <FadeInView index={0} style={styles.header}>
            <View
              style={[
                styles.iconCircle,
                isFaculty && styles.facultyIconCircle,
              ]}
            >
              <Ionicons
                name={isFaculty ? "briefcase" : "sparkles"}
                size={28}
                color={isFaculty ? Colors.faculty : Colors.primary}
              />
            </View>
            <Text style={styles.title}>
              {isFaculty ? "Faculty & Staff Setup" : "Student Academic Setup"}
            </Text>
            <Text style={styles.subtitle}>
              {isFaculty
                ? "Complete your faculty profile and campus office details for DES Pune University."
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
                  {completedCount}/{isFaculty ? 3 : 4} required
                </Text>
              </View>
            </View>
          </FadeInView>

          {/* Error Banner */}
          {errorMessage && (
            <View style={styles.errorBanner}>
              <Ionicons name="alert-circle" size={18} color="#EF4444" />
              <Text style={styles.errorText}>{errorMessage}</Text>
              <Pressable
                onPress={() => setErrorMessage(null)}
                hitSlop={8}
                style={styles.closeErrorButton}
              >
                <Ionicons name="close" size={16} color="#94A3B8" />
              </Pressable>
            </View>
          )}

          {/* Verified Identity Card */}
          {isFaculty ? (
            <View style={styles.verifiedCard}>
              <View style={styles.verifiedTopRow}>
                <View style={styles.verifiedBadge}>
                  <Ionicons name="shield-checkmark" size={14} color="#10B981" />
                  <Text style={styles.verifiedBadgeText}>Verified Faculty</Text>
                </View>
                <Text style={styles.lockNotice}>Bound to @despu.edu.in</Text>
              </View>

              <View style={styles.prnDisplayRow}>
                <Ionicons name="person-circle" size={30} color="#A855F7" />
                <View style={styles.prnTextGroup}>
                  <Text style={styles.prnLabel}>Full Name (from Google)</Text>
                  <Text style={styles.prnValue}>
                    {user?.full_name || "Faculty Member"}
                  </Text>
                </View>
              </View>

              <View style={styles.studentMetaRow}>
                <Text style={styles.studentMetaName}>Faculty & Staff</Text>
                <Text style={styles.studentMetaEmail}> • {user?.email}</Text>
              </View>
            </View>
          ) : (
            <View style={styles.verifiedCard}>
              <View style={styles.verifiedTopRow}>
                <View style={styles.verifiedBadge}>
                  <Ionicons name="shield-checkmark" size={14} color="#10B981" />
                  <Text style={styles.verifiedBadgeText}>Verified PRN</Text>
                </View>
                <Text style={styles.lockNotice}>Bound to @despu.edu.in</Text>
              </View>

              <View style={styles.prnDisplayRow}>
                <Ionicons name="id-card" size={26} color="#38BDF8" />
                <View style={styles.prnTextGroup}>
                  <Text style={styles.prnLabel}>
                    Permanent Registration Number
                  </Text>
                  <Text style={styles.prnValue}>
                    {extractedPrn || "Auto-Parsed PRN"}
                  </Text>
                </View>
              </View>

              <View style={styles.studentMetaRow}>
                <Text style={styles.studentMetaName}>{user?.full_name}</Text>
                <Text style={styles.studentMetaEmail}> • {user?.email}</Text>
              </View>
            </View>
          )}

          {/* Dynamic Selection Form */}
          {isFaculty ? (
            <View style={styles.form}>
              {/* Category */}
              <View style={styles.fieldGroup}>
                <View style={styles.labelRow}>
                  <Text style={styles.fieldLabel}>Staff Category</Text>
                  <Text style={styles.requiredStar}>*</Text>
                </View>
                <View style={styles.divisionRow}>
                  {FACULTY_CATEGORIES.map((cat) => {
                    const selected = facultyCategory === cat.value;
                    return (
                      <Pressable
                        key={cat.value}
                        style={[
                          styles.divisionChip,
                          selected && styles.facultyCardSelected,
                        ]}
                        onPress={() => setFacultyCategory(cat.value)}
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

              {/* Designation */}
              <View style={styles.fieldGroup}>
                <View style={styles.labelRow}>
                  <Text style={styles.fieldLabel}>Designation</Text>
                  <Text style={styles.requiredStar}>*</Text>
                </View>
                <TextInput
                  style={styles.input}
                  placeholder="e.g. Assistant Professor, HOD, Dean, Lab Assistant"
                  placeholderTextColor="#64748B"
                  value={designation}
                  onChangeText={setDesignation}
                  maxLength={128}
                />
              </View>

              {/* School */}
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

              {/* Department */}
              <View style={styles.fieldGroup}>
                <View style={styles.labelRow}>
                  <Text style={styles.fieldLabel}>Department</Text>
                  <Text style={styles.requiredStar}>*</Text>
                </View>
                <TextInput
                  style={styles.input}
                  placeholder="e.g. Computer Science & Engineering"
                  placeholderTextColor="#64748B"
                  value={department}
                  onChangeText={setDepartment}
                  maxLength={128}
                />
              </View>

              {/* Employee ID */}
              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>Employee ID</Text>
                <TextInput
                  style={styles.input}
                  placeholder="e.g. DESPU-FAC-042"
                  placeholderTextColor="#64748B"
                  value={employeeId}
                  onChangeText={setEmployeeId}
                  autoCapitalize="characters"
                  maxLength={50}
                />
              </View>

              {/* Office / Cabin Location */}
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

              {/* Requested Access Level */}
              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>Requested Access Level</Text>
                <View style={styles.chipGrid}>
                  {REQUESTED_LEVELS.map((lvl) => {
                    const selected = requestedLevel === lvl.value;
                    return (
                      <Pressable
                        key={lvl.value}
                        style={[
                          styles.gridChip,
                          selected && styles.facultyCardSelected,
                        ]}
                        onPress={() => setRequestedLevel(lvl.value)}
                      >
                        <Text
                          style={[
                            styles.chipLabel,
                            selected && styles.facultyTextSelected,
                          ]}
                        >
                          {lvl.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {/* Student DM Toggle */}
              <View style={styles.toggleRow}>
                <View style={styles.toggleTextGroup}>
                  <Text style={styles.fieldLabel}>Allow Student DMs</Text>
                  <Text style={styles.toggleSubtext}>
                    Students can send you direct messages (you can change this anytime)
                  </Text>
                </View>
                <Switch
                  value={dmEnabled}
                  onValueChange={setDmEnabled}
                  trackColor={{
                    false: "#1E293B",
                    true: "rgba(168, 85, 247, 0.45)",
                  }}
                  thumbColor={dmEnabled ? "#A855F7" : "#64748B"}
                />
              </View>

              {/* Bio Input (Optional) */}
              <View style={styles.fieldGroup}>
                <View style={styles.labelRow}>
                  <Text style={styles.fieldLabel}>Bio (Optional)</Text>
                  <Text style={styles.charCount}>{bio.length}/280</Text>
                </View>
                <TextInput
                  style={[styles.input, styles.multilineInput]}
                  placeholder="Share your research interests or office hours..."
                  placeholderTextColor="#64748B"
                  value={bio}
                  onChangeText={setBio}
                  multiline
                  numberOfLines={3}
                  maxLength={280}
                />
              </View>
            </View>
          ) : (
            <View style={styles.form}>
            {/* Academic Program */}
            <View style={styles.fieldGroup}>
              <View style={styles.labelRow}>
                <Text style={styles.fieldLabel}>SOET Academic Program</Text>
                <Text style={styles.requiredStar}>*</Text>
              </View>
              <View style={styles.optionColumn}>
                {SOET_PROGRAMS.map((prog) => {
                  const selected = program === prog;
                  return (
                    <Pressable
                      key={prog}
                      style={[
                        styles.programCard,
                        selected && styles.optionCardSelected,
                      ]}
                      onPress={() => setProgram(prog)}
                    >
                      <View style={styles.programCardContent}>
                        <Text
                          style={[
                            styles.programCardTitle,
                            selected && styles.optionTextSelected,
                          ]}
                        >
                          {prog}
                        </Text>
                        <Text style={styles.programDepartment}>
                          School of Engineering & Technology
                        </Text>
                      </View>
                      <Ionicons
                        name={selected ? "checkmark-circle" : "ellipse-outline"}
                        size={20}
                        color={selected ? "#38BDF8" : "#475569"}
                      />
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {/* Academic Year */}
            <View style={styles.fieldGroup}>
              <View style={styles.labelRow}>
                <Text style={styles.fieldLabel}>Academic Year</Text>
                <Text style={styles.requiredStar}>*</Text>
              </View>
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

            {/* Current Semester (Cascades dynamically from Year) */}
            <View style={styles.fieldGroup}>
              <View style={styles.labelRow}>
                <Text style={styles.fieldLabel}>Current Semester</Text>
                <Text style={styles.requiredStar}>*</Text>
              </View>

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
                    Select an academic year above to reveal current semesters.
                  </Text>
                </View>
              )}
            </View>

            {/* Class Division */}
            <View style={styles.fieldGroup}>
              <View style={styles.labelRow}>
                <Text style={styles.fieldLabel}>Class Division</Text>
                <Text style={styles.requiredStar}>*</Text>
              </View>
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

            {/* Bio Input (Optional) */}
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
          </View>
          )}

          {/* Sticky Action Footer */}
        </ScrollView>
        <View style={styles.stickyFooter}>
          <ScalePressable
            haptic
            style={[
              styles.submitButton,
              isFaculty && styles.facultySubmitButton,
              (!isFormValid || isSubmitting) && styles.submitButtonDisabled,
            ]}
            onPress={handleSubmit}
            disabled={!isFormValid || isSubmitting}
          >
            {isSubmitting ? (
              <ActivityIndicator size="small" color={Colors.inkOnAccent} />
            ) : (
              <>
                <Text
                  style={[
                    styles.submitButtonText,
                    isFaculty && styles.facultySubmitButtonText,
                  ]}
                >
                  Complete Setup
                </Text>
                <Ionicons
                  name="arrow-forward"
                  size={18}
                  color={isFaculty ? Colors.textPrimary : Colors.inkOnAccent}
                />
              </>
            )}
          </ScalePressable>

          <Pressable
            style={styles.signOutButton}
            onPress={() => signOut()}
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
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 24,
    maxWidth: 560,
    width: "100%",
    alignSelf: "center",
  },
  header: {
    alignItems: "center",
    marginBottom: 20,
  },
  iconCircle: {
    width: 62,
    height: 62,
    borderRadius: 20,
    backgroundColor: Colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: Colors.primaryBorder,
    marginBottom: 12,
  },
  title: {
    ...Typography.h1,
    color: Colors.textPrimary,
    textAlign: "center",
  },
  subtitle: {
    ...Typography.caption,
    fontSize: 13,
    color: Colors.textSecondary,
    textAlign: "center",
    marginTop: 4,
    paddingHorizontal: 8,
  },
  headerChipsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 12,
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
    fontSize: 11,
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
    fontSize: 11,
    fontWeight: "600",
    color: Colors.primary,
  },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "rgba(239, 68, 68, 0.12)",
    borderWidth: 1,
    borderColor: "rgba(239, 68, 68, 0.3)",
    padding: 12,
    borderRadius: 12,
    marginBottom: 16,
    gap: 8,
  },
  errorText: {
    flex: 1,
    color: "#FCA5A5",
    fontSize: 13,
    lineHeight: 18,
    fontWeight: "500",
  },
  closeErrorButton: {
    padding: 4,
  },
  verifiedCard: {
    backgroundColor: "#111827",
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: "#1E293B",
    marginBottom: 20,
  },
  verifiedTopRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 12,
  },
  verifiedBadge: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "rgba(16, 185, 129, 0.15)",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    gap: 4,
  },
  verifiedBadgeText: {
    color: "#10B981",
    fontSize: 11,
    fontWeight: "700",
  },
  lockNotice: {
    color: "#64748B",
    fontSize: 11,
    fontWeight: "500",
  },
  prnDisplayRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 4,
  },
  prnTextGroup: {
    flex: 1,
  },
  prnLabel: {
    fontSize: 11,
    color: "#94A3B8",
    fontWeight: "500",
  },
  prnValue: {
    fontSize: 18,
    fontWeight: "700",
    color: "#F8FAFC",
    letterSpacing: 0.5,
    marginTop: 2,
  },
  studentMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    borderTopWidth: 1,
    borderTopColor: "#1E293B",
    paddingTop: 10,
    marginTop: 12,
  },
  studentMetaName: {
    fontSize: 12,
    color: "#CBD5E1",
    fontWeight: "600",
  },
  studentMetaEmail: {
    fontSize: 12,
    color: "#64748B",
  },
  form: {
    gap: 22,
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
    color: "#E2E8F0",
  },
  requiredStar: {
    color: "#38BDF8",
    fontSize: 14,
  },
  charCount: {
    fontSize: 11,
    color: "#64748B",
  },
  optionColumn: {
    gap: 8,
  },
  programCard: {
    backgroundColor: "#111827",
    borderWidth: 1,
    borderColor: "#1E293B",
    borderRadius: 14,
    padding: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  programCardContent: {
    flex: 1,
    paddingRight: 10,
  },
  programCardTitle: {
    fontSize: 14,
    fontWeight: "600",
    color: "#F1F5F9",
  },
  programDepartment: {
    fontSize: 11,
    color: "#64748B",
    marginTop: 2,
  },
  chipGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    rowGap: 10,
  },
  gridChip: {
    width: "48.5%",
    backgroundColor: "#111827",
    borderWidth: 1,
    borderColor: "#1E293B",
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 8,
    alignItems: "center",
    justifyContent: "center",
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
    justifyContent: "center",
  },
  optionCardSelected: {
    backgroundColor: "rgba(56, 189, 248, 0.12)",
    borderColor: "#38BDF8",
  },
  chipLabel: {
    fontSize: 13,
    fontWeight: "500",
    color: "#94A3B8",
  },
  optionTextSelected: {
    color: "#38BDF8",
    fontWeight: "600",
  },
  awaitingBox: {
    backgroundColor: "#111827",
    borderWidth: 1,
    borderColor: "#1E293B",
    borderRadius: 12,
    padding: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  awaitingText: {
    fontSize: 12,
    color: "#64748B",
    flex: 1,
  },
  input: {
    backgroundColor: "#111827",
    borderWidth: 1,
    borderColor: "#1E293B",
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    color: "#F8FAFC",
    fontSize: 14,
  },
  multilineInput: {
    height: 80,
    textAlignVertical: "top",
  },
  stickyFooter: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 14,
    backgroundColor: Colors.bgElevated,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    gap: 10,
    alignItems: "center",
  },
  submitButton: {
    width: "100%",
    maxWidth: 520,
    height: 52,
    backgroundColor: Colors.primary,
    borderRadius: Radii.md,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    ...CardElevation,
  },
  facultySubmitButton: {
    backgroundColor: Colors.faculty,
  },
  submitButtonPressed: {
    opacity: 0.92,
    transform: [{ scale: 0.985 }],
  },
  submitButtonDisabled: {
    opacity: 0.45,
  },
  submitButtonText: {
    fontSize: 16,
    fontWeight: "700",
    color: Colors.inkOnAccent,
  },
  facultySubmitButtonText: {
    color: Colors.textPrimary,
  },
  facultyIconCircle: {
    backgroundColor: "rgba(168, 85, 247, 0.12)",
    borderColor: "rgba(168, 85, 247, 0.25)",
  },
  facultyProgressPill: {
    backgroundColor: "rgba(168, 85, 247, 0.1)",
    borderColor: "rgba(168, 85, 247, 0.25)",
  },
  facultyProgressPillText: {
    color: "#C084FC",
  },
  facultyCardSelected: {
    backgroundColor: "rgba(168, 85, 247, 0.14)",
    borderColor: "#A855F7",
  },
  facultyTextSelected: {
    color: "#C084FC",
    fontWeight: "600",
  },
  toggleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#111827",
    borderWidth: 1,
    borderColor: "#1E293B",
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 12,
  },
  toggleTextGroup: {
    flex: 1,
  },
  toggleSubtext: {
    fontSize: 11,
    color: "#64748B",
    marginTop: 2,
  },
  signOutButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 8,
  },
  signOutButtonText: {
    fontSize: 13,
    color: "#94A3B8",
    fontWeight: "500",
  },
});
