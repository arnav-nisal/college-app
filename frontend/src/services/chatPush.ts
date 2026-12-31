import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { AndroidImportance } from "expo-notifications";
import Constants from "expo-constants";
import { Platform } from "react-native";
import {
  markConversationRead,
  registerPushToken,
  sendChatMessage,
  unregisterPushToken,
  updateConversationMute,
} from "./api";
import {
  updateConversationMutedInCache,
  upsertMessages,
} from "./chatDb";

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

export function getActiveConversationId(): string | null {
  return activeConversationId;
}

export function getPushDiagnostics(): PushDiagnostics {
  return { ...pushDiagnostics };
}

const MESSAGE_CATEGORY_ID = "despu_message_actions";
const BROADCAST_CATEGORY_ID = "despu_broadcast_actions";

export interface NotificationTapTarget {
  conversationId: string;
  type?: string;
  title?: string;
}

async function ensureNotificationCategory(): Promise<void> {
  if (Platform.OS === "web") return;
  try {
    await Notifications.setNotificationCategoryAsync(MESSAGE_CATEGORY_ID, [
      {
        identifier: "reply",
        buttonTitle: "Reply",
        textInput: {
          submitButtonTitle: "Send",
          placeholder: "Type a reply...",
        },
        options: {
          opensAppToForeground: false,
        },
      },
      {
        identifier: "mark_read",
        buttonTitle: "Mark as read",
        options: {
          opensAppToForeground: false,
        },
      },
      {
        identifier: "mute",
        buttonTitle: "Mute",
        options: {
          opensAppToForeground: false,
        },
      },
    ]);

    await Notifications.setNotificationCategoryAsync(BROADCAST_CATEGORY_ID, [
      {
        identifier: "mark_read",
        buttonTitle: "Mark as read",
        options: {
          opensAppToForeground: false,
        },
      },
      {
        identifier: "mute",
        buttonTitle: "Mute",
        options: {
          opensAppToForeground: false,
        },
      },
    ]);
  } catch (err) {
    console.warn("Notification category setup skipped:", err);
  }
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
        vibrationPattern: [0, 250, 250, 250],
        lightColor: "#F29D26",
      });
    }

    await ensureNotificationCategory();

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

async function handleNotificationResponse(
  response: Notifications.NotificationResponse | null,
  onOpenConversation: (target: NotificationTapTarget) => void
): Promise<void> {
  if (!response) return;
  const identifier = response.notification?.request?.identifier;
  if (identifier && identifier === lastHandledNotificationId) {
    return;
  }
  const data = response.notification?.request?.content?.data as
    | Record<string, unknown>
    | undefined;
  const convId = data?.conversation_id;
  if (typeof convId !== "string" || convId.length === 0) {
    return;
  }

  if (identifier) {
    lastHandledNotificationId = identifier;
  }

  const actionId = response.actionIdentifier;

  if (actionId === "reply") {
    const replyText = response.userText?.trim();
    if (replyText) {
      try {
        const sent = await sendChatMessage(convId, { plaintext: replyText });
        await upsertMessages([sent]);
        await markConversationRead(convId).catch(() => {});
      } catch (err) {
        console.warn("Inline notification reply failed:", err);
      }
    }
    if (identifier) {
      await Notifications.dismissNotificationAsync(identifier).catch(() => {});
    }
    return;
  }

  if (actionId === "mark_read") {
    try {
      await markConversationRead(convId);
    } catch (err) {
      console.warn("Notification mark-as-read failed:", err);
    }
    if (identifier) {
      await Notifications.dismissNotificationAsync(identifier).catch(() => {});
    }
    return;
  }

  if (actionId === "mute") {
    try {
      await updateConversationMute(convId, true);
      await updateConversationMutedInCache(convId, true);
    } catch (err) {
      console.warn("Notification mute failed:", err);
    }
    if (identifier) {
      await Notifications.dismissNotificationAsync(identifier).catch(() => {});
    }
    return;
  }

  const convType =
    typeof data?.conversation_type === "string"
      ? data.conversation_type
      : undefined;
  const convTitle =
    typeof data?.conversation_title === "string" && data.conversation_title.length > 0
      ? data.conversation_title
      : undefined;

  onOpenConversation({
    conversationId: convId,
    type: convType,
    title: convTitle,
  });
}

export function subscribeToNotificationTaps(
  onOpenConversation: (target: NotificationTapTarget) => void
): () => void {
  if (Platform.OS === "web") {
    return () => {};
  }
  try {
    void ensureNotificationCategory();

    void Notifications.getLastNotificationResponseAsync()
      .then((lastResponse) => {
        void handleNotificationResponse(lastResponse, onOpenConversation);
      })
      .catch(() => {});

    const sub = Notifications.addNotificationResponseReceivedListener(
      (response) => {
        void handleNotificationResponse(response, onOpenConversation);
      }
    );
    return () => sub.remove();
  } catch {
    return () => {};
  }
}
