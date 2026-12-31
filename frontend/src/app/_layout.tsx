import "react-native-get-random-values";
import React, { useCallback, useEffect, useState } from "react";
import { Platform, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { useReducedMotion } from "react-native-reanimated";
import { Stack, useRouter, useSegments } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { AuthProvider, useAuth } from "../context/AuthContext";
import { AnimatedSplash } from "../components/AnimatedSplash";
import { Colors } from "../constants/theme";
import { subscribeToNotificationTaps } from "../services/chatPush";

SplashScreen.preventAutoHideAsync().catch(() => {});

function RouteGate() {
  const { user, isLoading } = useAuth();
  const segments = useSegments();
  const router = useRouter();
  const [splashDone, setSplashDone] = useState(false);
  const handleSplashFinish = useCallback(() => setSplashDone(true), []);
  const reducedMotion = useReducedMotion();
  const warmPushAnimation = reducedMotion
    ? "fade"
    : Platform.OS === "ios"
      ? "default"
      : "slide_from_right";

  useEffect(() => {
    if (isLoading) return;

    const currentSegment = segments[0] as string | undefined;
    const isPublicAuthRoute =
      currentSegment === "welcome" ||
      currentSegment === "role-select" ||
      currentSegment === "login" ||
      currentSegment === "faculty-login";

    if (!user) {
      if (!isPublicAuthRoute) {
        router.replace("/welcome");
      }
    } else if (!user.is_profile_complete) {
      if (currentSegment !== "onboarding") {
        router.replace("/onboarding");
      }
    } else {
      if (isPublicAuthRoute || currentSegment === "onboarding") {
        router.replace("/(tabs)");
      }
    }
  }, [user, isLoading, segments, router]);

  useEffect(() => {
    if (!user || !user.is_profile_complete) return undefined;
    return subscribeToNotificationTaps(({ conversationId, type, title }) => {
      router.push({
        pathname: "/chat/[id]",
        params: {
          id: conversationId,
          ...(type ? { type } : {}),
          ...(title ? { title } : {}),
        },
      });
    });
  }, [user, router]);

  return (
    <View style={{ flex: 1, backgroundColor: Colors.parchmentLight }}>
      <StatusBar style="dark" />
      {!isLoading && (
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: Colors.bg },
          }}
        >
          <Stack.Screen
            name="welcome"
            options={{
              animation: "fade",
              animationDuration: 260,
              contentStyle: { backgroundColor: Colors.parchmentLight },
            }}
          />
          <Stack.Screen
            name="role-select"
            options={{
              animation: warmPushAnimation,
              contentStyle: { backgroundColor: Colors.parchmentLight },
            }}
          />
          <Stack.Screen
            name="login"
            options={{
              animation: warmPushAnimation,
              contentStyle: { backgroundColor: Colors.parchmentLight },
            }}
          />
          <Stack.Screen
            name="faculty-login"
            options={{
              animation: warmPushAnimation,
              contentStyle: { backgroundColor: Colors.parchmentLight },
            }}
          />
          <Stack.Screen
            name="onboarding"
            options={{
              animation: "fade",
              contentStyle: { backgroundColor: Colors.bg },
            }}
          />
          <Stack.Screen
            name="(tabs)"
            options={{
              animation: "fade",
              contentStyle: { backgroundColor: Colors.bg },
            }}
          />
          <Stack.Screen
            name="chat/[id]"
            options={{
              animation: warmPushAnimation,
              contentStyle: { backgroundColor: Colors.bg },
            }}
          />
          <Stack.Screen
            name="moderation-reports"
            options={{
              animation: warmPushAnimation,
              contentStyle: { backgroundColor: Colors.bg },
            }}
          />
        </Stack>
      )}
      {!splashDone && (
        <AnimatedSplash isReady={!isLoading} onFinish={handleSplashFinish} />
      )}
    </View>
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <AuthProvider>
        <RouteGate />
      </AuthProvider>
    </GestureHandlerRootView>
  );
}
