import { AppState, AppStateStatus } from "react-native";
import { getApiBaseUrl } from "./api";
import {
  clearCachedDecryptedTextForMessage,
  decryptMessageWithCache,
  getCachedDecryptedText,
  getLocalPrivateKey,
  getOrFetchPeerPublicKey,
} from "./chatCrypto";
import {
  applyReactionEventInCache,
  markCachedMessageDeleted,
  removeCachedConversation,
  updatePeerDmStatusInCache,
  updatePeerLastReadAtInCache,
  updatePeerOnlineStatusInCache,
  upsertMessages,
} from "./chatDb";
import type { ChatMessage, ChatRealtimeEvent } from "../types/chat";

type SocketListener = (event: ChatRealtimeEvent) => void;

const HEARTBEAT_INTERVAL_MS = 60_000;
const TYPING_THROTTLE_MS = 3_000;
const INITIAL_BACKOFF_MS = 1_000;
const MAX_BACKOFF_MS = 30_000;

class ChatSocketManager {
  private ws: WebSocket | null = null;
  private token: string | null = null;
  private userId: string | null = null;
  private shouldConnect = false;
  private isBackgrounded = false;
  private backoffMs = INITIAL_BACKOFF_MS;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private appStateSub: { remove: () => void } | null = null;
  private listeners = new Set<SocketListener>();
  private reconnectListeners = new Set<() => void>();
  private conversationListeners = new Map<string, Set<SocketListener>>();
  private lastTypingSentAt = new Map<string, number>();

  connect(token: string, userId: string): void {
    const credentialsChanged =
      this.token !== token || this.userId !== userId;
    this.token = token;
    this.userId = userId;
    this.shouldConnect = true;

    if (!this.appStateSub) {
      this.appStateSub = AppState.addEventListener(
        "change",
        this.handleAppStateChange
      );
    }

    if (credentialsChanged && this.ws) {
      this.cleanupSocket();
    }

    if (
      !this.ws ||
      (this.ws.readyState !== WebSocket.OPEN &&
        this.ws.readyState !== WebSocket.CONNECTING)
    ) {
      this.openSocket();
    }
  }

