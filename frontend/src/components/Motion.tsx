import React, { useEffect } from "react";
import {
  Platform,
  Pressable,
  type PressableProps,
  type StyleProp,
  StyleSheet,
  View,
  type ViewProps,
  type ViewStyle,
} from "react-native";
import * as Haptics from "expo-haptics";
import Animated, {
  cancelAnimation,
  FadeInDown,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { Colors } from "../constants/theme";

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export interface ScalePressableProps extends Omit<PressableProps, "style"> {
  style?: StyleProp<ViewStyle>;
  pressedScale?: number;
  haptic?: boolean;
}

export function ScalePressable({
  children,
  style,
  pressedScale = 0.97,
  haptic = false,
  disabled,
  onPressIn,
  onPressOut,
  ...rest
}: ScalePressableProps) {
  const scale = useSharedValue(1);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  return (
    <AnimatedPressable
      {...rest}
      disabled={disabled}
      style={[style, animatedStyle]}
      onPressIn={(e) => {
        if (!disabled) {
          scale.set(
            withSpring(pressedScale, {
              damping: 18,
              stiffness: 320,
            })
          );
          if (haptic && Platform.OS !== "web") {
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(
              () => {}
            );
          }
        }
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        scale.set(
          withSpring(1, {
            damping: 18,
            stiffness: 260,
          })
        );
        onPressOut?.(e);
      }}
    >
      {children}
    </AnimatedPressable>
  );
}

export interface FadeInViewProps extends ViewProps {
  index?: number;
  stepMs?: number;
}

export function FadeInView({
  children,
  index = 0,
  stepMs = 35,
  style,
  ...rest
}: FadeInViewProps) {
  const cappedIndex = Math.min(Math.max(index, 0), 6);
  return (
    <Animated.View
      {...rest}
      entering={FadeInDown.delay(cappedIndex * stepMs)
        .duration(260)
        .springify()
        .damping(18)}
      style={style}
    >
      {children}
    </Animated.View>
  );
}

function PulsingDot({ delayMs }: { delayMs: number }) {
  const opacity = useSharedValue(0.35);
  const translateY = useSharedValue(0);

  useEffect(() => {
    opacity.value = withDelay(
      delayMs,
      withRepeat(
        withSequence(
          withTiming(1, { duration: 360 }),
          withTiming(0.35, { duration: 360 })
        ),
        -1,
        false
      )
    );
    translateY.value = withDelay(
      delayMs,
      withRepeat(
        withSequence(
          withTiming(-2.5, { duration: 360 }),
          withTiming(0, { duration: 360 })
        ),
        -1,
        false
      )
    );
    return () => {
      cancelAnimation(opacity);
      cancelAnimation(translateY);
    };
  }, [delayMs, opacity, translateY]);

  const dotStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: translateY.value }],
  }));

  return <Animated.View style={[styles.dot, dotStyle]} />;
}

export function TypingDots() {
  return (
    <View style={styles.dotsRow}>
      <PulsingDot delayMs={0} />
      <PulsingDot delayMs={140} />
      <PulsingDot delayMs={280} />
    </View>
  );
}

const styles = StyleSheet.create({
  dotsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingTop: 1,
  },
  dot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: Colors.primary,
  },
});
