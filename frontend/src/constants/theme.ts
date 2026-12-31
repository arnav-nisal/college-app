import { Platform } from "react-native";

export const SERIF_FONT = Platform.select({
  ios: "Georgia",
  android: "serif",
  default: "Georgia, serif",
});

export const DASH_COUNT = 9;

export const Colors = {
  // Core soft warm parchment surfaces (non-blinding warm stone-parchment hierarchy)
  bg: "#F3EEE6",           // main canvas
  bgElevated: "#F7F3EC",   // headers, tab bar, lifted chrome
  card: "#FCFAF6",         // softly warmed off-white cards (never stark #FFFFFF glare)
  cardHover: "#F4EEE4",    // pressed/active surface
  cardMuted: "#EBE5DA",    // inputs, wells, chips, recessed areas
  tabBar: "#F7F3EC",       // grounded parchment bottom tab bar
  parchmentLight: "#FBF7F0", // matches pre-login deck canvas

  // Borders & hairlines
  border: "#DFD7CA",
  borderSubtle: "#E9E2D7",

  // Text hierarchy (deep espresso -> cocoa -> stone)
  textPrimary: "#3F1A0D",
  textSecondary: "#6C5849",
  textMuted: "#8B796A",

  // Role & semantic accents
  // Student: Warm Amber
  primary: "#D9821E",        // accessible dark amber for text/icons on parchment
  primaryBright: "#F29D26",  // vibrant amber for dots, pills, CTA circles
  primaryDeep: "#B86B14",
  primarySoft: "rgba(242, 157, 38, 0.14)",
  primaryBorder: "rgba(217, 130, 30, 0.30)",

  // Faculty: Deep Espresso
  faculty: "#421B0E",
  facultyLight: "#6B3A24",
  facultySoft: "rgba(66, 27, 14, 0.08)",
  facultyBorder: "rgba(66, 27, 14, 0.22)",

  // HOD / Leadership: Warm Terracotta-Gold
  gold: "#A86217",
  goldLight: "#C47A24",
  goldSoft: "rgba(196, 122, 36, 0.14)",
  goldBorder: "rgba(168, 98, 23, 0.30)",

  // Success: Calm Forest Green
  emerald: "#2D6A4F",
  emeraldSoft: "rgba(45, 106, 79, 0.11)",
  emeraldBorder: "rgba(45, 106, 79, 0.26)",

  // Error / Danger: Muted Brick Red
  danger: "#B33A2B",
  dangerLight: "#9E2F21",
  dangerSoft: "rgba(179, 58, 43, 0.10)",
  dangerBorder: "rgba(179, 58, 43, 0.26)",

  // Super Admin / Moderation: Muted Burgundy
  rose: "#8B2C3B",
  roseSoft: "rgba(139, 44, 59, 0.10)",
  roseBorder: "rgba(139, 44, 59, 0.26)",

  white: "#FFFFFF",
  inkOnAccent: "#3B160A",  // dark espresso ink on amber fills
  inkOnDark: "#FBF7F0",    // warm off-white ink on deep espresso fills
  espressoPressed: "#33140A",
  dashAmber: "#E88D2B",
  watermark: "rgba(112, 88, 68, 0.24)",
  bracket: "rgba(112, 88, 68, 0.24)",
  scrim: "rgba(42, 20, 12, 0.42)",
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

export const CardElevation = {
  boxShadow:
    "0 8px 22px rgba(66, 27, 14, 0.06), 0 2px 6px rgba(66, 27, 14, 0.04)",
} as const;
