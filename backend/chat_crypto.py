import base64
import binascii
import hashlib
import os
from uuid import UUID
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from app.config import settings

# ---------------------------------------------------------------------------
# 2-Tier AES-256-GCM Envelope Encryption (RFC 5116 wire format)
# ---------------------------------------------------------------------------

_PYTEST_FALLBACK_MASTER_KEY = hashlib.sha256(
    b"despu-connect-pytest-master-key"
).digest()
_MASTER_KEY_ERROR = (
    "MESSAGE_ENCRYPTION_MASTER_KEY must be a valid 32-byte base64/hex key."
)


def get_master_key() -> bytes:
    """Decode and validate the 32-byte master key (deterministic fallback in pytest when unset)."""
    raw = settings.MESSAGE_ENCRYPTION_MASTER_KEY.strip()
    if not raw:
        if "PYTEST_CURRENT_TEST" in os.environ:
            return _PYTEST_FALLBACK_MASTER_KEY
        raise RuntimeError(_MASTER_KEY_ERROR)

    decoded: bytes | None = None
    if len(raw) == 64 and all(c in "0123456789abcdefABCDEF" for c in raw):
        try:
            decoded = bytes.fromhex(raw)
        except ValueError:
            decoded = None

    if decoded is None:
        normalized = raw.replace("-", "+").replace("_", "/")
        padded = normalized + "=" * (-len(normalized) % 4)
        try:
            decoded = base64.b64decode(padded.encode("ascii"), validate=True)
        except (ValueError, binascii.Error, UnicodeEncodeError):
            decoded = None

    if decoded is None or len(decoded) != 32:
        raise RuntimeError(_MASTER_KEY_ERROR)
    return decoded


def _aes_gcm_encrypt(key: bytes, plaintext: bytes, aad: bytes) -> tuple[str, str]:
    if len(key) != 32:
        raise ValueError("AES-256-GCM key must be 32 bytes")
    nonce = os.urandom(12)
    ciphertext = AESGCM(key).encrypt(nonce, plaintext, aad)
    return (
        base64.b64encode(ciphertext).decode("ascii"),
        base64.b64encode(nonce).decode("ascii"),
    )


def _aes_gcm_decrypt(
    key: bytes, ciphertext_b64: str, nonce_b64: str, aad: bytes
) -> bytes:
    if len(key) != 32:
        raise ValueError("AES-256-GCM key must be 32 bytes")
    ciphertext = base64.b64decode(ciphertext_b64.encode("ascii"), validate=True)
    nonce = base64.b64decode(nonce_b64.encode("ascii"), validate=True)
    if len(nonce) != 12:
        raise ValueError("AES-256-GCM nonce must be 12 bytes")
    return AESGCM(key).decrypt(nonce, ciphertext, aad)


def generate_wrapped_dek(conversation_id: str | UUID) -> tuple[str, str]:
    """Generate a fresh 32-byte conversation DEK and wrap it with MASTER_KEY."""
    dek = os.urandom(32)
    aad = f"dek:{conversation_id}".encode("utf-8")
    return _aes_gcm_encrypt(get_master_key(), dek, aad)


def unwrap_dek(
    conversation_id: str | UUID, encrypted_dek: str, dek_nonce: str
) -> bytes:
    """Decrypt and validate a 32-byte conversation DEK using MASTER_KEY."""
    aad = f"dek:{conversation_id}".encode("utf-8")
    dek = _aes_gcm_decrypt(get_master_key(), encrypted_dek, dek_nonce, aad)
    if len(dek) != 32:
        raise ValueError("Unwrapped DEK must be 32 bytes")
    return dek


def encrypt_message_body(
    dek: bytes,
    conversation_id: str | UUID,
    message_id: str | UUID,
    sender_id: str | UUID,
    plaintext: str,
) -> tuple[str, str]:
    """Encrypt message plaintext with conversation DEK bound to conversation, message, and sender."""
    aad = f"msg:{conversation_id}:{message_id}:{sender_id}".encode("utf-8")
    return _aes_gcm_encrypt(dek, plaintext.encode("utf-8"), aad)


def decrypt_message_body(
    dek: bytes,
    conversation_id: str | UUID,
    message_id: str | UUID,
    sender_id: str | UUID,
    body_ciphertext: str,
    body_nonce: str,
) -> str:
    """Decrypt message ciphertext with conversation DEK verifying full AAD integrity."""
    aad = f"msg:{conversation_id}:{message_id}:{sender_id}".encode("utf-8")
    return _aes_gcm_decrypt(dek, body_ciphertext, body_nonce, aad).decode("utf-8")


def encrypt_report_snapshot(
    report_id: str | UUID, plaintext: str
) -> tuple[str, str]:
    """Encrypt a moderation report plaintext snapshot with MASTER_KEY bound to report_id."""
    aad = f"report:{report_id}".encode("utf-8")
    return _aes_gcm_encrypt(get_master_key(), plaintext.encode("utf-8"), aad)


def decrypt_report_snapshot(
    report_id: str | UUID, snapshot_ciphertext: str, snapshot_nonce: str
) -> str:
    """Decrypt a moderation report snapshot verifying report_id AAD."""
    aad = f"report:{report_id}".encode("utf-8")
    return _aes_gcm_decrypt(
        get_master_key(), snapshot_ciphertext, snapshot_nonce, aad
    ).decode("utf-8")
