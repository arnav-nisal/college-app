import "react-native-get-random-values";
import React, { useEffect } from "react";
import { ActivityIndicator, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { Stack, useRouter, useSegments } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { AuthProvider, useAuth } from "../context/AuthContext";
import { subscribeToNotificationTaps } from "../services/chatPush";

function RouteGate() {
  const { user, isLoading } = useAuth();
  const segments = useSegments();
  const router = useRouter();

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

  if (isLoading) {
    return (
      <View
        style={{
          flex: 1,
          justifyContent: "center",
          alignItems: "center",
          backgroundColor: "#0A0F1D",
        }}
      >
        <ActivityIndicator size="large" color="#38BDF8" />
      </View>
    );
  }

  return (
    <>
      <StatusBar style="light" />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="welcome" options={{ headerShown: false }} />
        <Stack.Screen name="role-select" options={{ headerShown: false }} />
        <Stack.Screen name="login" options={{ headerShown: false }} />
        <Stack.Screen name="faculty-login" options={{ headerShown: false }} />
        <Stack.Screen name="onboarding" options={{ headerShown: false }} />
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="chat/[id]" options={{ headerShown: false }} />
        <Stack.Screen
          name="moderation-reports"
          options={{ headerShown: false }}
        />
      </Stack>
    </>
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
