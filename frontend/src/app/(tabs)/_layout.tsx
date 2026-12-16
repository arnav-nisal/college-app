import React, { useEffect, useState } from "react";
import { Platform } from "react-native";
import { Tabs } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { Colors } from "../../constants/theme";
import { getCachedConversations } from "../../services/chatDb";
import { chatSocket } from "../../services/chatSocket";

export default function TabLayout() {
  const insets = useSafeAreaInsets();
  const [unreadMessagesCount, setUnreadMessagesCount] = useState(0);

  useEffect(() => {
    let active = true;
    const syncUnread = async () => {
      try {
        const [groups, dms] = await Promise.all([
          getCachedConversations("groups"),
          getCachedConversations("dms"),
        ]);
        if (!active) return;
        const total = [...groups, ...dms].reduce(
          (sum, c) => sum + (c.unread_count || 0),
          0
        );
        setUnreadMessagesCount(total);
      } catch {
        // Ignore SQLite read errors before DB init
      }
    };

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
      active = false;
      cancelAnimationFrame(rafId);
      unsubSocket();
      unsubReconnect();
    };
  }, []);

  const bottomPadding = Math.max(
    insets.bottom,
    Platform.OS === "ios" ? 20 : 10
  );

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarStyle: {
          backgroundColor: Colors.tabBar,
          borderTopColor: Colors.border,
          borderTopWidth: 1,
          height: 56 + bottomPadding,
          paddingBottom: bottomPadding,
          paddingTop: 8,
        },
        tabBarActiveTintColor: Colors.primary,
        tabBarInactiveTintColor: Colors.textMuted,
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: "600",
          letterSpacing: 0.1,
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: "Home",
          tabBarIcon: ({ color, focused }) => (
            <Ionicons
              name={focused ? "home" : "home-outline"}
              size={22}
              color={color ? String(color) : undefined}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="notices"
        options={{
          title: "Notices",
          tabBarIcon: ({ color, focused }) => (
            <Ionicons
              name={focused ? "megaphone" : "megaphone-outline"}
              size={22}
              color={color ? String(color) : undefined}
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
            backgroundColor: Colors.primary,
            color: Colors.inkOnAccent,
            fontSize: 10,
            fontWeight: "700",
          },
          tabBarIcon: ({ color, focused }) => (
            <Ionicons
              name={focused ? "chatbubbles" : "chatbubbles-outline"}
              size={22}
              color={color ? String(color) : undefined}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="exams"
        options={{
          title: "Exams",
          tabBarIcon: ({ color, focused }) => (
            <Ionicons
              name={focused ? "calendar" : "calendar-outline"}
              size={22}
              color={color ? String(color) : undefined}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: "Profile",
          tabBarIcon: ({ color, focused }) => (
            <Ionicons
              name={focused ? "person" : "person-outline"}
              size={22}
              color={color ? String(color) : undefined}
            />
          ),
        }}
      />
    </Tabs>
  );
}
