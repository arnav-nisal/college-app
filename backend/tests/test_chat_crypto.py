import base64
import os

from cryptography.exceptions import InvalidTag
import pytest

from app.config import settings
from chat_crypto import (
    decrypt_message_body,
    decrypt_report_snapshot,
    encrypt_message_body,
    encrypt_report_snapshot,
    generate_wrapped_dek,
    get_master_key,
    unwrap_dek,
)


def test_dek_wrap_unwrap_and_wrong_conversation_fails(monkeypatch):
    monkeypatch.setattr(
        settings,
        "MESSAGE_ENCRYPTION_MASTER_KEY",
        base64.b64encode(os.urandom(32)).decode("ascii"),
    )
    conv_id = "11111111-1111-1111-1111-111111111111"
    encrypted_dek, dek_nonce = generate_wrapped_dek(conv_id)

    assert len(base64.b64decode(dek_nonce)) == 12
    # 32-byte DEK + 16-byte GCM auth tag = 48 bytes
    assert len(base64.b64decode(encrypted_dek)) == 48

    dek1 = unwrap_dek(conv_id, encrypted_dek, dek_nonce)
    dek2 = unwrap_dek(conv_id, encrypted_dek, dek_nonce)
    assert isinstance(dek1, bytes)
    assert len(dek1) == 32
    assert dek1 == dek2

    with pytest.raises(InvalidTag):
        unwrap_dek(
            "22222222-2222-2222-2222-222222222222",
            encrypted_dek,
            dek_nonce,
        )


@pytest.mark.parametrize(
    "plaintext",
    [
        "Hello DESPU campus!",
        "नमस्ते विद्यार्थीगण — परीक्षा सूचना",
        "Broadcast 👍 ❤️ 🙏 🎉",
        "",
    ],
)
def test_message_encrypt_decrypt_roundtrip_and_unique_nonces(
    plaintext, monkeypatch
):
    monkeypatch.setattr(settings, "MESSAGE_ENCRYPTION_MASTER_KEY", "")
    conv_id = "conv-abc"
    msg_id = "msg-001"
    sender_id = "user-999"

    enc_dek, dek_nonce = generate_wrapped_dek(conv_id)
    dek = unwrap_dek(conv_id, enc_dek, dek_nonce)

    ct1, nonce1 = encrypt_message_body(
        dek, conv_id, msg_id, sender_id, plaintext
    )
    ct2, nonce2 = encrypt_message_body(
        dek, conv_id, msg_id, sender_id, plaintext
    )

    assert len(base64.b64decode(nonce1)) == 12
    assert len(base64.b64decode(nonce2)) == 12
    assert nonce1 != nonce2
    assert ct1 != ct2
    assert (
        len(base64.b64decode(ct1))
        == len(plaintext.encode("utf-8")) + 16
    )

    assert (
        decrypt_message_body(dek, conv_id, msg_id, sender_id, ct1, nonce1)
        == plaintext
    )
    assert (
        decrypt_message_body(dek, conv_id, msg_id, sender_id, ct2, nonce2)
        == plaintext
    )


def test_message_aad_tamper_protection(monkeypatch):
    monkeypatch.setattr(settings, "MESSAGE_ENCRYPTION_MASTER_KEY", "")
    conv_id = "conv-1"
    msg_id = "msg-1"
    sender_id = "sender-1"

    enc_dek, dek_nonce = generate_wrapped_dek(conv_id)
    dek = unwrap_dek(conv_id, enc_dek, dek_nonce)
    ct, nonce = encrypt_message_body(
        dek, conv_id, msg_id, sender_id, "Confidential schedule"
    )

    with pytest.raises(InvalidTag):
        decrypt_message_body(
            dek, "conv-other", msg_id, sender_id, ct, nonce
        )

    with pytest.raises(InvalidTag):
        decrypt_message_body(
            dek, conv_id, "msg-other", sender_id, ct, nonce
        )

    with pytest.raises(InvalidTag):
        decrypt_message_body(
            dek, conv_id, msg_id, "sender-other", ct, nonce
        )


def test_report_snapshot_roundtrip_and_aad_protection(monkeypatch):
    monkeypatch.setattr(
        settings,
        "MESSAGE_ENCRYPTION_MASTER_KEY",
        os.urandom(32).hex(),
    )
    report_id = "report-42"
    plaintext = "Reported message with unicode देवनागरी and emoji 🙏"

    ct, nonce = encrypt_report_snapshot(report_id, plaintext)
    assert len(base64.b64decode(nonce)) == 12
    assert decrypt_report_snapshot(report_id, ct, nonce) == plaintext

    with pytest.raises(InvalidTag):
        decrypt_report_snapshot("report-99", ct, nonce)


def test_master_key_validation_and_pytest_fallback(monkeypatch):
    # Under pytest when unset, falls back deterministically to 32 bytes
    monkeypatch.setattr(settings, "MESSAGE_ENCRYPTION_MASTER_KEY", "")
    key = get_master_key()
    assert len(key) == 32
    assert get_master_key() == key

    # Short key length raises RuntimeError
    monkeypatch.setattr(
        settings,
        "MESSAGE_ENCRYPTION_MASTER_KEY",
        base64.b64encode(b"too-short-key").decode("ascii"),
    )
    with pytest.raises(RuntimeError):
        get_master_key()

    # Non-base64/non-hex garbage raises RuntimeError
    monkeypatch.setattr(
        settings, "MESSAGE_ENCRYPTION_MASTER_KEY", "not!valid!key"
    )
    with pytest.raises(RuntimeError):
        get_master_key()

    # Unset outside pytest raises RuntimeError
    monkeypatch.setattr(settings, "MESSAGE_ENCRYPTION_MASTER_KEY", "")
    monkeypatch.delenv("PYTEST_CURRENT_TEST", raising=False)
    with pytest.raises(RuntimeError):
        get_master_key()
