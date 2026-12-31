import React from "react";
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Image } from "expo-image";
import { Feather } from "@expo/vector-icons";
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  ReduceMotion,
} from "react-native-reanimated";

const SERIF_FONT = Platform.select({
  ios: "Georgia",
  android: "serif",
  default: "Georgia, serif",
});

const DASH_COUNT = 11;
const DISPLAY_VERSION = "0.5(beta)";
const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);

const fadeEnter = (delay: number, duration = 460) =>
  FadeIn.delay(delay)
    .duration(duration)
    .easing(EASE_OUT)
    .reduceMotion(ReduceMotion.System);

const riseEnter = (delay: number, duration = 480, offsetY = 12) =>
  FadeInDown.delay(delay)
    .duration(duration)
    .easing(EASE_OUT)
    .withInitialValues({
      opacity: 0,
      transform: [{ translateY: offsetY }],
    })
    .reduceMotion(ReduceMotion.System);

const logoEnter = FadeIn.delay(90)
  .duration(520)
  .easing(EASE_OUT)
  .reduceMotion(ReduceMotion.System);

export default function WelcomeScreen() {
  const router = useRouter();
  const { width, height } = useWindowDimensions();

  const isCompact = height < 720;
  const isTight = height < 660;

  const horizontalPadding = Math.round(Math.min(24, Math.max(18, width * 0.056)));
  const logoCardSize = Math.round(
    Math.min(166, Math.max(116, height * 0.19, width * 0.34))
  );
  // Cap logo card on very short wide screens so vertical layout never overflows.
  const clampedLogoSize = Math.min(logoCardSize, Math.round(height * 0.2));
  const ringSize = Math.round(clampedLogoSize * 1.56);
  const glowOuterSize = Math.round(clampedLogoSize * 1.38);
  const glowInnerSize = Math.round(clampedLogoSize * 1.18);
  const emblemStageHeight = Math.round(clampedLogoSize * 1.24);
  const logoRadius = Math.round(clampedLogoSize * 0.21);
  const watermarkSize = Math.round(
    Math.min(40, Math.max(28, width * 0.092, height * 0.042))
  );

  const welcomeSize = isTight ? 20 : isCompact ? 22 : 25;
  const titleSize = isTight ? 29 : isCompact ? 32 : 35;
  const subtitleSize = isTight ? 13.5 : isCompact ? 14 : 15;
  const ctaHeight = isTight ? 54 : isCompact ? 58 : 62;
  const ctaArrowSize = ctaHeight - 16;

  return (
    <SafeAreaView style={styles.safeArea} edges={["top", "bottom"]}>
      <ScrollView
        bounces={false}
        alwaysBounceVertical={false}
        overScrollMode="never"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.container,
          {
            paddingHorizontal: horizontalPadding,
            paddingTop: isTight ? 6 : 10,
            paddingBottom: isTight ? 10 : 18,
          },
        ]}
      >
        {/* Top Metadata & Visible Devanagari Watermark */}
        <Animated.View
          entering={fadeEnter(0, 420)}
          style={[
            styles.topMetaSection,
            { gap: isTight ? 10 : isCompact ? 16 : 24 },
          ]}
        >
          <View style={styles.topHeaderBlock}>
            <View pointerEvents="none" style={styles.cornerTopLeft} />
            <View pointerEvents="none" style={styles.cornerTopRight} />
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              style={[
                styles.topWatermark,
                {
                  fontSize: watermarkSize,
                  lineHeight: Math.round(watermarkSize * 1.35),
                },
              ]}
            >
              ज्ञानानुसन्धाने
            </Text>
            <Text numberOfLines={1} adjustsFontSizeToFit style={styles.estdText}>
              FOR THE STUDENTS • ESTD. 1884
            </Text>
          </View>

          <View style={styles.topEditorialRow}>
            <Text style={styles.editorialCapsLight}>UNION IS STRENGTH</Text>
            <Text style={styles.editorialItalicFaint}>
              lectures → labs → katta
            </Text>
          </View>
        </Animated.View>

        {/* Hero Logo Card & Copy */}
        <View style={styles.heroSection}>
          <Animated.View
            entering={logoEnter}
            style={[
              styles.emblemStage,
              {
                width: Math.min(width - horizontalPadding * 2, ringSize + 16),
                height: emblemStageHeight,
                marginBottom: isTight ? 6 : 12,
              },
            ]}
          >
            <View
              pointerEvents="none"
              style={[
                styles.concentricRing,
                {
                  width: ringSize,
                  height: ringSize,
                  borderRadius: ringSize / 2,
                },
              ]}
            />
            <View
              pointerEvents="none"
              style={[
                styles.glowOuter,
                {
                  width: glowOuterSize,
                  height: glowOuterSize,
                  borderRadius: glowOuterSize / 2,
                },
              ]}
            />
            <View
              pointerEvents="none"
              style={[
                styles.glowInner,
                {
                  width: glowInnerSize,
                  height: glowInnerSize,
                  borderRadius: glowInnerSize / 2,
                },
              ]}
            />

            <View
              pointerEvents="none"
              style={[
                styles.dotTopRight,
                {
                  top: Math.round(emblemStageHeight * 0.06),
                  right: Math.round((ringSize - clampedLogoSize) * 0.22),
                },
              ]}
            />
            <View
              pointerEvents="none"
              style={[
                styles.dotBottomLeft,
                {
                  bottom: Math.round(emblemStageHeight * 0.08),
                  left: Math.round((ringSize - clampedLogoSize) * 0.25),
                },
              ]}
            />

            <View
              style={[
                styles.logoCard,
                {
                  width: clampedLogoSize,
                  height: clampedLogoSize,
                  borderRadius: logoRadius,
                  padding: Math.round(clampedLogoSize * 0.075),
                },
              ]}
            >
              <Image
                source={require("../../assets/images/despu-logo.jpg")}
                style={styles.logoImage}
                contentFit="contain"
                accessibilityLabel="DESPU logo"
              />
            </View>
          </Animated.View>

          <Animated.View
            entering={riseEnter(170, 480, 12)}
            style={styles.heroCopyBlock}
          >
            <Text
              style={[
                styles.welcomePrefix,
                {
                  fontSize: welcomeSize,
                  lineHeight: Math.round(welcomeSize * 1.2),
                  marginBottom: isTight ? 2 : 4,
                },
              ]}
            >
              Welcome to
            </Text>
            <View
              style={[
                styles.brandRow,
                { marginBottom: isTight ? 6 : 10 },
              ]}
            >
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                style={[
                  styles.brandTitle,
                  {
                    fontSize: titleSize,
                    lineHeight: Math.round(titleSize * 1.15),
                  },
                ]}
              >
                DESPU Connect
              </Text>
              <View
                style={[
                  styles.brandAccentSquare,
                  { marginBottom: Math.round(titleSize * 0.2) },
                ]}
              />
            </View>
            <Text
              style={[
                styles.subtitle,
                {
                  fontSize: subtitleSize,
                  lineHeight: Math.round(subtitleSize * 1.5),
                },
              ]}
            >
              Where historic pursuit of knowledge{"\n"}
              meets your everyday engineering campus{"\n"}
              life.
            </Text>
          </Animated.View>
        </View>

        {/* Lower Editorial Texture + CTA + Footer */}
        <Animated.View
          entering={riseEnter(260, 500, 14)}
          style={[
            styles.bottomSection,
            { gap: isTight ? 12 : isCompact ? 14 : 18 },
          ]}
        >
          <View
            pointerEvents="none"
            style={[
              styles.editorialGrid,
              { gap: isTight ? 8 : isCompact ? 12 : 16 },
            ]}
          >
            <View style={styles.editorialRow}>
              <Text style={styles.editorialUltraFaint}>
                CLUBS // HACKATHONS
              </Text>
              <Text style={styles.editorialMutedCaps}>FOR THE STUDENTS</Text>
            </View>
            <View style={styles.editorialRow}>
              <Text style={styles.editorialItalicSoft}>
                campus life, simplified
              </Text>
              <Text style={styles.editorialUltraFaint}>
                RESULTS • EVENTS • FEED
              </Text>
            </View>
            <View style={styles.editorialRow}>
              <Text style={styles.editorialMutedCaps}>BUILT FOR STUDENTS</Text>
              <Text style={styles.editorialDevanagariSoft}>
                ज्ञानानुसन्धाने
              </Text>
            </View>
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Continue to Login"
            style={({ pressed }) => [
              styles.ctaButton,
              {
                height: ctaHeight,
                borderRadius: ctaHeight / 2,
              },
              pressed && styles.ctaButtonPressed,
            ]}
            onPress={() => router.push("/role-select")}
          >
            <View style={styles.ctaLeft}>
              <View style={styles.ctaDot} />
              <Text style={styles.ctaText}>Continue to Login</Text>
            </View>
            <View
              style={[
                styles.ctaArrowCircle,
                {
                  width: ctaArrowSize,
                  height: ctaArrowSize,
                  borderRadius: ctaArrowSize / 2,
                },
              ]}
            >
              <Feather name="arrow-up-right" size={20} color="#3B160A" />
            </View>
          </Pressable>

          <View style={[styles.footer, { gap: isTight ? 5 : 7 }]}>
            <View style={styles.dashRule}>
              {Array.from({ length: DASH_COUNT }).map((_, i) => (
                <View key={i} style={styles.dashSegment} />
              ))}
            </View>
            <Text style={styles.versionText}>
              {`v${DISPLAY_VERSION} • © SOET`}
            </Text>
            <Text style={styles.creditText}>
              Developed by Arnav Nisal under Prof. Shrida Kalamkar
            </Text>
          </View>
        </Animated.View>
      </ScrollView>
    </SafeAreaView>
  );
}