  disconnect(): void {
    this.shouldConnect = false;
    this.isBackgrounded = false;
    this.token = null;
    this.userId = null;
    this.backoffMs = INITIAL_BACKOFF_MS;
    this.lastTypingSentAt.clear();

    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.appStateSub) {
      this.appStateSub.remove();
      this.appStateSub = null;
    }
    this.cleanupSocket("logout");
  }

  subscribe(listener: SocketListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  subscribeReconnect(listener: () => void): () => void {
    this.reconnectListeners.add(listener);
    return () => {
      this.reconnectListeners.delete(listener);
    };
  }

  subscribeConversation(
    conversationId: string,
    listener: SocketListener
  ): () => void {
    let set = this.conversationListeners.get(conversationId);
    if (!set) {
      set = new Set<SocketListener>();
      this.conversationListeners.set(conversationId, set);
    }
    set.add(listener);
    return () => {
      const current = this.conversationListeners.get(conversationId);
      if (!current) return;
      current.delete(listener);
      if (current.size === 0) {
        this.conversationListeners.delete(conversationId);
      }
    };
  }

  joinConversation(conversationId: string): void {
    this.sendJson({
      type: "join_conversation",
      conversation_id: conversationId,
    });
  }

  sendTyping(conversationId: string): void {
    const now = Date.now();
    const last = this.lastTypingSentAt.get(conversationId) ?? 0;
    if (now - last < TYPING_THROTTLE_MS) {
      return;
    }
    this.lastTypingSentAt.set(conversationId, now);
    this.sendJson({
      type: "typing",
      conversation_id: conversationId,
    });
  }

  private handleAppStateChange = (nextState: AppStateStatus): void => {
    if (nextState === "background" || nextState === "inactive") {
      this.isBackgrounded = true;
      if (this.reconnectTimer) {
        clearTimeout(this.reconnectTimer);
        this.reconnectTimer = null;
      }
      this.cleanupSocket("background");
      return;
    }

    if (nextState === "active" && this.shouldConnect) {
      this.isBackgrounded = false;
      if (
        !this.ws ||
        (this.ws.readyState !== WebSocket.OPEN &&
          this.ws.readyState !== WebSocket.CONNECTING)
      ) {
        this.backoffMs = INITIAL_BACKOFF_MS;
        this.openSocket();
      }
      for (const listener of this.reconnectListeners) {
        listener();
      }
    }
  };

  private buildWsUrl(token: string): string {
    const base = getApiBaseUrl();
    const wsBase = base.startsWith("https://")
      ? base.replace(/^https:\/\//, "wss://")
      : base.replace(/^http:\/\//, "ws://");
    return `${wsBase}/ws/chat?token=${encodeURIComponent(token)}`;
  }

  private openSocket(): void {
    if (!this.shouldConnect || !this.token) return;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    const ws = new WebSocket(this.buildWsUrl(this.token));
    this.ws = ws;

    ws.onopen = () => {
      this.backoffMs = INITIAL_BACKOFF_MS;
      this.startHeartbeat();
    };

    ws.onmessage = (event) => {
      void this.handleIncomingRaw(event.data);
    };

    ws.onerror = () => {
      // Handled via onclose reconnect
    };

    ws.onclose = (event) => {
      this.stopHeartbeat();
      if (this.ws === ws) {
        this.ws = null;
      }
      // 4001 = invalid/expired JWT -> do not spin reconnect
      if (event.code === 4001) {
        this.shouldConnect = false;
        return;
      }
      if (this.shouldConnect) {
        this.scheduleReconnect();
      }
    };
  }

  private cleanupSocket(reason?: "background" | "logout"): void {
    this.stopHeartbeat();
    if (this.ws) {
      const target = this.ws;
      this.ws = null;
      if (reason && target.readyState === WebSocket.OPEN) {
        try {
          target.send(JSON.stringify({ type: "away" }));
        } catch {
          // Ignore send errors on closing socket
        }
      }
      target.onopen = null;
      target.onmessage = null;
      target.onerror = null;
      target.onclose = null;
      try {
        target.close(1000, reason);
      } catch {
        // Ignore close error
      }
    }
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.heartbeatTimer = setInterval(() => {
      this.sendJson({ type: "heartbeat" });
    }, HEARTBEAT_INTERVAL_MS);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer || !this.shouldConnect || this.isBackgrounded) return;
    const delay = this.backoffMs;
    this.backoffMs = Math.min(this.backoffMs * 2, MAX_BACKOFF_MS);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.openSocket();
    }, delay);
  }

  private sendJson(payload: Record<string, unknown>): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify(payload));
      } catch {
        // Ignore send errors on closing socket
      }
    }
  }

  private async handleIncomingRaw(raw: unknown): Promise<void> {
    if (typeof raw !== "string") return;
    let parsed: ChatRealtimeEvent;
    try {
      parsed = JSON.parse(raw) as ChatRealtimeEvent;
    } catch {
      return;
    }

    if (parsed.type === "new_message" && parsed.message) {
      const msg = await this.decryptIncomingMessageIfNeeded(parsed.message);
      await upsertMessages([msg]);
      const normalizedEvent: ChatRealtimeEvent = {
        ...parsed,
        message: msg,
      };
      const convSubs = this.conversationListeners.get(parsed.conversation_id);
      if (convSubs) {
        for (const listener of convSubs) {
          listener(normalizedEvent);
        }
      }
      for (const listener of this.listeners) {
        listener(normalizedEvent);
      }
      return;
    }

    if (parsed.type === "message_deleted" && parsed.message_id) {
      clearCachedDecryptedTextForMessage(parsed.message_id);
      await markCachedMessageDeleted(
        parsed.message_id,
        parsed.deleted_at,
        parsed.deleted_by
      );
      const convSubs = this.conversationListeners.get(parsed.conversation_id);
      if (convSubs) {
        for (const listener of convSubs) {
          listener(parsed);
        }
      }
      for (const listener of this.listeners) {
        listener(parsed);
      }
      return;
    }

    if (parsed.type === "user_dm_status" && parsed.user_id) {
      await updatePeerDmStatusInCache(parsed.user_id, parsed.dm_enabled);
      if (parsed.conversation_id) {
        const convSubs = this.conversationListeners.get(parsed.conversation_id);
        if (convSubs) {
          for (const listener of convSubs) {
            listener(parsed);
          }
        }
      }
      for (const listener of this.listeners) {
        listener(parsed);
      }
      return;
    }

    if (parsed.type === "presence_update" && parsed.user_id) {
      await updatePeerOnlineStatusInCache(parsed.user_id, parsed.is_online);
      if (parsed.conversation_id) {
        const convSubs = this.conversationListeners.get(parsed.conversation_id);
        if (convSubs) {
          for (const listener of convSubs) {
            listener(parsed);
          }
        }
      }
      for (const listener of this.listeners) {
        listener(parsed);
      }
      return;
    }

    if (parsed.type === "conversation_read" && parsed.conversation_id) {
      if (parsed.user_id && parsed.user_id !== this.userId) {
        await updatePeerLastReadAtInCache(
          parsed.conversation_id,
          parsed.last_read_at
        );
      }
      const convSubs = this.conversationListeners.get(parsed.conversation_id);
      if (convSubs) {
        for (const listener of convSubs) {
          listener(parsed);
        }
      }
      for (const listener of this.listeners) {
        listener(parsed);
      }
      return;
    }

    if (parsed.type === "message_reaction" && parsed.message_id) {
      await applyReactionEventInCache(
        parsed.message_id,
        parsed.reactions,
        parsed.user_id,
        parsed.user_emoji,
        this.userId
      );
      this.notifyListeners(parsed, parsed.conversation_id);
      return;
    }

    if (parsed.type === "conversation_members_updated") {
      this.notifyListeners(parsed, parsed.conversation_id);
      return;
    }

    if (parsed.type === "member_removed") {
      if (parsed.user_id === this.userId) {
        await removeCachedConversation(parsed.conversation_id);
      }
      this.notifyListeners(parsed, parsed.conversation_id);
      return;
    }

    if (parsed.type === "typing") {
      // Only notify listeners subscribed to this specific conversation to avoid inbox re-render storms
      const convSubs = this.conversationListeners.get(parsed.conversation_id);
      if (convSubs) {
        for (const listener of convSubs) {
          listener(parsed);
        }
      }
    }
  }

  private notifyListeners(
    event: ChatRealtimeEvent,
    conversationId?: string
  ): void {
    if (conversationId) {
      const convSubs = this.conversationListeners.get(conversationId);
      if (convSubs) {
        for (const listener of convSubs) {
          listener(event);
        }
      }
    }
    for (const listener of this.listeners) {
      listener(event);
    }
  }

  private async decryptIncomingMessageIfNeeded(
    msg: ChatMessage
  ): Promise<ChatMessage> {
    if (!msg.is_e2ee || !this.userId) {
      return msg;
    }
    const myPriv = await getLocalPrivateKey(this.userId);
    if (!myPriv) {
      return msg;
    }

    if (msg.sender_id === this.userId) {
      if (msg.body === null) {
        const cached = getCachedDecryptedText(msg.id);
        if (cached !== null) {
          return { ...msg, body: cached };
        }
      }
      return msg;
    }

    // For incoming E2EE message from another user, decrypt with sender's public key
    // and populate the shared plaintext cache.
    const senderPub = await getOrFetchPeerPublicKey(msg.sender_id);
    if (senderPub) {
      return decryptMessageWithCache({
        message: msg,
        peerPublicKeyB64: senderPub,
        myPrivateKey: myPriv,
      });
    }
    return msg;
  }
}

export const chatSocket = new ChatSocketManager();
