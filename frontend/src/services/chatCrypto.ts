import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
import { decodeBase64 } from "tweetnacl-util";
import {
  derivePublicKeyBase64,
  generateKeyPairBase64,
  unwrapPrivateKeyWithSecret,
  wrapPrivateKeyWithSecret,
} from "./chatCryptoCore";
import {
  fetchUserPublicKey,
  uploadPublicKey,
  upsertKeyBackup,
} from "./api";
import { getCachedPublicKey, upsertPublicKey } from "./chatDb";

export * from "./chatCryptoCore";

const PRIV_KEY_PREFIX = "despu_e2ee_privkey_";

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

  const wrapped = await wrapPrivateKeyWithSecret(privateKeyBytes, secret);
  await uploadPublicKey(publicKeyB64);
  await upsertKeyBackup({
    method: "pin",
    wrapped_private_key: wrapped.wrapped_private_key,
    salt: wrapped.salt,
  });

  await setPrivateKeyBase64(userId, privateKeyB64);
  await upsertPublicKey(userId, publicKeyB64, new Date().toISOString());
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
