import logging
from typing import Any
from uuid import UUID

import httpx

logger = logging.getLogger(__name__)

EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send"


def build_expo_push_messages(
    tokens: list[str],
    *,
    conversation_id: UUID | str,
    conversation_title: str | None,
    sender_name: str,
    is_e2ee: bool,
    plaintext_preview: str | None = None,
) -> list[dict[str, Any]]:
    """Build Expo push notification payloads without leaking E2EE plaintext/ciphertext."""
    if not tokens:
        return []

    if is_e2ee:
        title = sender_name
        body = "New encrypted message"
    else:
        title = conversation_title or sender_name
        preview = (plaintext_preview or "").strip()[:100]
        body = f"{sender_name}: {preview}" if preview else sender_name

    data = {"conversation_id": str(conversation_id)}
    return [
        {
            "to": token,
            "sound": "default",
            "title": title,
            "body": body,
            "data": data,
            "channelId": "despu-messages",
        }
        for token in tokens
    ]


async def send_expo_push_notifications(messages: list[dict[str, Any]]) -> None:
    """Send push notifications via Expo Push API; logs warnings on error."""
    if not messages:
        return

    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            for idx in range(0, len(messages), 100):
                batch = messages[idx : idx + 100]
                response = await client.post(
                    EXPO_PUSH_URL,
                    json=batch,
                    headers={
                        "Accept": "application/json",
                        "Content-Type": "application/json",
                    },
                )
                if response.status_code >= 400:
                    logger.warning(
                        "Expo push API returned %s: %s",
                        response.status_code,
                        response.text[:200],
                    )
    except Exception as exc:
        logger.warning("Failed to dispatch Expo push notifications: %s", exc)
