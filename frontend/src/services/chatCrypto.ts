import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
import { decodeBase64 } from "tweetnacl-util";
import {
  decryptDirectMessagePayload,
  derivePublicKeyBase64,
  generateKeyPairBase64,
  setNativeScryptProvider,
  unwrapPrivateKeyWithSecret,
  wrapPrivateKeyWithSecret,
} from "./chatCryptoCore";
import {
  fetchUserPublicKey,
  uploadPublicKey,
  upsertKeyBackup,
} from "./api";
import { getCachedPublicKey, upsertPublicKey } from "./chatDb";
import type { ChatMessage } from "../types/chat";

export * from "./chatCryptoCore";

// Register native C++/OpenSSL scrypt on iOS/Android via Nitro Modules
if (Platform.OS !== "web") {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const quickCrypto = require("react-native-quick-crypto") as {
      scrypt?: (
        password: Uint8Array,
        salt: Uint8Array,
        keylen: number,
        options: { N: number; r: number; p: number },
        callback: (err: Error | null, derivedKey?: Uint8Array) => void
      ) => void;
    };
    if (typeof quickCrypto?.scrypt === "function") {
      const nativeScrypt = quickCrypto.scrypt;
      setNativeScryptProvider(
        (password, salt, opts) =>
          new Promise<Uint8Array>((resolve, reject) => {
            nativeScrypt(
              password,
              salt,
              opts.dkLen,
              { N: opts.N, r: opts.r, p: opts.p },
              (err, derivedKey) => {
                if (err || !derivedKey) {
                  reject(err ?? new Error("Native scrypt failed"));
                  return;
                }
                resolve(new Uint8Array(derivedKey));
              }
            );
          })
      );
    }
  } catch {
    // Fallback to @noble/hashes JS scrypt if native module is unavailable
  }
}

const PRIV_KEY_PREFIX = "despu_e2ee_privkey_";
const BACKUP_PENDING_PREFIX = "despu_e2ee_backup_pending_";
const decryptedTextCache = new Map<string, string>();

export type KeyBackupUiStatus = "none" | "pending" | "active" | "error";
type BackupStatusListener = (userId: string, status: KeyBackupUiStatus) => void;

const backupStatusListeners = new Set<BackupStatusListener>();
const backupStatusByUser = new Map<string, KeyBackupUiStatus>();

function emitBackupStatus(userId: string, status: KeyBackupUiStatus): void {
  backupStatusByUser.set(userId, status);
  for (const listener of backupStatusListeners) {
    listener(userId, status);
  }
}

export function subscribeBackupStatus(
  listener: BackupStatusListener
): () => void {
  backupStatusListeners.add(listener);
  return () => {
    backupStatusListeners.delete(listener);
  };
}

export async function getKeyBackupUiStatus(
  userId: string
): Promise<KeyBackupUiStatus> {
  const mem = backupStatusByUser.get(userId);
  if (mem) return mem;
  const pending = await getSecureItem(`${BACKUP_PENDING_PREFIX}${userId}`);
  if (pending === "1") return "pending";
  const hasPriv = await hasLocalPrivateKey(userId);
  return hasPriv ? "active" : "none";
}

async function setSecureItem(key: string, value: string): Promise<void> {
  if (Platform.OS === "web") {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(key, value);
    }
    return;
  }
  await SecureStore.setItemAsync(key, value);
}

async function getSecureItem(key: string): Promise<string | null> {
  try {
    if (Platform.OS === "web") {
      return typeof window !== "undefined"
        ? window.localStorage.getItem(key)
        : null;
    }
    return await SecureStore.getItemAsync(key);
  } catch {
    return null;
  }
}

async function deleteSecureItem(key: string): Promise<void> {
  try {
    if (Platform.OS === "web") {
      if (typeof window !== "undefined") {
        window.localStorage.removeItem(key);
      }
      return;
    }
    await SecureStore.deleteItemAsync(key);
  } catch {
    // Ignore delete failure
  }
}

export function getCachedDecryptedText(messageId: string): string | null {
  return decryptedTextCache.get(messageId) ?? null;
}

export function setCachedDecryptedText(
  messageId: string,
  plaintext: string
): void {
  decryptedTextCache.set(messageId, plaintext);
}

export function clearCachedDecryptedTextForMessage(messageId: string): void {
  decryptedTextCache.delete(messageId);
}

export function clearBackupStatusCache(): void {
  backupStatusByUser.clear();
}

export function clearDecryptedTextCache(): void {
  decryptedTextCache.clear();
}

