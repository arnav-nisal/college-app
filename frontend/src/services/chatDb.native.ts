import { Platform } from "react-native";
import * as SQLite from "expo-sqlite";
import type {
  ChatMessage,
  ConversationItem,
  ReactionSummary,
} from "../types/chat";

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;
let writeQueue: Promise<void> = Promise.resolve();

// In-memory fallback for web preview where expo-sqlite WASM headers may not be present
const webConvCache = new Map<string, ConversationItem[]>();
const webMsgCache = new Map<string, ChatMessage[]>();

function enqueueWrite<T>(task: () => Promise<T>): Promise<T> {
  const next = writeQueue.then(task, task);
  writeQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

async function getDb(): Promise<SQLite.SQLiteDatabase | null> {
  if (Platform.OS === "web") {
    return null;
  }
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await SQLite.openDatabaseAsync("despu_chat.db");
      await db.execAsync("PRAGMA journal_mode = WAL;");

      // Migrate legacy E2EE cache tables cleanly if old columns exist
      const convCols = await db.getAllAsync<{ name: string }>(
        "PRAGMA table_info(cached_conversations)"
      );
      if (convCols.some((col) => col.name === "is_e2ee")) {
        await db.execAsync("DROP TABLE IF EXISTS cached_conversations;");
      }
      const msgCols = await db.getAllAsync<{ name: string }>(
        "PRAGMA table_info(cached_messages)"
      );
      if (msgCols.some((col) => col.name === "decrypted_body")) {
        await db.execAsync("DROP TABLE IF EXISTS cached_messages;");
      }
      await db.execAsync("DROP TABLE IF EXISTS cached_public_keys;");

      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS cached_conversations (
          id TEXT PRIMARY KEY,
          type TEXT NOT NULL,
          tab TEXT NOT NULL,
          title TEXT,
          unread_count INTEGER NOT NULL DEFAULT 0,
          updated_at TEXT NOT NULL,
          peer_user_id TEXT,
          peer_account_type TEXT,
          peer_dm_enabled INTEGER NOT NULL DEFAULT 1,
          peer_is_online INTEGER NOT NULL DEFAULT 0,
          peer_last_read_at TEXT,
          payload_json TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS cached_messages (
          id TEXT PRIMARY KEY,
          conversation_id TEXT NOT NULL,
          created_at TEXT NOT NULL,
          plaintext TEXT,
          delivered_at TEXT,
          payload_json TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_cached_messages_conv
          ON cached_messages (conversation_id, created_at DESC);
      `);
      const alterStatements = [
        "ALTER TABLE cached_conversations ADD COLUMN peer_user_id TEXT",
        "ALTER TABLE cached_conversations ADD COLUMN peer_account_type TEXT",
        "ALTER TABLE cached_conversations ADD COLUMN peer_dm_enabled INTEGER NOT NULL DEFAULT 1",
        "ALTER TABLE cached_conversations ADD COLUMN peer_is_online INTEGER NOT NULL DEFAULT 0",
        "ALTER TABLE cached_conversations ADD COLUMN peer_last_read_at TEXT",
        "ALTER TABLE cached_messages ADD COLUMN delivered_at TEXT",
      ];
      for (const stmt of alterStatements) {
        try {
          await db.execAsync(stmt);
        } catch {
          // Column already exists on upgraded SQLite databases
        }
      }
      return db;
    })().catch((err) => {
      dbPromise = null;
      throw err;
    });
  }
  return dbPromise;
}

export async function initChatDb(): Promise<void> {
  await getDb();
}

export async function upsertConversations(
  tab: "groups" | "dms",
  conversations: ConversationItem[]
): Promise<void> {
  const db = await getDb();
  if (!db) {
    webConvCache.set(tab, conversations);
    return;
  }

  await enqueueWrite(() =>
    db.withExclusiveTransactionAsync(async (txn) => {
      await txn.runAsync("DELETE FROM cached_conversations WHERE tab = ?", [
        tab,
      ]);
      for (const conv of conversations) {
        const updatedAt = conv.latest_message?.created_at || conv.created_at;
        const peerUserId = conv.peer_user_id ?? conv.peer?.id ?? null;
        const peerAccountType = conv.peer_account_type ?? null;
        const peerDmEnabled =
          conv.peer_dm_enabled ?? conv.peer?.dm_enabled ?? true;
        const peerIsOnline = Boolean(conv.peer_is_online);
        const peerLastReadAt = conv.peer_last_read_at ?? null;
        await txn.runAsync(
          `INSERT OR REPLACE INTO cached_conversations
            (id, type, tab, title, unread_count, updated_at, peer_user_id, peer_account_type, peer_dm_enabled, peer_is_online, peer_last_read_at, payload_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            conv.id,
            conv.type,
            tab,
            conv.title,
            conv.unread_count,
            updatedAt,
            peerUserId,
            peerAccountType,
            peerDmEnabled ? 1 : 0,
            peerIsOnline ? 1 : 0,
            peerLastReadAt,
            JSON.stringify(conv),
          ]
        );
      }
    })
  );
}

