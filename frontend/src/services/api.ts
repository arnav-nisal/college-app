import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
import { OnboardingPayload, TokenResponse, User } from "../types/auth";
import {
  ChatMessage,
  ConversationItem,
  ConversationListOut,
  ConversationMembersOut,
  CreateReportPayload,
  KeyBackupListOut,
  KeyBackupMethod,
  KeyBackupOut,
  MessageListOut,
  MessageReport,
  PublicKeyOut,
  ReactionToggleOut,
  ReportListOut,
  ReportStatus,
  SendMessagePayload,
  UserSearchListOut,
} from "../types/chat";

const TOKEN_KEY = "despu_auth_token";
const BASE_URL = (
  process.env.EXPO_PUBLIC_API_URL || "http://localhost:8000"
).replace(/\/$/, "");

export function getApiBaseUrl(): string {
  return BASE_URL;
}

export class ApiError extends Error {
  status: number;
  payload: unknown;

  constructor(message: string, status: number, payload?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.payload = payload;
  }
}

export async function getStoredToken(): Promise<string | null> {
  try {
    if (Platform.OS === "web") {
      return typeof window !== "undefined"
        ? window.localStorage.getItem(TOKEN_KEY)
        : null;
    }
    return await SecureStore.getItemAsync(TOKEN_KEY);
  } catch {
    return null;
  }
}

export async function saveStoredToken(token: string): Promise<void> {
  try {
    if (Platform.OS === "web") {
      if (typeof window !== "undefined") {
        window.localStorage.setItem(TOKEN_KEY, token);
      }
      return;
    }
    await SecureStore.setItemAsync(TOKEN_KEY, token);
  } catch (err) {
    console.warn("Failed to securely store auth token:", err);
  }
}

export async function removeStoredToken(): Promise<void> {
  try {
    if (Platform.OS === "web") {
      if (typeof window !== "undefined") {
        window.localStorage.removeItem(TOKEN_KEY);
      }
      return;
    }
    await SecureStore.deleteItemAsync(TOKEN_KEY);
  } catch (err) {
    console.warn("Failed to remove stored auth token:", err);
  }
}

function normalizeErrorMessage(status: number, data: unknown): string {
  if (data && typeof data === "object") {
    const payload = data as Record<string, unknown>;
    if (typeof payload.detail === "string") {
      return payload.detail;
    }
    if (Array.isArray(payload.detail)) {
      return payload.detail
        .map((item) => {
          if (item?.msg) {
            const loc = Array.isArray(item.loc) ? item.loc[item.loc.length - 1] : null;
            return loc ? `${String(loc)}: ${String(item.msg)}` : String(item.msg);
          }
          return JSON.stringify(item);
        })
        .join(", ");
    }
    if (typeof payload.message === "string") {
      return payload.message;
    }
  }

  if (status === 403) {
    return "Access restricted: Only official @despu.edu.in accounts are permitted.";
  }
  if (status === 409) {
    return "College ID / PRN is already registered to another account.";
  }
  if (status === 401) {
    return "Session expired or invalid token. Please sign in again.";
  }
  return `Request failed with status ${status}`;
}

async function request<T>(
  endpoint: string,
  options: RequestInit = {}
): Promise<T> {
  const token = await getStoredToken();
  const headers = new Headers(options.headers || {});
  headers.set("Content-Type", "application/json");

  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const url = `${BASE_URL}${endpoint.startsWith("/") ? endpoint : `/${endpoint}`}`;
  const REQUEST_TIMEOUT_MS = 25_000;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  let res: Response;
  try {
    res = await fetch(url, {
      ...options,
      headers,
      signal: options.signal ?? controller.signal,
    });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new ApiError(
        "Request timed out. The server may be waking up—please try again.",
        408,
        err
      );
    }
    throw new ApiError(
      "Network connection failed. Please check your internet or server connection.",
      0,
      err
    );
  } finally {
    clearTimeout(timeoutId);
  }

  let data: unknown = null;
  const contentType = res.headers.get("content-type");
  if (contentType && contentType.includes("application/json")) {
    try {
      data = await res.json();
    } catch {
      data = null;
    }
  } else {
    data = await res.text().catch(() => null);
  }

  if (!res.ok) {
    const errorMsg = normalizeErrorMessage(res.status, data);
    throw new ApiError(errorMsg, res.status, data);
  }

  return data as T;
}

