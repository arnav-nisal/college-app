import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { AndroidImportance } from "expo-notifications";
import Constants from "expo-constants";
import { Platform } from "react-native";
import { registerPushToken, unregisterPushToken } from "./api";

export type PushRegistrationStatus =
  | "idle"
  | "registered"
  | "denied"
  | "unavailable"
  | "error";

export interface PushDiagnostics {
  status: PushRegistrationStatus;
  error: string | null;
  tokenPreview: string | null;
}

let registeredTokenCache: string | null = null;
let activeConversationId: string | null = null;
let lastHandledNotificationId: string | null = null;
let pushDiagnostics: PushDiagnostics = {
  status: "idle",
  error: null,
  tokenPreview: null,
};

function maskToken(token: string): string {
  if (token.length <= 26) return token;
  return `${token.slice(0, 20)}...${token.slice(-6)}`;
}

if (Platform.OS !== "web") {
  try {
    Notifications.setNotificationHandler({
      handleNotification: async (notification) => {
        const data = notification?.request?.content?.data as
          | Record<string, unknown>
          | undefined;
        const incomingConvId =
          typeof data?.conversation_id === "string"
            ? data.conversation_id
            : null;
        const isCurrentChat =
          Boolean(activeConversationId) &&
          incomingConvId === activeConversationId;

        if (isCurrentChat) {
          return {
            shouldShowBanner: false,
            shouldShowList: false,
            shouldPlaySound: false,
            shouldSetBadge: false,
          };
        }

        return {
          shouldShowBanner: true,
          shouldShowList: true,
          shouldPlaySound: true,
          shouldSetBadge: true,
        };
      },
    });
  } catch (err) {
    console.warn("Notification handler setup skipped:", err);
  }
}

export function setActiveConversationId(conversationId: string | null): void {
  activeConversationId = conversationId;
}

export function getPushDiagnostics(): PushDiagnostics {
  return { ...pushDiagnostics };
}

export async function registerForPushNotificationsAsync(): Promise<
  string | null
> {
  if (Platform.OS === "web") {
    pushDiagnostics = {
      status: "unavailable",
      error: "Push notifications are not supported on web.",
      tokenPreview: null,
    };
    return null;
  }

  if (!Device.isDevice) {
    pushDiagnostics = {
      status: "unavailable",
      error: "Physical device required for push notifications.",
      tokenPreview: null,
    };
    return null;
  }

  try {
    if (Platform.OS === "android") {
      await Notifications.setNotificationChannelAsync("despu-messages", {
        name: "Campus Messages",
        importance: AndroidImportance.MAX,
        sound: "default",
        vibrationPattern: [0, 250, 250, 250],
        lightColor: "#38BDF8",
      });
    }

    const { status: existingStatus } =
      await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;
    if (existingStatus !== "granted") {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }
    if (finalStatus !== "granted") {
      pushDiagnostics = {
        status: "denied",
        error: "Notification permission was denied.",
        tokenPreview: null,
      };
      return null;
    }

    const projectId =
      Constants?.expoConfig?.extra?.eas?.projectId ??
      Constants?.easConfig?.projectId;
    const tokenResult = projectId
      ? await Notifications.getExpoPushTokenAsync({ projectId })
      : await Notifications.getExpoPushTokenAsync();

    const expoPushToken = tokenResult.data;
    if (!expoPushToken) {
      pushDiagnostics = {
        status: "error",
        error: "Expo returned an empty push token.",
        tokenPreview: null,
      };
      return null;
    }

    registeredTokenCache = expoPushToken;
    await registerPushToken({
      expo_push_token: expoPushToken,
      platform: Platform.OS === "ios" ? "ios" : "android",
    });
    pushDiagnostics = {
      status: "registered",
      error: null,
      tokenPreview: maskToken(expoPushToken),
    };
    return expoPushToken;
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Push registration failed.";
    pushDiagnostics = {
      status: "error",
      error: message,
      tokenPreview: null,
    };
    console.warn("Push notification registration failed:", message);
    return null;
  }
}

export const registerForChatPushNotifications =
  registerForPushNotificationsAsync;

export async function unregisterChatPushNotifications(): Promise<void> {
  if (Platform.OS === "web") return;
  const token = registeredTokenCache;
  registeredTokenCache = null;
  pushDiagnostics = {
    status: "idle",
    error: null,
    tokenPreview: null,
  };
  try {
    await unregisterPushToken(token ?? undefined);
  } catch (err) {
    console.warn("Push token unregister skipped:", err);
  }
}

function handleNotificationResponse(
  response: Notifications.NotificationResponse | null,
  onOpenConversation: (conversationId: string) => void
): void {
  if (!response) return;
  const identifier = response.notification?.request?.identifier;
  if (identifier && identifier === lastHandledNotificationId) {
    return;
  }
  const data = response.notification?.request?.content?.data as
    | Record<string, unknown>
    | undefined;
  const convId = data?.conversation_id;
  if (typeof convId === "string" && convId.length > 0) {
    if (identifier) {
      lastHandledNotificationId = identifier;
    }
    onOpenConversation(convId);
  }
}

export function subscribeToNotificationTaps(
  onOpenConversation: (conversationId: string) => void
): () => void {
  if (Platform.OS === "web") {
    return () => {};
  }
  try {
    void Notifications.getLastNotificationResponseAsync()
      .then((lastResponse) => {
        handleNotificationResponse(lastResponse, onOpenConversation);
      })
      .catch(() => {});

    const sub = Notifications.addNotificationResponseReceivedListener(
      (response) => {
        handleNotificationResponse(response, onOpenConversation);
      }
    );
    return () => sub.remove();
  } catch {
    return () => {};
  }
}
