from collections.abc import Sequence
from datetime import datetime, timedelta, timezone
import logging
from typing import Any
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import httpx
from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import AsyncSessionLocal
from app.models import UserPushToken

logger = logging.getLogger(__name__)

EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send"

try:
    IST_TZ = ZoneInfo("Asia/Kolkata")
except ZoneInfoNotFoundError:
    IST_TZ = timezone(timedelta(hours=5, minutes=30))


def is_within_working_hours(now: datetime | None = None) -> bool:
    """Return True if timestamp falls within Mon–Fri 09:00–17:00 IST."""
    current = now if now is not None else datetime.now(IST_TZ)
    if current.tzinfo is None:
        current = current.replace(tzinfo=timezone.utc)
    current = current.astimezone(IST_TZ)
    return current.weekday() < 5 and 9 <= current.hour < 17


def build_expo_push_messages(
    recipients: Sequence[tuple[str, bool]],
    *,
    conversation_id: UUID | str,
    conversation_title: str | None,
    conversation_type: str = "group",
    sender_name: str,
    plaintext_preview: str | None = None,
) -> list[dict[str, Any]]:
    """Build Expo push notification payloads honoring per-recipient preview privacy."""
    if not recipients:
        return []

    title = conversation_title or sender_name
    clean_preview = " ".join((plaintext_preview or "").split())[:120]
    category_id = (
        "despu_broadcast_actions"
        if conversation_type == "broadcast"
        else "despu_message_actions"
    )
    data = {
        "conversation_id": str(conversation_id),
        "conversation_type": conversation_type,
        "conversation_title": conversation_title or "",
    }

    messages: list[dict[str, Any]] = []
    for token, hide_preview in recipients:
        if hide_preview or not clean_preview:
            body = f"New message from {sender_name}"
        else:
            body = f"{sender_name}: {clean_preview}"
        messages.append(
            {
                "to": token,
                "sound": "default",
                "priority": "high",
                "title": title,
                "body": body,
                "data": data,
                "channelId": "despu-messages",
                "categoryId": category_id,
            }
        )
    return messages


async def _prune_stale_tokens(
    stale_tokens: list[str], db: AsyncSession | None = None
) -> None:
    if not stale_tokens:
        return
    try:
        stmt = delete(UserPushToken).where(
            UserPushToken.expo_push_token.in_(stale_tokens)
        )
        if db is not None:
            await db.execute(stmt)
            await db.commit()
        else:
            async with AsyncSessionLocal() as session:
                await session.execute(stmt)
                await session.commit()
        logger.info("Pruned %d stale Expo push token(s)", len(stale_tokens))
    except Exception as exc:
        logger.warning("Failed to prune stale Expo push tokens: %s", exc)


async def send_expo_push_notifications(
    messages: list[dict[str, Any]],
    *,
    db: AsyncSession | None = None,
) -> list[dict[str, Any]]:
    """Send push notifications via Expo Push API, log ticket errors, and prune DeviceNotRegistered tokens."""
    if not messages:
        return []

    all_tickets: list[dict[str, Any]] = []
    stale_tokens: list[str] = []

    async with httpx.AsyncClient(timeout=10.0) as client:
        for idx in range(0, len(messages), 100):
            batch = messages[idx : idx + 100]
            try:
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
                        response.text[:300],
                    )
                    continue

                try:
                    payload = response.json()
                except ValueError:
                    logger.warning("Expo push API returned non-JSON response")
                    continue

                tickets = payload.get("data") if isinstance(payload, dict) else None
                if not isinstance(tickets, list):
                    continue

                for msg, ticket in zip(batch, tickets):
                    if not isinstance(ticket, dict):
                        continue
                    all_tickets.append(ticket)
                    if ticket.get("status") == "error":
                        details = ticket.get("details")
                        error_code = (
                            details.get("error")
                            if isinstance(details, dict)
                            else None
                        )
                        err_msg = ticket.get("message")
                        token_preview = str(msg.get("to", ""))[:24]
                        logger.warning(
                            "Expo push ticket error (token=%s..., error=%s): %s",
                            token_preview,
                            error_code,
                            err_msg,
                        )
                        if error_code == "DeviceNotRegistered" and msg.get("to"):
                            stale_tokens.append(str(msg["to"]))
            except Exception as exc:
                logger.warning(
                    "Failed to dispatch Expo push batch %d-%d: %s",
                    idx,
                    idx + len(batch),
                    exc,
                )

    if stale_tokens:
        await _prune_stale_tokens(stale_tokens, db=db)

    return all_tickets