export async function getCachedConversations(
  tab: "groups" | "dms"
): Promise<ConversationItem[]> {
  const db = await getDb();
  if (!db) {
    return webConvCache.get(tab) ?? [];
  }

  const rows = await db.getAllAsync<{
    payload_json: string;
    peer_user_id: string | null;
    peer_account_type: "student" | "faculty" | null;
    peer_dm_enabled: number | null;
    peer_is_online: number | null;
    peer_last_read_at: string | null;
  }>(
    `SELECT payload_json, peer_user_id, peer_account_type, peer_dm_enabled, peer_is_online, peer_last_read_at
     FROM cached_conversations
     WHERE tab = ?
     ORDER BY updated_at DESC`,
    [tab]
  );

  const items: ConversationItem[] = [];
  for (const row of rows) {
    try {
      const parsed = JSON.parse(row.payload_json) as ConversationItem;
      items.push({
        ...parsed,
        peer_user_id: row.peer_user_id ?? parsed.peer_user_id ?? parsed.peer?.id ?? null,
        peer_account_type: row.peer_account_type ?? parsed.peer_account_type ?? null,
        peer_dm_enabled:
          row.peer_dm_enabled !== null
            ? Boolean(row.peer_dm_enabled)
            : (parsed.peer_dm_enabled ?? parsed.peer?.dm_enabled ?? true),
        peer_is_online:
          row.peer_is_online !== null
            ? Boolean(row.peer_is_online)
            : Boolean(parsed.peer_is_online),
        peer_last_read_at: row.peer_last_read_at ?? parsed.peer_last_read_at ?? null,
      });
    } catch {
      // Ignore malformed row
    }
  }
  return items;
}