export function decryptMessageWithCache(params: {
  message: ChatMessage;
  peerPublicKeyB64: string;
  myPrivateKey: Uint8Array;
}): ChatMessage {
  const { message, peerPublicKeyB64, myPrivateKey } = params;
  if (!message.is_e2ee) return message;
  if (message.body !== null) {
    decryptedTextCache.set(message.id, message.body);
    return message;
  }
  const cached = decryptedTextCache.get(message.id);
  if (cached !== undefined) {
    return { ...message, body: cached };
  }
  const res = decryptDirectMessagePayload({
    message,
    peerPublicKeyB64,
    myPrivateKey,
  });
  if (!res) return message;
  decryptedTextCache.set(message.id, res.plaintext);
  return { ...message, body: res.plaintext };
}

function privateKeyStorageKey(userId: string): string {
  return `${PRIV_KEY_PREFIX}${userId}`;
}

async function setPrivateKeyBase64(
  userId: string,
  privateKeyB64: string
): Promise<void> {
  const key = privateKeyStorageKey(userId);
  if (Platform.OS === "web") {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(key, privateKeyB64);
    }
    return;
  }
  await SecureStore.setItemAsync(key, privateKeyB64);
}

export async function getLocalPrivateKey(
  userId: string
): Promise<Uint8Array | null> {
  const key = privateKeyStorageKey(userId);
  try {
    let raw: string | null = null;
    if (Platform.OS === "web") {
      raw =
        typeof window !== "undefined" ? window.localStorage.getItem(key) : null;
    } else {
      raw = await SecureStore.getItemAsync(key);
    }
    if (!raw) return null;
    const bytes = decodeBase64(raw);
    return bytes.length === 32 ? bytes : null;
  } catch {
    return null;
  }
}

export async function hasLocalPrivateKey(userId: string): Promise<boolean> {
  const key = await getLocalPrivateKey(userId);
  return key !== null;
}

export async function setupNewDeviceE2EE(
  userId: string,
  secret: string
): Promise<{ publicKeyB64: string }> {
  const { publicKeyB64, privateKeyB64 } = generateKeyPairBase64();
  const privateKeyBytes = decodeBase64(privateKeyB64);

  await setPrivateKeyBase64(userId, privateKeyB64);
  await upsertPublicKey(userId, publicKeyB64, new Date().toISOString());
  await uploadPublicKey(publicKeyB64);
  await setSecureItem(`${BACKUP_PENDING_PREFIX}${userId}`, "1");
  emitBackupStatus(userId, "pending");

  // Wrap and upload encrypted backup in the background with retries so transient blips recover
  void (async () => {
    const retryDelays = [0, 2000, 5000];
    let lastErr: unknown = null;
    try {
      const wrapped = await wrapPrivateKeyWithSecret(privateKeyBytes, secret);
      for (const delay of retryDelays) {
        if (delay > 0) {
          await new Promise<void>((resolve) => setTimeout(resolve, delay));
        }
        try {
          await upsertKeyBackup({
            method: "pin",
            wrapped_private_key: wrapped.wrapped_private_key,
            salt: wrapped.salt,
          });
          await deleteSecureItem(`${BACKUP_PENDING_PREFIX}${userId}`);
          emitBackupStatus(userId, "active");
          return;
        } catch (err) {
          lastErr = err;
        }
      }
    } catch (err) {
      lastErr = err;
    }
    console.warn("Background key backup failed:", lastErr);
    emitBackupStatus(userId, "error");
  })();

  return { publicKeyB64 };
}

export async function unlockDeviceFromBackup(params: {
  userId: string;
  wrappedPrivateKeyB64: string;
  saltB64: string;
  secret: string;
}): Promise<{ publicKeyB64: string }> {
  let expectedPublicKey: string | undefined;
  try {
    const serverKey = await fetchUserPublicKey(params.userId);
    expectedPublicKey = serverKey.public_key;
  } catch {
    expectedPublicKey = undefined;
  }

  const { privateKey, publicKeyB64 } = await unwrapPrivateKeyWithSecret(
    params.wrappedPrivateKeyB64,
    params.saltB64,
    params.secret,
    expectedPublicKey
  );

  const { encodeBase64 } = await import("tweetnacl-util");
  await setPrivateKeyBase64(params.userId, encodeBase64(privateKey));
  await upsertPublicKey(params.userId, publicKeyB64, new Date().toISOString());
  await deleteSecureItem(`${BACKUP_PENDING_PREFIX}${params.userId}`);
  emitBackupStatus(params.userId, "active");
  return { publicKeyB64 };
}

export async function getOrFetchPeerPublicKey(
  userId: string
): Promise<string | null> {
  const cached = await getCachedPublicKey(userId);
  if (cached) {
    return cached;
  }
  try {
    const res = await fetchUserPublicKey(userId);
    await upsertPublicKey(res.user_id, res.public_key, res.updated_at);
    return res.public_key;
  } catch {
    return null;
  }
}

export async function getMyPublicKeyBase64(
  userId: string
): Promise<string | null> {
  const priv = await getLocalPrivateKey(userId);
  if (!priv) return null;
  return derivePublicKeyBase64(priv);
}
