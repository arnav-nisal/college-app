import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { AndroidImportance } from "expo-notifications";
import Constants from "expo-constants";
import { Platform } from "react-native";
import { registerPushToken, unregisterPushToken } from "./api";

let registeredTokenCache: string | null = null;
let handlerConfigured = false;

export function configureNotificationPresentation(): void {
  if (handlerConfigured || Platform.OS === "web") return;
  handlerConfigured = true;
  try {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: true,
      }),
    });
  } catch (err) {
    console.warn("Notification handler setup skipped:", err);
  }
}

export async function registerForChatPushNotifications(): Promise<
  string | null
> {
  if (Platform.OS === "web" || !Device.isDevice) {
    return null;
  }

  configureNotificationPresentation();

  try {
    if (Platform.OS === "android") {
      await Notifications.setNotificationChannelAsync("despu-messages", {
        name: "Campus Messages",
        importance: AndroidImportance.HIGH,
        vibrationPattern: [0, 200, 150, 200],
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
      return null;
    }

    const projectId =
      Constants?.expoConfig?.extra?.eas?.projectId ??
      Constants?.easConfig?.projectId;
    const tokenResult = projectId
      ? await Notifications.getExpoPushTokenAsync({ projectId })
      : await Notifications.getExpoPushTokenAsync();

    const expoPushToken = tokenResult.data;
    if (!expoPushToken) return null;

    registeredTokenCache = expoPushToken;
    await registerPushToken({
      expo_push_token: expoPushToken,
      platform: Platform.OS === "ios" ? "ios" : "android",
    });
    return expoPushToken;
  } catch (err) {
    // Fail gracefully if FCM / google-services.json is not yet configured
    console.warn("Push notification registration skipped:", err);
    return null;
  }
}

export async function unregisterChatPushNotifications(): Promise<void> {
  if (Platform.OS === "web") return;
  const token = registeredTokenCache;
  registeredTokenCache = null;
  try {
    await unregisterPushToken(token ?? undefined);
  } catch (err) {
    console.warn("Push token unregister skipped:", err);
  }
}

export function subscribeToNotificationTaps(
  onOpenConversation: (conversationId: string) => void
): () => void {
  if (Platform.OS === "web") {
    return () => {};
  }
  try {
    const sub = Notifications.addNotificationResponseReceivedListener(
      (response) => {
        const data = response?.notification?.request?.content?.data as
          | Record<string, unknown>
          | undefined;
        const convId = data?.conversation_id;
        if (typeof convId === "string" && convId.length > 0) {
          onOpenConversation(convId);
        }
      }
    );
    return () => sub.remove();
  } catch {
    return () => {};
  }
}