export async function applyIncomingMessageToConversationCache(
  msg: ChatMessage,
  isActiveChat: boolean,
  currentUserId?: string
): Promise<void> {
  const preview = msg.is_deleted
    ? "This message was deleted"
    : (msg.plaintext ?? "");
  const shouldIncrement = !isActiveChat && msg.sender_id !== currentUserId;

  for (const [tabKey, list] of webConvCache.entries()) {
    let changed = false;
    const next = list.map((c) => {
      if (c.id !== msg.conversation_id) return c;
      if (c.latest_message?.id === msg.id) return c;
      changed = true;
      return {
        ...c,
        latest_message: msg,
        last_message_preview: preview || c.last_message_preview,
        unread_count: shouldIncrement ? (c.unread_count ?? 0) + 1 : c.unread_count,
      };
    });
    if (changed) {
      next.sort((a, b) => {
        const aTime = a.latest_message?.created_at || a.created_at;
        const bTime = b.latest_message?.created_at || b.created_at;
        return aTime < bTime ? 1 : aTime > bTime ? -1 : 0;
      });
      webConvCache.set(tabKey, next);
    }
  }

  const db = await getDb();
  if (!db) return;

  await enqueueWrite(() =>
    db.withExclusiveTransactionAsync(async (txn) => {
      const row = await txn.getFirstAsync<{
        unread_count: number;
        payload_json: string;
      }>(
        "SELECT unread_count, payload_json FROM cached_conversations WHERE id = ?",
        [msg.conversation_id]
      );
      if (!row) return;
      try {
        const parsed = JSON.parse(row.payload_json) as ConversationItem;
        if (parsed.latest_message?.id === msg.id) return;
        const nextUnread = shouldIncrement
          ? (parsed.unread_count ?? row.unread_count ?? 0) + 1
          : (parsed.unread_count ?? row.unread_count ?? 0);
        const updated: ConversationItem = {
          ...parsed,
          latest_message: msg,
          last_message_preview: preview || parsed.last_message_preview,
          unread_count: nextUnread,
        };
        await txn.runAsync(
          `UPDATE cached_conversations
           SET unread_count = ?, updated_at = ?, payload_json = ?
           WHERE id = ?`,
          [nextUnread, msg.created_at, JSON.stringify(updated), msg.conversation_id]
        );
      } catch {
        // Ignore malformed cached payload
      }
    })
  );
}

export async function applyMessageDeletedToConversationCache(
  conversationId: string,
  messageId: string,
  deletedAt: string
): Promise<void> {
  for (const [tabKey, list] of webConvCache.entries()) {
    let changed = false;
    const next = list.map((c) => {
      if (c.id !== conversationId || c.latest_message?.id !== messageId) {
        return c;
      }
      changed = true;
      return {
        ...c,
        last_message_preview: "This message was deleted",
        latest_message: {
          ...c.latest_message,
          plaintext: null,
          is_deleted: true,
          deleted_for_everyone_at: deletedAt,
          reactions: [],
        },
      };
    });
    if (changed) {
      webConvCache.set(tabKey, next);
    }
  }

  const db = await getDb();
  if (!db) return;

  await enqueueWrite(() =>
    db.withExclusiveTransactionAsync(async (txn) => {
      const row = await txn.getFirstAsync<{ payload_json: string }>(
        "SELECT payload_json FROM cached_conversations WHERE id = ?",
        [conversationId]
      );
      if (!row) return;
      try {
        const parsed = JSON.parse(row.payload_json) as ConversationItem;
        if (parsed.latest_message?.id !== messageId) return;
        const updated: ConversationItem = {
          ...parsed,
          last_message_preview: "This message was deleted",
          latest_message: {
            ...parsed.latest_message,
            plaintext: null,
            is_deleted: true,
            deleted_for_everyone_at: deletedAt,
            reactions: [],
          },
        };
        await txn.runAsync(
          "UPDATE cached_conversations SET payload_json = ? WHERE id = ?",
          [JSON.stringify(updated), conversationId]
        );
      } catch {
        // Ignore malformed cached payload
      }
    })
  );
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

  const db = await getDb();
  if (!db) return;

  await enqueueWrite(() =>
    db.withExclusiveTransactionAsync(async (txn) => {
      const rows = await txn.getAllAsync<{ id: string; payload_json: string }>(
        "SELECT id, payload_json FROM cached_conversations WHERE peer_user_id = ?",
        [peerUserId]
      );
      for (const row of rows) {
        try {
          const parsed = JSON.parse(row.payload_json) as ConversationItem;
          const updated: ConversationItem = {
            ...parsed,
            peer_is_online: isOnline,
          };
          await txn.runAsync(
            `UPDATE cached_conversations
             SET peer_is_online = ?, payload_json = ?
             WHERE id = ?`,
            [isOnline ? 1 : 0, JSON.stringify(updated), row.id]
          );
        } catch {
          // Ignore malformed cached payload
        }
      }
    })
  );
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

  const db = await getDb();
  if (!db) return;

  await enqueueWrite(() =>
    db.withExclusiveTransactionAsync(async (txn) => {
      const row = await txn.getFirstAsync<{ payload_json: string }>(
        "SELECT payload_json FROM cached_conversations WHERE id = ?",
        [conversationId]
      );
      if (!row) return;
      try {
        const parsed = JSON.parse(row.payload_json) as ConversationItem;
        const updated: ConversationItem = {
          ...parsed,
          peer_last_read_at: lastReadAt,
        };
        await txn.runAsync(
          `UPDATE cached_conversations
           SET peer_last_read_at = ?, payload_json = ?
           WHERE id = ?`,
          [lastReadAt, JSON.stringify(updated), conversationId]
        );
      } catch {
        // Ignore malformed cached payload
      }
    })
  );
}