const PALETTE = {
  canvas: "#FBF7F0",
  cardWhite: "#FFFFFF",
  cardRim: "#FCF9F2",
  espresso: "#3F1A0D",
  espressoButton: "#421B0E",
  espressoPressed: "#33140A",
  amber: "#F6A631",
  amberAccent: "#E88D2B",
  cocoa: "#6C5849",
  cocoaSoft: "#745946",
  metaMuted: "#8D7C6D",
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: PALETTE.canvas,
  },
  container: {
    flexGrow: 1,
    justifyContent: "space-between",
    maxWidth: 480,
    width: "100%",
    alignSelf: "center",
  },
  topMetaSection: {
    position: "relative",
  },
  topHeaderBlock: {
    position: "relative",
    paddingHorizontal: 4,
    paddingTop: 4,
  },
  cornerTopLeft: {
    position: "absolute",
    top: 0,
    left: -6,
    width: 12,
    height: 12,
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderColor: "rgba(112, 88, 68, 0.24)",
  },
  cornerTopRight: {
    position: "absolute",
    top: 0,
    right: -6,
    width: 12,
    height: 12,
    borderTopWidth: 1,
    borderRightWidth: 1,
    borderColor: "rgba(112, 88, 68, 0.24)",
  },
  topWatermark: {
    fontWeight: "700",
    color: "rgba(92, 58, 36, 0.14)",
    letterSpacing: 0.6,
    paddingVertical: 1,
  },
  estdText: {
    fontSize: 9.5,
    fontWeight: "600",
    letterSpacing: 1.5,
    color: "rgba(112, 88, 68, 0.58)",
    textAlign: "right",
    marginTop: -2,
  },
  topEditorialRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 2,
  },
  editorialCapsLight: {
    fontSize: 9.5,
    fontWeight: "600",
    letterSpacing: 1.3,
    color: "rgba(112, 88, 68, 0.36)",
  },
  editorialItalicFaint: {
    fontFamily: SERIF_FONT,
    fontStyle: "italic",
    fontSize: 11,
    color: "rgba(112, 88, 68, 0.28)",
  },
  heroSection: {
    alignItems: "center",
  },
  heroCopyBlock: {
    alignItems: "center",
  },
  emblemStage: {
    alignItems: "center",
    justifyContent: "center",
  },
  concentricRing: {
    position: "absolute",
    borderWidth: 1,
    borderColor: "rgba(145, 110, 72, 0.08)",
  },
  glowOuter: {
    position: "absolute",
    backgroundColor: "rgba(246, 173, 55, 0.07)",
  },
  glowInner: {
    position: "absolute",
    backgroundColor: "rgba(246, 173, 55, 0.09)",
  },
  dotTopRight: {
    position: "absolute",
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: PALETTE.amber,
  },
  dotBottomLeft: {
    position: "absolute",
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: PALETTE.amber,
  },
  logoCard: {
    borderCurve: "continuous",
    backgroundColor: PALETTE.cardWhite,
    borderWidth: 5,
    borderColor: PALETTE.cardRim,
    alignItems: "center",
    justifyContent: "center",
    boxShadow:
      "0 18px 40px rgba(206, 138, 45, 0.18), 0 4px 12px rgba(63, 26, 13, 0.07)",
  },
  logoImage: {
    width: "100%",
    height: "100%",
  },
  welcomePrefix: {
    fontFamily: SERIF_FONT,
    fontStyle: "italic",
    color: PALETTE.cocoaSoft,
  },
  brandRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "center",
    maxWidth: "100%",
  },
  brandTitle: {
    fontWeight: "800",
    letterSpacing: -0.9,
    color: PALETTE.espresso,
    flexShrink: 1,
  },
  brandAccentSquare: {
    width: 6.5,
    height: 6.5,
    borderRadius: 1.5,
    backgroundColor: PALETTE.amber,
    marginLeft: 3,
  },
  subtitle: {
    color: PALETTE.cocoa,
    textAlign: "center",
    maxWidth: 320,
    fontWeight: "400",
  },
  bottomSection: {
    width: "100%",
  },
  editorialGrid: {
    paddingHorizontal: 2,
  },
  editorialRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  editorialUltraFaint: {
    fontSize: 9,
    fontWeight: "600",
    letterSpacing: 1.3,
    color: "rgba(112, 88, 68, 0.16)",
  },
  editorialMutedCaps: {
    fontSize: 9.5,
    fontWeight: "600",
    letterSpacing: 1.2,
    color: "rgba(112, 88, 68, 0.28)",
  },
  editorialItalicSoft: {
    fontFamily: SERIF_FONT,
    fontStyle: "italic",
    fontSize: 11.5,
    color: "rgba(112, 88, 68, 0.22)",
  },
  editorialDevanagariSoft: {
    fontSize: 14.5,
    fontWeight: "700",
    color: "rgba(112, 88, 68, 0.18)",
  },
  ctaButton: {
    width: "100%",
    backgroundColor: PALETTE.espressoButton,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingLeft: 24,
    paddingRight: 8,
    boxShadow:
      "0 12px 26px rgba(66, 27, 14, 0.22), 0 3px 8px rgba(66, 27, 14, 0.10)",
  },
  ctaButtonPressed: {
    backgroundColor: PALETTE.espressoPressed,
    transform: [{ scale: 0.985 }],
  },
  ctaLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  ctaDot: {
    width: 6.5,
    height: 6.5,
    borderRadius: 3.25,
    backgroundColor: PALETTE.amber,
  },
  ctaText: {
    fontSize: 16.5,
    fontWeight: "700",
    letterSpacing: -0.2,
    color: PALETTE.cardWhite,
  },
  ctaArrowCircle: {
    backgroundColor: PALETTE.amber,
    alignItems: "center",
    justifyContent: "center",
  },
  footer: {
    alignItems: "center",
    paddingTop: 2,
  },
  dashRule: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4.5,
    marginBottom: 2,
  },
  dashSegment: {
    width: 8,
    height: 2.5,
    borderRadius: 1,
    backgroundColor: PALETTE.amberAccent,
  },
  versionText: {
    fontSize: 9.5,
    fontWeight: "600",
    letterSpacing: 1.5,
    color: PALETTE.metaMuted,
    textAlign: "center",
  },
  creditText: {
    fontSize: 10.5,
    fontWeight: "500",
    color: PALETTE.cocoaSoft,
    textAlign: "center",
    lineHeight: 15,
  },
});
