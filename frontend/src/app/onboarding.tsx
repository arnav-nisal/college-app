import React, { useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "../context/AuthContext";
import { ApiError } from "../services/api";

const SOET_PROGRAMS = [
  "B.Tech Computer Science & Engineering",
  "B.Tech CSE (AI & Data Science)",
  "B.Tech Electronics & Communication",
  "B.Tech ECE (AI & Machine Learning)",
];

const SOET_YEARS = [
  "First Year",
  "Second Year",
  "Third Year",
  "Fourth Year",
];

const SOET_SEMESTER_MAP: Record<string, string[]> = {
  "First Year": ["Semester 1", "Semester 2"],
  "Second Year": ["Semester 3", "Semester 4"],
  "Third Year": ["Semester 5", "Semester 6"],
  "Fourth Year": ["Semester 7", "Semester 8"],
};

const SOET_DIVISIONS = ["Div A", "Div B", "Div C", "Div D"];

export default function OnboardingScreen() {
  const { user, updateProfile, signOut } = useAuth();

  const extractedPrn =
    user?.college_id || (user?.email ? user.email.split("@")[0] : "");

  const [program, setProgram] = useState<string>("");
  const [academicYear, setAcademicYear] = useState<string>("");
  const [semester, setSemester] = useState<string>("");
  const [division, setDivision] = useState<string>("");
  const [bio, setBio] = useState<string>("");

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const availableSemesters = academicYear ? SOET_SEMESTER_MAP[academicYear] || [] : [];

  const handleSelectYear = (yr: string) => {
    setAcademicYear(yr);
    if (!SOET_SEMESTER_MAP[yr]?.includes(semester)) {
      setSemester("");
    }
  };

  const completedCount = [
    Boolean(program),
    Boolean(academicYear),
    Boolean(semester),
    Boolean(division),
  ].filter(Boolean).length;

  const isFormValid = Boolean(program && academicYear && semester && division);

  const handleSubmit = async () => {
    setErrorMessage(null);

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
        department: "School of Engineering & Technology (SOET)",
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
          <View style={styles.header}>
            <View style={styles.iconCircle}>
              <Ionicons name="sparkles" size={28} color="#38BDF8" />
            </View>
            <Text style={styles.title}>Student Academic Setup</Text>
            <Text style={styles.subtitle}>
              Verify your credentials and select your academic division for DES Pune University.
            </Text>

            {/* Completion Indicator */}
            <View style={styles.progressPill}>
              <Text style={styles.progressPillText}>
                {completedCount} of 4 required steps completed
              </Text>
            </View>
          </View>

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

          {/* Verified PRN Card */}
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
                <Text style={styles.prnLabel}>Permanent Registration Number</Text>
                <Text style={styles.prnValue}>{extractedPrn || "Auto-Parsed PRN"}</Text>
              </View>
            </View>

            <View style={styles.studentMetaRow}>
              <Text style={styles.studentMetaName}>{user?.full_name}</Text>
              <Text style={styles.studentMetaEmail}> • {user?.email}</Text>
            </View>
          </View>

          {/* Dynamic Selection Form */}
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

          {/* Action Buttons */}
          <View style={styles.actionsContainer}>
            <Pressable
              style={({ pressed }) => [
                styles.submitButton,
                pressed && styles.submitButtonPressed,
                (!isFormValid || isSubmitting) && styles.submitButtonDisabled,
              ]}
              onPress={handleSubmit}
              disabled={!isFormValid || isSubmitting}
            >
              {isSubmitting ? (
                <ActivityIndicator size="small" color="#0F172A" />
              ) : (
                <>
                  <Text style={styles.submitButtonText}>Complete Setup</Text>
                  <Ionicons name="arrow-forward" size={18} color="#0F172A" />
                </>
              )}
            </Pressable>

            <Pressable
              style={styles.signOutButton}
              onPress={() => signOut()}
            >
              <Ionicons name="log-out-outline" size={16} color="#94A3B8" />
              <Text style={styles.signOutButtonText}>Sign Out & Switch Account</Text>
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: "#0A0F1D",
  },
  keyboardContainer: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 40,
  },
  header: {
    alignItems: "center",
    marginBottom: 20,
  },
  iconCircle: {
    width: 60,
    height: 60,
    borderRadius: 20,
    backgroundColor: "rgba(56, 189, 248, 0.12)",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "rgba(56, 189, 248, 0.25)",
    marginBottom: 12,
  },
  title: {
    fontSize: 24,
    fontWeight: "700",
    color: "#F8FAFC",
    textAlign: "center",
  },
  subtitle: {
    fontSize: 13,
    color: "#94A3B8",
    textAlign: "center",
    marginTop: 4,
    lineHeight: 18,
    paddingHorizontal: 8,
  },
  progressPill: {
    backgroundColor: "rgba(56, 189, 248, 0.1)",
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 14,
    marginTop: 12,
    borderWidth: 1,
    borderColor: "rgba(56, 189, 248, 0.2)",
  },
  progressPillText: {
    fontSize: 11,
    fontWeight: "600",
    color: "#38BDF8",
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
  actionsContainer: {
    marginTop: 28,
    gap: 14,
    alignItems: "center",
  },
  submitButton: {
    width: "100%",
    height: 52,
    backgroundColor: "#38BDF8",
    borderRadius: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  submitButtonPressed: {
    opacity: 0.9,
    transform: [{ scale: 0.99 }],
  },
  submitButtonDisabled: {
    opacity: 0.5,
  },
  submitButtonText: {
    fontSize: 16,
    fontWeight: "600",
    color: "#0F172A",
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
