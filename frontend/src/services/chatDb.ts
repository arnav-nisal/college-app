import type {
  ChatMessage,
  ConversationItem,
  ReactionSummary,
} from "../types/chat";

// Pure in-memory fallback for Web where expo-sqlite WASM is not bundled
const webConvCache = new Map<string, ConversationItem[]>();
const webMsgCache = new Map<string, ChatMessage[]>();
const webKeyCache = new Map<string, string>();

export async function initChatDb(): Promise<void> {
  // No-op on web
}

export async function upsertConversations(
  tab: "groups" | "dms",
  conversations: ConversationItem[]
): Promise<void> {
  webConvCache.set(tab, conversations);
}

export async function getCachedConversations(
  tab: "groups" | "dms"
): Promise<ConversationItem[]> {
  return webConvCache.get(tab) ?? [];
}

export async function updatePeerDmStatusInCache(
  peerUserId: string,
  dmEnabled: boolean
): Promise<void> {
  for (const [tabKey, list] of webConvCache.entries()) {
    let changed = false;
    const next = list.map((c) => {
      if ((c.peer_user_id ?? c.peer?.id) !== peerUserId) return c;
      changed = true;
      return {
        ...c,
        peer_dm_enabled: dmEnabled,
        peer: c.peer ? { ...c.peer, dm_enabled: dmEnabled } : null,
      };
    });
    if (changed) {
      webConvCache.set(tabKey, next);
    }
  }
}

export async function updatePeerOnlineStatusInCache(
  peerUserId: string,
  isOnline: boolean
): Promise<void> {
  for (const [tabKey, list] of webConvCache.entries()) {
    let changed = false;
    const next = list.map((c) => {
      if ((c.peer_user_id ?? c.peer?.id) !== peerUserId) return c;
      changed = true;
      return {
        ...c,
        peer_is_online: isOnline,
      };
    });
    if (changed) {
      webConvCache.set(tabKey, next);
    }
  }
}

export async function updatePeerLastReadAtInCache(
  conversationId: string,
  lastReadAt: string
): Promise<void> {
  for (const [tabKey, list] of webConvCache.entries()) {
    let changed = false;
    const next = list.map((c) => {
      if (c.id !== conversationId) return c;
      changed = true;
      return {
        ...c,
        peer_last_read_at: lastReadAt,
      };
    });
    if (changed) {
      webConvCache.set(tabKey, next);
    }
  }
}

export async function upsertMessages(messages: ChatMessage[]): Promise<void> {
  if (messages.length === 0) return;
  for (const msg of messages) {
    const list = webMsgCache.get(msg.conversation_id) ?? [];
    const idx = list.findIndex((m) => m.id === msg.id);
    if (idx >= 0) {
      list[idx] = msg;
    } else {
      list.push(msg);
    }
    list.sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
    webMsgCache.set(msg.conversation_id, list);
  }
}

export async function getCachedMessages(
  conversationId: string,
  limit = 50
): Promise<ChatMessage[]> {
  return (webMsgCache.get(conversationId) ?? []).slice(0, limit);
}

export async function upsertPublicKey(
  userId: string,
  publicKey: string,
  _updatedAt: string
): Promise<void> {
  void _updatedAt;
  webKeyCache.set(userId, publicKey);
}

export async function getCachedPublicKey(
  userId: string
): Promise<string | null> {
  return webKeyCache.get(userId) ?? null;
}

export async function clearChatCache(): Promise<void> {
  webConvCache.clear();
  webMsgCache.clear();
  webKeyCache.clear();
}

export async function deleteCachedMessage(messageId: string): Promise<void> {
  for (const [convId, list] of webMsgCache.entries()) {
    const filtered = list.filter((m) => m.id !== messageId);
    if (filtered.length !== list.length) {
      webMsgCache.set(convId, filtered);
    }
  }
}

export async function markCachedMessageDeleted(
  messageId: string,
  deletedAt: string,
  deletedBy: string
): Promise<void> {
  for (const [convId, list] of webMsgCache.entries()) {
    const idx = list.findIndex((m) => m.id === messageId);
    if (idx >= 0) {
      const updated = [...list];
      updated[idx] = {
        ...updated[idx],
        body: null,
        body_ciphertext: "",
        wrapped_msg_key: null,
        key_nonce: null,
        body_nonce: null,
        franking_tag: null,
        attachments: [],
        deleted_at: deletedAt,
        deleted_by: deletedBy,
      };
      webMsgCache.set(convId, updated);
    }
  }
}

export async function updateCachedMessageReactions(
  messageId: string,
  reactions: ReactionSummary[]
): Promise<void> {
  for (const [convId, list] of webMsgCache.entries()) {
    const idx = list.findIndex((m) => m.id === messageId);
    if (idx >= 0) {
      const updated = [...list];
      updated[idx] = { ...updated[idx], reactions };
      webMsgCache.set(convId, updated);
    }
  }
}

export async function applyReactionEventInCache(
  messageId: string,
  reactions: { emoji: string; count: number }[],
  actorUserId: string,
  actorEmoji: string | null,
  currentUserId: string | null
): Promise<void> {
  for (const [convId, list] of webMsgCache.entries()) {
    const idx = list.findIndex((m) => m.id === messageId);
    if (idx >= 0) {
      const prevMine = new Set(
        (list[idx].reactions ?? [])
          .filter((r) => r.reacted_by_me)
          .map((r) => r.emoji)
      );
      const nextReactions: ReactionSummary[] = reactions.map((item) => ({
        emoji: item.emoji,
        count: item.count,
        reacted_by_me:
          actorUserId === currentUserId
            ? actorEmoji === item.emoji
            : prevMine.has(item.emoji),
      }));
      const updated = [...list];
      updated[idx] = { ...updated[idx], reactions: nextReactions };
      webMsgCache.set(convId, updated);
    }
  }
}

export async function updateConversationMutedInCache(
  conversationId: string,
  isMuted: boolean
): Promise<void> {
  for (const [tabKey, list] of webConvCache.entries()) {
    let changed = false;
    const next = list.map((c) => {
      if (c.id !== conversationId) return c;
      changed = true;
      return { ...c, is_muted: isMuted };
    });
    if (changed) webConvCache.set(tabKey, next);
  }
}

export async function removeCachedConversation(
  conversationId: string
): Promise<void> {
  for (const [tabKey, list] of webConvCache.entries()) {
    const filtered = list.filter((c) => c.id !== conversationId);
    if (filtered.length !== list.length) {
      webConvCache.set(tabKey, filtered);
    }
  }
  webMsgCache.delete(conversationId);
}