export async function loginWithGoogle(
  idToken: string,
  portal: "student" | "faculty" = "student"
): Promise<TokenResponse> {
  return request<TokenResponse>("/auth/google", {
    method: "POST",
    body: JSON.stringify({ id_token: idToken, portal }),
  });
}

export async function loginAsDemoFaculty(
  resetOnboarding = false
): Promise<TokenResponse> {
  return request<TokenResponse>("/auth/demo-faculty-login", {
    method: "POST",
    body: JSON.stringify({ reset_onboarding: resetOnboarding }),
  });
}

export async function getCurrentUser(): Promise<User> {
  return request<User>("/users/me", {
    method: "GET",
  });
}

export async function completeOnboarding(
  payload: OnboardingPayload
): Promise<User> {
  return request<User>("/users/me/onboarding", {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

// ---------------------------------------------------------------------------
// Chat & E2EE API Endpoints
// ---------------------------------------------------------------------------

export async function uploadPublicKey(publicKey: string): Promise<PublicKeyOut> {
  return request<PublicKeyOut>("/chat/keys", {
    method: "PUT",
    body: JSON.stringify({ public_key: publicKey }),
  });
}

export async function fetchUserPublicKey(
  userId: string
): Promise<PublicKeyOut> {
  return request<PublicKeyOut>(`/chat/keys/${encodeURIComponent(userId)}`, {
    method: "GET",
  });
}

export async function upsertKeyBackup(payload: {
  method: KeyBackupMethod;
  wrapped_private_key: string;
  salt: string;
  prf_credential_id?: string | null;
}): Promise<KeyBackupOut> {
  return request<KeyBackupOut>("/chat/keys/backup", {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export async function fetchKeyBackups(): Promise<KeyBackupListOut> {
  return request<KeyBackupListOut>("/chat/keys/backup", {
    method: "GET",
  });
}

export async function updateDmSettings(
  dmEnabled: boolean
): Promise<{ dm_enabled: boolean }> {
  return request<{ dm_enabled: boolean }>("/chat/settings/dm", {
    method: "PATCH",
    body: JSON.stringify({ dm_enabled: dmEnabled }),
  });
}

export async function searchChatUsers(
  query: string,
  limit = 20
): Promise<UserSearchListOut> {
  const params = new URLSearchParams({
    q: query,
    limit: String(limit),
  });
  return request<UserSearchListOut>(`/chat/users/search?${params.toString()}`, {
    method: "GET",
  });
}

export async function fetchConversations(
  tab: "groups" | "dms"
): Promise<ConversationListOut> {
  return request<ConversationListOut>(`/chat/conversations?tab=${tab}`, {
    method: "GET",
  });
}

export async function getOrCreateDm(
  recipientId: string
): Promise<ConversationItem> {
  return request<ConversationItem>("/chat/conversations/dm", {
    method: "POST",
    body: JSON.stringify({ recipient_id: recipientId }),
  });
}

export async function createGroupOrBroadcast(payload: {
  type: "group" | "broadcast";
  title: string;
  member_ids?: string[];
  poster_ids?: string[];
}): Promise<ConversationItem> {
  return request<ConversationItem>("/chat/conversations/group", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function markConversationRead(
  conversationId: string
): Promise<{ conversation_id: string; last_read_at: string }> {
  return request<{ conversation_id: string; last_read_at: string }>(
    `/chat/conversations/${encodeURIComponent(conversationId)}/read`,
    { method: "POST" }
  );
}

export async function fetchMessages(
  conversationId: string,
  before?: string | null,
  limit = 50
): Promise<MessageListOut> {
  const params = new URLSearchParams({ limit: String(limit) });
  if (before) {
    params.set("before", before);
  }
  return request<MessageListOut>(
    `/chat/conversations/${encodeURIComponent(conversationId)}/messages?${params.toString()}`,
    { method: "GET" }
  );
}

export async function sendChatMessage(
  conversationId: string,
  payload: SendMessagePayload
): Promise<ChatMessage> {
  return request<ChatMessage>(
    `/chat/conversations/${encodeURIComponent(conversationId)}/messages`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    }
  );
}

export async function reportChatMessage(
  payload: CreateReportPayload
): Promise<MessageReport> {
  return request<MessageReport>("/chat/reports", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function fetchAdminReports(
  statusFilter?: ReportStatus
): Promise<ReportListOut> {
  const query = statusFilter ? `?status=${statusFilter}` : "";
  return request<ReportListOut>(`/chat/admin/reports${query}`, {
    method: "GET",
  });
}

export async function updateAdminReportStatus(
  reportId: string,
  status: ReportStatus
): Promise<MessageReport> {
  return request<MessageReport>(
    `/chat/admin/reports/${encodeURIComponent(reportId)}`,
    {
      method: "PATCH",
      body: JSON.stringify({ status }),
    }
  );
}

export async function deleteChatMessage(
  messageId: string,
  scope: "me" | "everyone"
): Promise<{ message_id: string; scope: "me" | "everyone"; deleted_at: string | null }> {
  return request<{
    message_id: string;
    scope: "me" | "everyone";
    deleted_at: string | null;
  }>(
    `/chat/messages/${encodeURIComponent(messageId)}?scope=${scope}`,
    { method: "DELETE" }
  );
}

export async function registerPushToken(payload: {
  expo_push_token: string;
  platform: "ios" | "android" | "web";
}): Promise<{ id: string; expo_push_token: string; platform: string }> {
  return request<{ id: string; expo_push_token: string; platform: string }>(
    "/chat/push-token",
    {
      method: "PUT",
      body: JSON.stringify(payload),
    }
  );
}

export async function unregisterPushToken(
  expoPushToken?: string
): Promise<void> {
  const qs = expoPushToken
    ? `?expo_push_token=${encodeURIComponent(expoPushToken)}`
    : "";
  await request<unknown>(`/chat/push-token${qs}`, {
    method: "DELETE",
  });
}

export async function testPushNotification(): Promise<{
  tokens_targeted: number;
  expo_response: unknown[];
}> {
  return request<{ tokens_targeted: number; expo_response: unknown[] }>(
    "/chat/push-token/test",
    {
      method: "POST",
    }
  );
}

export async function toggleMessageReaction(
  messageId: string,
  emoji: string
): Promise<ReactionToggleOut> {
  return request<ReactionToggleOut>(
    `/chat/messages/${encodeURIComponent(messageId)}/reaction`,
    {
      method: "PUT",
      body: JSON.stringify({ emoji }),
    }
  );
}

export async function updateConversationMute(
  conversationId: string,
  isMuted: boolean
): Promise<{ conversation_id: string; is_muted: boolean }> {
  return request<{ conversation_id: string; is_muted: boolean }>(
    `/chat/conversations/${encodeURIComponent(conversationId)}/mute`,
    {
      method: "PATCH",
      body: JSON.stringify({ is_muted: isMuted }),
    }
  );
}

export async function fetchConversationMembers(
  conversationId: string
): Promise<ConversationMembersOut> {
  return request<ConversationMembersOut>(
    `/chat/conversations/${encodeURIComponent(conversationId)}/members`,
    { method: "GET" }
  );
}

export async function addConversationMembers(
  conversationId: string,
  userIds: string[],
  role: "member" | "poster" | "admin" = "member"
): Promise<ConversationMembersOut> {
  return request<ConversationMembersOut>(
    `/chat/conversations/${encodeURIComponent(conversationId)}/members`,
    {
      method: "POST",
      body: JSON.stringify({ user_ids: userIds, role }),
    }
  );
}

export async function updateConversationMemberRole(
  conversationId: string,
  targetUserId: string,
  role: "member" | "poster" | "admin"
): Promise<ConversationMembersOut> {
  return request<ConversationMembersOut>(
    `/chat/conversations/${encodeURIComponent(conversationId)}/members/${encodeURIComponent(targetUserId)}`,
    {
      method: "PATCH",
      body: JSON.stringify({ role }),
    }
  );
}

export async function removeConversationMember(
  conversationId: string,
  targetUserId: string
): Promise<ConversationMembersOut> {
  return request<ConversationMembersOut>(
    `/chat/conversations/${encodeURIComponent(conversationId)}/members/${encodeURIComponent(targetUserId)}`,
    { method: "DELETE" }
  );
}
