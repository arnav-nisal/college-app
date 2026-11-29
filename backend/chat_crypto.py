import base64
import binascii
import hashlib
import hmac
import os
from uuid import UUID
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from app.config import decode_chat_encryption_key, settings


def get_chat_encryption_key() -> bytes:
    """Load and validate the 32-byte AES-256-GCM key from settings."""
    return decode_chat_encryption_key(settings.CHAT_ENCRYPTION_KEY)


def validate_chat_encryption_key() -> None:
    """Startup check ensuring CHAT_ENCRYPTION_KEY decodes to exactly 32 bytes."""
    get_chat_encryption_key()


def build_message_aad(conversation_id: UUID | str, sender_id: UUID | str) -> bytes:
    """Bind ciphertext to its conversation and sender to prevent cross-room swapping."""
    return f"{conversation_id}|{sender_id}".encode("utf-8")


def encrypt_server_message(
    plaintext: str,
    conversation_id: UUID | str,
    sender_id: UUID | str,
    key: bytes | None = None,
) -> tuple[str, str]:
    """Encrypt plaintext for non-E2EE groups/broadcasts using AES-256-GCM + AAD.

    Returns (body_ciphertext_b64, body_nonce_b64).
    """
    aes_key = key if key is not None else get_chat_encryption_key()
    nonce = os.urandom(12)
    aad = build_message_aad(conversation_id, sender_id)
    ciphertext = AESGCM(aes_key).encrypt(nonce, plaintext.encode("utf-8"), aad)
    return (
        base64.b64encode(ciphertext).decode("ascii"),
        base64.b64encode(nonce).decode("ascii"),
    )


def decrypt_server_message(
    body_ciphertext_b64: str,
    body_nonce_b64: str,
    conversation_id: UUID | str,
    sender_id: UUID | str,
    key: bytes | None = None,
) -> str:
    """Decrypt server-encrypted group/broadcast ciphertext verifying AAD integrity."""
    aes_key = key if key is not None else get_chat_encryption_key()
    ciphertext = base64.b64decode(body_ciphertext_b64.encode("ascii"), validate=True)
    nonce = base64.b64decode(body_nonce_b64.encode("ascii"), validate=True)
    if len(nonce) != 12:
        raise ValueError("Invalid AES-GCM nonce length")
    aad = build_message_aad(conversation_id, sender_id)
    plaintext_bytes = AESGCM(aes_key).decrypt(nonce, ciphertext, aad)
    return plaintext_bytes.decode("utf-8")


def _decode_32_byte_key_b64(raw_b64: str) -> bytes | None:
    cleaned = raw_b64.strip()
    if not cleaned:
        return None
    padded = cleaned + "=" * (-len(cleaned) % 4)
    try:
        if "-" in padded or "_" in padded:
            decoded = base64.b64decode(
                padded.encode("ascii"), altchars=b"-_", validate=True
            )
        else:
            decoded = base64.b64decode(padded.encode("ascii"), validate=True)
    except (ValueError, binascii.Error, UnicodeEncodeError):
        return None
    if len(decoded) != 32:
        return None
    return decoded


def compute_franking_tag(
    reveal_key: bytes,
    conversation_id: UUID | str,
    sender_id: UUID | str,
    plaintext: str,
) -> str:
    """Compute HMAC-SHA256 franking tag bound to conversation, sender, and plaintext."""
    payload = f"{conversation_id}|{sender_id}|{plaintext}".encode("utf-8")
    return hmac.new(reveal_key, payload, hashlib.sha256).hexdigest()


def verify_franking_tag(
    reveal_key_b64: str,
    conversation_id: UUID | str,
    sender_id: UUID | str,
    revealed_plaintext: str,
    stored_franking_tag: str | None,
) -> bool:
    """Constant-time verification of E2EE message franking commitment."""
    if not stored_franking_tag:
        return False
    reveal_key = _decode_32_byte_key_b64(reveal_key_b64)
    if reveal_key is None:
        return False
    expected = compute_franking_tag(
        reveal_key, conversation_id, sender_id, revealed_plaintext
    )
    return hmac.compare_digest(expected, stored_franking_tag.strip().lower())
