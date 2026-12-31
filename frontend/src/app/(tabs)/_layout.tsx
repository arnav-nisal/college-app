import React, { useCallback, useEffect, useRef, useState } from "react";
import { Platform, StyleSheet } from "react-native";
import { Tabs } from "expo-router";
import * as Haptics from "expo-haptics";
import Animated, {
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { Colors } from "../../constants/theme";
import { getCachedConversations } from "../../services/chatDb";
import { chatSocket } from "../../services/chatSocket";

const TAB_EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);

function TabIcon({
  name,
  focusedName,
  focused,
}: {
  name: React.ComponentProps<typeof Ionicons>["name"];
  focusedName: React.ComponentProps<typeof Ionicons>["name"];
  focused: boolean;
}) {
  const scale = useSharedValue(focused ? 1 : 0.94);

  useEffect(() => {
    scale.set(
      withTiming(focused ? 1 : 0.94, {
        duration: 150,
        easing: TAB_EASE_OUT,
        reduceMotion: ReduceMotion.System,
      })
    );
  }, [focused, scale]);

  const animStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.get() }],
  }));

  return (
    <Animated.View
      style={[styles.iconPill, focused && styles.iconPillActive, animStyle]}
    >
      <Ionicons
        name={focused ? focusedName : name}
        size={22}
        color={focused ? Colors.textPrimary : Colors.textSecondary}
      />
    </Animated.View>
  );
}

export default function TabLayout() {
  const insets = useSafeAreaInsets();
  const [unreadMessagesCount, setUnreadMessagesCount] = useState(0);
  const mountedRef = useRef(true);

  const syncUnread = useCallback(async () => {
    try {
      const [groups, dms] = await Promise.all([
        getCachedConversations("groups"),
        getCachedConversations("dms"),
      ]);
      if (!mountedRef.current) return;
      const total = [...groups, ...dms].reduce(
        (sum, c) => sum + (c.unread_count || 0),
        0
      );
      setUnreadMessagesCount(total);
    } catch {
      // Ignore SQLite read errors before DB init
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    const rafId = requestAnimationFrame(() => {
      void syncUnread();
    });
    const unsubSocket = chatSocket.subscribe((event) => {
      if (event.type === "new_message" || event.type === "message_deleted") {
        void syncUnread();
      }
    });
    const unsubReconnect = chatSocket.subscribeReconnect(() => {
      void syncUnread();
    });
    return () => {
      mountedRef.current = false;
      cancelAnimationFrame(rafId);
      unsubSocket();
      unsubReconnect();
    };
  }, [syncUnread]);

  const bottomPadding = Math.max(
    insets.bottom,
    Platform.OS === "ios" ? 20 : 10
  );

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        animation: "none",
        tabBarStyle: {
          backgroundColor: Colors.tabBar,
          borderTopColor: Colors.border,
          borderTopWidth: 1,
          boxShadow: "0 -4px 16px rgba(66, 27, 14, 0.04)",
          height: 64 + bottomPadding,
          paddingBottom: bottomPadding,
          paddingTop: 6,
        },
        tabBarIconStyle: {
          width: 52,
          height: 32,
          marginBottom: 2,
        },
        tabBarActiveTintColor: Colors.textPrimary,
        tabBarInactiveTintColor: Colors.textSecondary,
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: "600",
          letterSpacing: 0.1,
        },
      }}
      screenListeners={({ navigation }) => ({
        tabPress: () => {
          void syncUnread();
          if (Platform.OS !== "web" && !navigation.isFocused()) {
            Haptics.selectionAsync().catch(() => {});
          }
        },
      })}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: "Home",
          tabBarIcon: ({ focused }) => (
            <TabIcon
              name="home-outline"
              focusedName="home"
              focused={focused}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="notices"
        options={{
          title: "Notices",
          tabBarIcon: ({ focused }) => (
            <TabIcon
              name="megaphone-outline"
              focusedName="megaphone"
              focused={focused}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="messages"
        options={{
          title: "Messages",
          tabBarBadge:
            unreadMessagesCount > 0
              ? unreadMessagesCount > 99
                ? "99+"
                : unreadMessagesCount
              : undefined,
          tabBarBadgeStyle: {
            backgroundColor: Colors.primaryBright,
            color: Colors.inkOnAccent,
            fontSize: 10,
            fontWeight: "700",
          },
          tabBarIcon: ({ focused }) => (
            <TabIcon
              name="chatbubbles-outline"
              focusedName="chatbubbles"
              focused={focused}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="exams"
        options={{
          title: "Exams",
          tabBarIcon: ({ focused }) => (
            <TabIcon
              name="calendar-outline"
              focusedName="calendar"
              focused={focused}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: "Profile",
          tabBarIcon: ({ focused }) => (
            <TabIcon
              name="person-outline"
              focusedName="person"
              focused={focused}
            />
          ),
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  iconPill: {
    width: 48,
    height: 30,
    borderRadius: 15,
    backgroundColor: "transparent",
    alignItems: "center",
    justifyContent: "center",
  },
  iconPillActive: {
    backgroundColor: "rgba(242, 157, 38, 0.22)",
  },
});