export async function upsertMessages(messages: ChatMessage[]): Promise<void> {
  if (messages.length === 0) return;
  const db = await getDb();
  if (!db) {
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
    return;
  }

  await enqueueWrite(() =>
    db.withExclusiveTransactionAsync(async (txn) => {
      for (const msg of messages) {
        await txn.runAsync(
          `INSERT OR REPLACE INTO cached_messages
            (id, conversation_id, created_at, plaintext, delivered_at, payload_json)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [
            msg.id,
            msg.conversation_id,
            msg.created_at,
            msg.plaintext ?? null,
            msg.delivered_at ?? null,
            JSON.stringify(msg),
          ]
        );
      }
    })
  );
}

export async function getCachedMessages(
  conversationId: string,
  limit = 50
): Promise<ChatMessage[]> {
  const db = await getDb();
  if (!db) {
    return (webMsgCache.get(conversationId) ?? []).slice(0, limit);
  }

  const rows = await db.getAllAsync<{
    payload_json: string;
    plaintext: string | null;
    delivered_at: string | null;
  }>(
    `SELECT payload_json, plaintext, delivered_at FROM cached_messages
     WHERE conversation_id = ?
     ORDER BY created_at DESC
     LIMIT ?`,
    [conversationId, limit]
  );

  const items: ChatMessage[] = [];
  for (const row of rows) {
    try {
      const parsed = JSON.parse(row.payload_json) as ChatMessage;
      if (row.plaintext !== null && parsed.plaintext === null) {
        parsed.plaintext = row.plaintext;
      }
      if (row.delivered_at !== null && !parsed.delivered_at) {
        parsed.delivered_at = row.delivered_at;
      }
      items.push(parsed);
    } catch {
      // Ignore malformed row
    }
  }
  return items;
}

export async function clearChatCache(): Promise<void> {
  webConvCache.clear();
  webMsgCache.clear();

  const db = await getDb();
  if (!db) return;

  await enqueueWrite(() =>
    db.withExclusiveTransactionAsync(async (txn) => {
      await txn.execAsync(`
        DELETE FROM cached_messages;
        DELETE FROM cached_conversations;
      `);
    })
  );
}

export async function deleteCachedMessage(messageId: string): Promise<void> {
  for (const [convId, list] of webMsgCache.entries()) {
    const filtered = list.filter((m) => m.id !== messageId);
    if (filtered.length !== list.length) {
      webMsgCache.set(convId, filtered);
    }
  }

  const db = await getDb();
  if (!db) return;

  await enqueueWrite(() =>
    db.withExclusiveTransactionAsync(async (txn) => {
      await txn.runAsync("DELETE FROM cached_messages WHERE id = ?", [
        messageId,
      ]);
    })
  );
}

export async function markCachedMessageDeleted(
  messageId: string,
  deletedAt: string,
  _deletedBy?: string
): Promise<void> {
  void _deletedBy;
  for (const [convId, list] of webMsgCache.entries()) {
    const idx = list.findIndex((m) => m.id === messageId);
    if (idx >= 0) {
      const updated = [...list];
      updated[idx] = {
        ...updated[idx],
        plaintext: null,
        is_deleted: true,
        deleted_for_everyone_at: deletedAt,
        reactions: [],
      };
      webMsgCache.set(convId, updated);
    }
  }

  const db = await getDb();
  if (!db) return;

  await enqueueWrite(() =>
    db.withExclusiveTransactionAsync(async (txn) => {
      const rows = await txn.getAllAsync<{ payload_json: string }>(
        "SELECT payload_json FROM cached_messages WHERE id = ? LIMIT 1",
        [messageId]
      );
      if (rows.length === 0) return;
      try {
        const parsed = JSON.parse(rows[0].payload_json) as ChatMessage;
        const tombstoned: ChatMessage = {
          ...parsed,
          plaintext: null,
          is_deleted: true,
          deleted_for_everyone_at: deletedAt,
          reactions: [],
        };
        await txn.runAsync(
          `UPDATE cached_messages
           SET plaintext = NULL, payload_json = ?
           WHERE id = ?`,
          [JSON.stringify(tombstoned), messageId]
        );
      } catch {
        // Ignore malformed payload
      }
    })
  );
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

  const db = await getDb();
  if (!db) return;

  await enqueueWrite(() =>
    db.withExclusiveTransactionAsync(async (txn) => {
      const rows = await txn.getAllAsync<{ payload_json: string }>(
        "SELECT payload_json FROM cached_messages WHERE id = ? LIMIT 1",
        [messageId]
      );
      if (rows.length === 0) return;
      try {
        const parsed = JSON.parse(rows[0].payload_json) as ChatMessage;
        const next: ChatMessage = { ...parsed, reactions };
        await txn.runAsync(
          "UPDATE cached_messages SET payload_json = ? WHERE id = ?",
          [JSON.stringify(next), messageId]
        );
      } catch {
        // Ignore malformed payload
      }
    })
  );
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

  const db = await getDb();
  if (!db) return;

  await enqueueWrite(() =>
    db.withExclusiveTransactionAsync(async (txn) => {
      const rows = await txn.getAllAsync<{ payload_json: string }>(
        "SELECT payload_json FROM cached_messages WHERE id = ? LIMIT 1",
        [messageId]
      );
      if (rows.length === 0) return;
      try {
        const parsed = JSON.parse(rows[0].payload_json) as ChatMessage;
        const prevMine = new Set(
          (parsed.reactions ?? [])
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
        const next: ChatMessage = { ...parsed, reactions: nextReactions };
        await txn.runAsync(
          "UPDATE cached_messages SET payload_json = ? WHERE id = ?",
          [JSON.stringify(next), messageId]
        );
      } catch {
        // Ignore malformed payload
      }
    })
  );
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

  const db = await getDb();
  if (!db) return;

  await enqueueWrite(() =>
    db.withExclusiveTransactionAsync(async (txn) => {
      const row = await txn.getFirstAsync<{ payload_json: string }>(
        "SELECT payload_json FROM cached_conversations WHERE id = ?",
        [conversationId]
      );
      if (!row) return;
      try {
        const parsed = JSON.parse(row.payload_json) as ConversationItem;
        await txn.runAsync(
          "UPDATE cached_conversations SET payload_json = ? WHERE id = ?",
          [JSON.stringify({ ...parsed, is_muted: isMuted }), conversationId]
        );
      } catch {
        // Ignore malformed payload
      }
    })
  );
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

  const db = await getDb();
  if (!db) return;

  await enqueueWrite(() =>
    db.withExclusiveTransactionAsync(async (txn) => {
      await txn.runAsync("DELETE FROM cached_conversations WHERE id = ?", [
        conversationId,
      ]);
      await txn.runAsync(
        "DELETE FROM cached_messages WHERE conversation_id = ?",
        [conversationId]
      );
    })
  );
}
