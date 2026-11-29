import nacl from "tweetnacl";
import {
  decodeBase64,
  encodeBase64,
  encodeUTF8,
} from "tweetnacl-util";
import { hmac } from "@noble/hashes/hmac.js";
import { pbkdf2Async } from "@noble/hashes/pbkdf2.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import type { ChatMessage } from "../types/chat";

const PBKDF2_ITERATIONS = 100_000;
const KEY_LENGTH_BYTES = 32;
const BACKUP_SALT_BYTES = 16;

export function isValidBackupSecret(secret: string): boolean {
  const trimmed = secret.trim();
  return /^\d{6,}$/.test(trimmed) || trimmed.length >= 8;
}

export function generateKeyPairBase64(): {
  publicKeyB64: string;
  privateKeyB64: string;
} {
  const kp = nacl.box.keyPair();
  return {
    publicKeyB64: encodeBase64(kp.publicKey),
    privateKeyB64: encodeBase64(kp.secretKey),
  };
}

export function derivePublicKeyBase64(privateKeyBytes: Uint8Array): string {
  return encodeBase64(nacl.box.keyPair.fromSecretKey(privateKeyBytes).publicKey);
}

export async function wrapPrivateKeyWithSecret(
  privateKeyBytes: Uint8Array,
  secret: string
): Promise<{ wrapped_private_key: string; salt: string }> {
  const saltBytes = nacl.randomBytes(BACKUP_SALT_BYTES);
  const wrappingKey = await pbkdf2Async(
    sha256,
    utf8ToBytes(secret),
    saltBytes,
    { c: PBKDF2_ITERATIONS, dkLen: KEY_LENGTH_BYTES }
  );
  const nonce = nacl.randomBytes(nacl.secretbox.nonceLength);
  const sealed = nacl.secretbox(privateKeyBytes, nonce, wrappingKey);

  const combined = new Uint8Array(nonce.length + sealed.length);
  combined.set(nonce, 0);
  combined.set(sealed, nonce.length);

  return {
    wrapped_private_key: encodeBase64(combined),
    salt: encodeBase64(saltBytes),
  };
}

export async function unwrapPrivateKeyWithSecret(
  wrappedPrivateKeyB64: string,
  saltB64: string,
  secret: string,
  expectedPublicKeyB64?: string
): Promise<{ privateKey: Uint8Array; publicKeyB64: string }> {
  const combined = decodeBase64(wrappedPrivateKeyB64);
  const saltBytes = decodeBase64(saltB64);

  if (combined.length <= nacl.secretbox.nonceLength) {
    throw new Error("Invalid encrypted backup payload.");
  }

  const nonce = combined.slice(0, nacl.secretbox.nonceLength);
  const sealed = combined.slice(nacl.secretbox.nonceLength);

  const wrappingKey = await pbkdf2Async(
    sha256,
    utf8ToBytes(secret),
    saltBytes,
    { c: PBKDF2_ITERATIONS, dkLen: KEY_LENGTH_BYTES }
  );

  const privateKey = nacl.secretbox.open(sealed, nonce, wrappingKey);
  if (!privateKey || privateKey.length !== KEY_LENGTH_BYTES) {
    throw new Error("Incorrect PIN or passphrase.");
  }

  const publicKeyB64 = derivePublicKeyBase64(privateKey);
  if (expectedPublicKeyB64 && publicKeyB64 !== expectedPublicKeyB64) {
    throw new Error(
      "Recovered key does not match your account public key."
    );
  }

  return { privateKey, publicKeyB64 };
}

export function computeFrankingTagHex(
  msgKey: Uint8Array,
  conversationId: string,
  senderId: string,
  plaintext: string
): string {
  const input = utf8ToBytes(`${conversationId}|${senderId}|${plaintext}`);
  return bytesToHex(hmac(sha256, msgKey, input));
}

export function encryptDirectMessagePayload(params: {
  plaintext: string;
  conversationId: string;
  senderId: string;
  peerPublicKeyB64: string;
  myPrivateKey: Uint8Array;
}): {
  body_ciphertext: string;
  wrapped_msg_key: string;
  key_nonce: string;
  body_nonce: string;
  franking_tag: string;
} {
  const peerPubBytes = decodeBase64(params.peerPublicKeyB64);
  const msgKey = nacl.randomBytes(KEY_LENGTH_BYTES);
  const sharedSecret = nacl.box.before(peerPubBytes, params.myPrivateKey);

  const keyNonce = nacl.randomBytes(nacl.secretbox.nonceLength);
  const wrappedMsgKeyBytes = nacl.secretbox(msgKey, keyNonce, sharedSecret);

  const bodyNonce = nacl.randomBytes(nacl.secretbox.nonceLength);
  const bodyCipherBytes = nacl.secretbox(
    utf8ToBytes(params.plaintext),
    bodyNonce,
    msgKey
  );

  const frankingTag = computeFrankingTagHex(
    msgKey,
    params.conversationId,
    params.senderId,
    params.plaintext
  );

  return {
    body_ciphertext: encodeBase64(bodyCipherBytes),
    wrapped_msg_key: encodeBase64(wrappedMsgKeyBytes),
    key_nonce: encodeBase64(keyNonce),
    body_nonce: encodeBase64(bodyNonce),
    franking_tag: frankingTag,
  };
}

export function decryptDirectMessagePayload(params: {
  message: Pick<
    ChatMessage,
    "body_ciphertext" | "wrapped_msg_key" | "key_nonce" | "body_nonce"
  >;
  peerPublicKeyB64: string;
  myPrivateKey: Uint8Array;
}): { plaintext: string; msgKey: Uint8Array } | null {
  const { message, peerPublicKeyB64, myPrivateKey } = params;
  if (
    !message.wrapped_msg_key ||
    !message.key_nonce ||
    !message.body_nonce ||
    !message.body_ciphertext
  ) {
    return null;
  }

  try {
    const sharedSecret = nacl.box.before(
      decodeBase64(peerPublicKeyB64),
      myPrivateKey
    );
    const msgKey = nacl.secretbox.open(
      decodeBase64(message.wrapped_msg_key),
      decodeBase64(message.key_nonce),
      sharedSecret
    );
    if (!msgKey || msgKey.length !== KEY_LENGTH_BYTES) {
      return null;
    }

    const bodyBytes = nacl.secretbox.open(
      decodeBase64(message.body_ciphertext),
      decodeBase64(message.body_nonce),
      msgKey
    );
    if (!bodyBytes) {
      return null;
    }

    return {
      plaintext: encodeUTF8(bodyBytes),
      msgKey,
    };
  } catch {
    return null;
  }
}

export function prepareSingleMessageReportDisclosure(params: {
  message: Pick<
    ChatMessage,
    "body_ciphertext" | "wrapped_msg_key" | "key_nonce" | "body_nonce"
  >;
  peerPublicKeyB64: string;
  myPrivateKey: Uint8Array;
}): { revealed_plaintext: string; reveal_key_b64: string } | null {
  const decrypted = decryptDirectMessagePayload(params);
  if (!decrypted) {
    return null;
  }
  return {
    revealed_plaintext: decrypted.plaintext,
    reveal_key_b64: encodeBase64(decrypted.msgKey),
  };
}
