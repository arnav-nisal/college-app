import { AppState, AppStateStatus } from "react-native";
import { getApiBaseUrl } from "./api";
import {
  decryptDirectMessagePayload,
  getLocalPrivateKey,
  getOrFetchPeerPublicKey,
} from "./chatCrypto";
import { upsertMessages } from "./chatDb";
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
  private backoffMs = INITIAL_BACKOFF_MS;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private appStateSub: { remove: () => void } | null = null;
  private listeners = new Set<SocketListener>();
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
    this.cleanupSocket();
  }

  subscribe(listener: SocketListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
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
    if (nextState === "active" && this.shouldConnect) {
      if (
        !this.ws ||
        (this.ws.readyState !== WebSocket.OPEN &&
          this.ws.readyState !== WebSocket.CONNECTING)
      ) {
        this.backoffMs = INITIAL_BACKOFF_MS;
        this.openSocket();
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

  private cleanupSocket(): void {
    this.stopHeartbeat();
    if (this.ws) {
      const target = this.ws;
      this.ws = null;
      target.onopen = null;
      target.onmessage = null;
      target.onerror = null;
      target.onclose = null;
      try {
        target.close();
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
    if (this.reconnectTimer || !this.shouldConnect) return;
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
      for (const listener of this.listeners) {
        listener(normalizedEvent);
      }
      return;
    }

    if (parsed.type === "typing") {
      for (const listener of this.listeners) {
        listener(parsed);
      }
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

    // For incoming E2EE message from another user, decrypt with sender's public key.
    // Note: if sender is self (multi-device sync), decrypting requires peer's public key,
    // which is resolved in the active thread/inbox context if not already cached.
    if (msg.sender_id !== this.userId) {
      const senderPub = await getOrFetchPeerPublicKey(msg.sender_id);
      if (senderPub) {
        const res = decryptDirectMessagePayload({
          message: msg,
          peerPublicKeyB64: senderPub,
          myPrivateKey: myPriv,
        });
        if (res) {
          return { ...msg, body: res.plaintext };
        }
      }
    }
    return msg;
  }
}

export const chatSocket = new ChatSocketManager();
