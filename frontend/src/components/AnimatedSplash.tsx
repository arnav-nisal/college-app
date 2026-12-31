import React, { useCallback, useEffect, useRef, useState } from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import * as SplashScreen from "expo-splash-screen";
import { Image } from "expo-image";
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);
const EASE_IN_OUT = Easing.bezier(0.77, 0, 0.175, 1);
const SERIF_FONT = Platform.select({
  ios: "Georgia",
  android: "serif",
  default: "Georgia, serif",
});
const DASH_COUNT = 9;

interface AnimatedSplashProps {
  isReady: boolean;
  onFinish: () => void;
}

export function AnimatedSplash({ isReady, onFinish }: AnimatedSplashProps) {
  const reducedMotion = useReducedMotion();
  const hasHiddenNative = useRef(false);
  const hasStartedExit = useRef(false);
  const [introDone, setIntroDone] = useState(false);

  const containerOpacity = useSharedValue(1);
  const warmBgOpacity = useSharedValue(0);
  const haloOpacity = useSharedValue(0);
  const haloScale = useSharedValue(0.86);
  const ringOpacity = useSharedValue(0);
  const ringScale = useSharedValue(0.9);
  const logoScale = useSharedValue(1);
  const metaOpacity = useSharedValue(0);
  const metaTranslateY = useSharedValue(reducedMotion ? 0 : 10);

  const handleLayout = useCallback(() => {
    if (hasHiddenNative.current) return;
    hasHiddenNative.current = true;
    SplashScreen.hideAsync().catch(() => {});
  }, []);

  useEffect(() => {
    if (reducedMotion) {
      warmBgOpacity.set(withTiming(1, { duration: 200 }));
      metaOpacity.set(withTiming(1, { duration: 220 }));
      const timer = setTimeout(() => setIntroDone(true), 280);
      return () => clearTimeout(timer);
    }

    warmBgOpacity.set(
      withTiming(1, { duration: 600, easing: EASE_IN_OUT })
    );
    haloOpacity.set(
      withDelay(60, withTiming(1, { duration: 560, easing: EASE_OUT }))
    );
    haloScale.set(
      withDelay(60, withTiming(1.06, { duration: 760, easing: EASE_OUT }))
    );
    ringOpacity.set(
      withDelay(110, withTiming(1, { duration: 520, easing: EASE_OUT }))
    );
    ringScale.set(
      withDelay(110, withTiming(1.04, { duration: 780, easing: EASE_OUT }))
    );
    logoScale.set(
      withSequence(
        withTiming(1.05, { duration: 360, easing: EASE_OUT }),
        withTiming(1, { duration: 340, easing: EASE_IN_OUT })
      )
    );
    metaOpacity.set(
      withDelay(240, withTiming(1, { duration: 420, easing: EASE_OUT }))
    );
    metaTranslateY.set(
      withDelay(240, withTiming(0, { duration: 460, easing: EASE_OUT }))
    );

    const timer = setTimeout(() => setIntroDone(true), 1050);
    return () => clearTimeout(timer);
  }, [
    reducedMotion,
    warmBgOpacity,
    haloOpacity,
    haloScale,
    ringOpacity,
    ringScale,
    logoScale,
    metaOpacity,
    metaTranslateY,
  ]);

  useEffect(() => {
    if (!isReady || !introDone || hasStartedExit.current) return;
    hasStartedExit.current = true;

    const exitDuration = reducedMotion ? 220 : 380;
    containerOpacity.set(
      withTiming(0, { duration: exitDuration, easing: EASE_OUT }, (done) => {
        if (done) {
          scheduleOnRN(onFinish);
        }
      })
    );
    if (!reducedMotion) {
      logoScale.set(
        withTiming(1.03, { duration: exitDuration, easing: EASE_OUT })
      );
    }
  }, [isReady, introDone, reducedMotion, containerOpacity, logoScale, onFinish]);

  const containerStyle = useAnimatedStyle(() => ({
    opacity: containerOpacity.get(),
  }));

  const warmBgStyle = useAnimatedStyle(() => ({
    opacity: warmBgOpacity.get(),
  }));

  const haloStyle = useAnimatedStyle(() => ({
    opacity: haloOpacity.get(),
    transform: [{ scale: haloScale.get() }],
  }));

  const ringStyle = useAnimatedStyle(() => ({
    opacity: ringOpacity.get(),
    transform: [{ scale: ringScale.get() }],
  }));

  const logoStyle = useAnimatedStyle(() => ({
    transform: [{ scale: logoScale.get() }],
  }));

  const metaStyle = useAnimatedStyle(() => ({
    opacity: metaOpacity.get(),
    transform: [{ translateY: metaTranslateY.get() }],
  }));

  return (
    <Animated.View
      onLayout={handleLayout}
      pointerEvents="auto"
      style={[StyleSheet.absoluteFill, styles.root, containerStyle]}
    >
      {/* Subtle parchment wash fading in over the native #FFFFFF splash canvas */}
      <Animated.View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, styles.warmCanvas, warmBgStyle]}
      />

      {/* Centered Logo Stage — matches native splash imageWidth: 200 pixel-for-pixel */}
      <View style={styles.centerStage}>
        <Animated.View pointerEvents="none" style={[styles.ring, ringStyle]} />
        <Animated.View
          pointerEvents="none"
          style={[styles.haloOuter, haloStyle]}
        />
        <Animated.View
          pointerEvents="none"
          style={[styles.haloInner, haloStyle]}
        />
        <Animated.View style={[styles.logoBox, logoStyle]}>
          <Image
            source={require("../../assets/images/splash-icon.png")}
            style={styles.logoImage}
            contentFit="contain"
            accessibilityLabel="DESPU Connect logo"
          />
        </Animated.View>
      </View>

      {/* Brand caption anchored beneath center so the logo never jumps on handoff */}
      <Animated.View pointerEvents="none" style={[styles.caption, metaStyle]}>
        <View style={styles.brandRow}>
          <Text style={styles.brandTitle}>DESPU Connect</Text>
          <View style={styles.brandSquare} />
        </View>
        <View style={styles.dashRule}>
          {Array.from({ length: DASH_COUNT }).map((_, i) => (
            <View key={i} style={styles.dashSegment} />
          ))}
        </View>
        <Text style={styles.motto}>
          <Text style={styles.mottoSanskrit}>ज्ञानानुसन्धाने</Text>
          <Text style={styles.mottoDivider}> — </Text>
          <Text style={styles.mottoEnglish}>In pursuit of knowledge</Text>
        </Text>
        <Text style={styles.version}>V0.5(BETA)</Text>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: {
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
    zIndex: 100,
  },
  warmCanvas: {
    backgroundColor: "#FBF7F0",
  },
  centerStage: {
    width: 260,
    height: 260,
    alignItems: "center",
    justifyContent: "center",
  },
  ring: {
    position: "absolute",
    width: 256,
    height: 256,
    borderRadius: 128,
    borderWidth: 1,
    borderColor: "rgba(145, 110, 72, 0.14)",
  },
  haloOuter: {
    position: "absolute",
    width: 232,
    height: 232,
    borderRadius: 116,
    backgroundColor: "rgba(246, 173, 55, 0.08)",
  },
  haloInner: {
    position: "absolute",
    width: 196,
    height: 196,
    borderRadius: 98,
    backgroundColor: "rgba(246, 173, 55, 0.11)",
  },
  logoBox: {
    width: 200,
    height: 200,
    borderRadius: 36,
    borderCurve: "continuous",
    overflow: "hidden",
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
  },
  logoImage: {
    width: 200,
    height: 200,
  },
  caption: {
    position: "absolute",
    bottom: 64,
    left: 24,
    right: 24,
    alignItems: "center",
    gap: 8,
  },
  brandRow: {
    flexDirection: "row",
    alignItems: "flex-end",
  },
  brandTitle: {
    fontSize: 22,
    fontWeight: "800",
    letterSpacing: -0.5,
    color: "#3F1A0D",
  },
  brandSquare: {
    width: 5,
    height: 5,
    borderRadius: 1,
    backgroundColor: "#F6A631",
    marginLeft: 2,
    marginBottom: 4,
  },
  dashRule: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  dashSegment: {
    width: 7,
    height: 2,
    borderRadius: 1,
    backgroundColor: "#E88D2B",
  },
  motto: {
    fontSize: 12,
    textAlign: "center",
  },
  mottoSanskrit: {
    fontWeight: "700",
    color: "#4B2315",
  },
  mottoDivider: {
    color: "#745946",
  },
  mottoEnglish: {
    fontFamily: SERIF_FONT,
    fontStyle: "italic",
    color: "#745946",
  },
  version: {
    fontSize: 9.5,
    fontWeight: "600",
    letterSpacing: 1.5,
    color: "#8D7C6D",
    marginTop: 2,
  },
});
