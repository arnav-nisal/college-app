import { Platform } from "react-native";

export const Colors = {
  // Core academic navy surfaces
  bg: "#070B14",
  bgElevated: "#0D1424",
  card: "#111A2E",
  cardHover: "#16213A",
  cardMuted: "#0B1120",
  tabBar: "#0B1120",

  // Borders
  border: "#1E2B45",
  borderSubtle: "#162036",

  // Text hierarchy
  textPrimary: "#F8FAFC",
  textSecondary: "#94A3B8",
  textMuted: "#64748B",

  // Brand & semantic accents
  primary: "#38BDF8",
  primaryDeep: "#0284C7",
  primarySoft: "rgba(56, 189, 248, 0.12)",
  primaryBorder: "rgba(56, 189, 248, 0.28)",

  faculty: "#A855F7",
  facultyLight: "#C084FC",
  facultySoft: "rgba(168, 85, 247, 0.14)",
  facultyBorder: "rgba(168, 85, 247, 0.32)",

  gold: "#F59E0B",
  goldLight: "#FBBF24",
  goldSoft: "rgba(245, 158, 11, 0.14)",
  goldBorder: "rgba(245, 158, 11, 0.32)",

  emerald: "#10B981",
  emeraldSoft: "rgba(16, 185, 129, 0.14)",
  emeraldBorder: "rgba(16, 185, 129, 0.32)",

  danger: "#EF4444",
  dangerLight: "#FCA5A5",
  dangerSoft: "rgba(239, 68, 68, 0.12)",
  dangerBorder: "rgba(239, 68, 68, 0.32)",

  rose: "#F43F5E",
  roseSoft: "rgba(244, 63, 94, 0.14)",
  roseBorder: "rgba(244, 63, 94, 0.35)",

  white: "#FFFFFF",
  inkOnAccent: "#070B14",
} as const;

export const Radii = {
  sm: 10,
  md: 14,
  lg: 18,
  xl: 22,
  pill: 999,
} as const;

export const Spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
} as const;

export const Typography = {
  hero: {
    fontSize: 32,
    fontWeight: "800" as const,
    letterSpacing: -0.6,
  },
  h1: {
    fontSize: 24,
    fontWeight: "700" as const,
    letterSpacing: -0.4,
  },
  h2: {
    fontSize: 20,
    fontWeight: "700" as const,
    letterSpacing: -0.3,
  },
  title: {
    fontSize: 16,
    fontWeight: "700" as const,
  },
  body: {
    fontSize: 14,
    lineHeight: 20,
  },
  caption: {
    fontSize: 12,
    lineHeight: 17,
  },
  micro: {
    fontSize: 11,
    fontWeight: "600" as const,
  },
} as const;

export const CardElevation = Platform.select({
  ios: {
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.24,
    shadowRadius: 12,
  },
  android: {
    elevation: 4,
  },
  default: {},
});
