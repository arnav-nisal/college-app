export type UserRole = "student" | "staff" | "head" | "super_admin";
export type AccountType = "student" | "faculty";
export type FacultyCategory = "teaching" | "non_teaching" | "leadership";

export interface FacultyProfile {
  user_id: string;
  access_level: number;
  requested_level: number | null;
  faculty_category: FacultyCategory | string;
  designation: string | null;
  school: string | null;
  department: string | null;
  employee_id: string | null;
  office_location: string | null;
  level_updated_by: string | null;
  level_updated_at: string | null;
  updated_at: string;
}

export interface User {
  id: string;
  google_sub: string;
  email: string;
  full_name: string;
  avatar_url: string | null;
  role: UserRole | string;
  account_type: AccountType;
  access_level: number;
  college_id: string | null;
  program: string | null;
  department: string | null;
  academic_year: string | null;
  semester: string | null;
  division: string | null;
  bio: string | null;
  dm_enabled: boolean;
  hide_notification_previews?: boolean;
  silence_student_notifications_after_hours?: boolean;
  is_profile_complete: boolean;
  created_at: string;
  updated_at: string;
  faculty_profile?: FacultyProfile | null;
}

export interface TokenResponse {
  access_token: string;
  token_type: string;
  is_profile_complete: boolean;
  user: User;
}

export interface OnboardingPayload {
  college_id?: string | null;
  program?: string | null;
  department?: string;
  academic_year?: string | null;
  semester?: string | null;
  division?: string | null;
  bio?: string | null;
  dm_enabled?: boolean;
  silence_student_notifications_after_hours?: boolean;
  faculty_category?: FacultyCategory;
  designation?: string | null;
  school?: string | null;
  employee_id?: string | null;
  office_location?: string | null;
  requested_level?: number | null;
}
