export const SOET_DEPARTMENT = "School of Engineering & Technology (SOET)";

export const SOET_PROGRAMS = [
  "B.Tech Computer Science & Engineering",
  "B.Tech CSE (AI & Data Science)",
  "B.Tech Electronics & Communication",
  "B.Tech ECE (AI & Machine Learning)",
] as const;

export const SOET_YEARS = [
  "First Year",
  "Second Year",
  "Third Year",
  "Fourth Year",
] as const;

export const SOET_SEMESTER_MAP: Record<string, readonly string[]> = {
  "First Year": ["Semester 1", "Semester 2"],
  "Second Year": ["Semester 3", "Semester 4"],
  "Third Year": ["Semester 5", "Semester 6"],
  "Fourth Year": ["Semester 7", "Semester 8"],
};

export const SOET_DIVISIONS = ["Div A", "Div B", "Div C", "Div D"] as const;
