import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
import json
import logging
import time
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Query, WebSocket, WebSocketDisconnect
import redis.asyncio as redis
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import authenticate_jwt_token
from app.config import settings
from app.database import AsyncSessionLocal, get_db
from app.models import Conversation, ConversationMember

logger = logging.getLogger(__name__)

SHARED_CHANNEL = "despu:chat:events"
PRESENCE_TTL_SECONDS = 90
PRESENCE_REFRESH_INTERVAL_SECONDS = 60.0
TYPING_THROTTLE_SECONDS = 3.0


class ChatRealtimeManager:
    """Manages local WebSocket fan-out and single-channel Upstash Redis Pub/Sub."""

    def __init__(self) -> None:
        self._redis: redis.Redis | None = None
        self._listener_task: asyncio.Task[None] | None = None
        self._user_sockets: dict[UUID, set[WebSocket]] = {}
        self._user_dm_conversations: dict[UUID, set[UUID]] = {}
        self._socket_conversations: dict[WebSocket, set[UUID]] = {}
        self._conversation_sockets: dict[UUID, set[WebSocket]] = {}
        self._last_presence_refresh: dict[UUID, float] = {}
        self._last_typing_publish: dict[tuple[UUID, UUID], float] = {}
        self._local_rate_limits: dict[str, tuple[int, float]] = {}

    @property
    def realtime_mode(self) -> str:
        return "redis" if self._redis is not None else "memory"

    def is_user_connected(self, user_id: UUID) -> bool:
        return bool(self._user_sockets.get(user_id))

    async def is_user_online(self, user_id: UUID) -> bool:
        if self.is_user_connected(user_id):
            return True
        if self._redis is not None:
            try:
                return bool(await self._redis.exists(f"online:{user_id}"))
            except Exception as exc:
                logger.warning("Failed to check Redis presence: %s", exc)
        return False

    async def get_online_user_ids(self, user_ids: list[UUID]) -> set[UUID]:
        if not user_ids:
            return set()
        online: set[UUID] = {
            uid for uid in user_ids if self.is_user_connected(uid)
        }
        remaining = [uid for uid in user_ids if uid not in online]
        if remaining and self._redis is not None:
            try:
                keys = [f"online:{uid}" for uid in remaining]
                values = await self._redis.mget(keys)
                for uid, val in zip(remaining, values):
                    if val is not None:
                        online.add(uid)
            except Exception as exc:
                logger.warning("Failed to batch-check Redis presence: %s", exc)
        return online

    async def check_rate_limit(
        self, key: str, limit: int, window_seconds: int
    ) -> bool:
        """Increment fixed-window counter via Redis INCR+EXPIRE or in-memory fallback."""
        if self._redis is not None:
            try:
                count = await self._redis.incr(key)
                if count == 1:
                    await self._redis.expire(key, window_seconds)
                return int(count) <= limit
            except Exception as exc:
                logger.warning(
                    "Redis rate-limit check failed (%s); falling back to memory",
                    exc,
                )

        now = time.monotonic()
        current = self._local_rate_limits.get(key)
        if current is None or now >= current[1]:
            self._local_rate_limits[key] = (1, now + window_seconds)
            return True

        next_count = current[0] + 1
        self._local_rate_limits[key] = (next_count, current[1])
        return next_count <= limit

    async def startup(self) -> None:
        """Initialize Redis client and background Pub/Sub listener when REDIS_URL is set."""
        redis_url = (settings.REDIS_URL or "").strip()
        if not redis_url:
            self._redis = None
            return

        # Omit health_check_interval to conserve Upstash free-tier commands.
        self._redis = redis.from_url(
            redis_url,
            decode_responses=True,
            socket_keepalive=True,
        )
        self._listener_task = asyncio.create_task(self._pubsub_loop())

    async def shutdown(self) -> None:
        """Cancel Pub/Sub listener and close Redis client cleanly."""
        if self._listener_task is not None:
            self._listener_task.cancel()
            try:
                await self._listener_task
            except asyncio.CancelledError:
                pass
            self._listener_task = None

        if self._redis is not None:
            await self._redis.aclose()
            self._redis = None

    async def _pubsub_loop(self) -> None:
        backoff = 1.0
        while True:
            if self._redis is None:
                return
            pubsub = self._redis.pubsub()
            try:
                await pubsub.subscribe(SHARED_CHANNEL)
                backoff = 1.0
                async for raw_msg in pubsub.listen():
                    if raw_msg.get("type") != "message":
                        continue
                    data = raw_msg.get("data")
                    if not isinstance(data, str):
                        continue
                    try:
                        event = json.loads(data)
                    except json.JSONDecodeError:
                        continue
                    if isinstance(event, dict):
                        await self.dispatch_local(event)
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                logger.warning(
                    "Redis Pub/Sub listener error (%s); reconnecting in %.1fs",
                    exc,
                    backoff,
                )
                await asyncio.sleep(backoff)
                backoff = min(backoff * 2.0, 30.0)
            finally:
                try:
                    await pubsub.unsubscribe(SHARED_CHANNEL)
                except Exception:
                    pass
                try:
                    await pubsub.aclose()
                except Exception:
                    pass

    def connect(
        self,
        websocket: WebSocket,
        user_id: UUID,
        conversation_ids: list[UUID],
        dm_conversation_ids: list[UUID] | None = None,
    ) -> bool:
        was_connected = bool(self._user_sockets.get(user_id))
        self._user_sockets.setdefault(user_id, set()).add(websocket)
        if dm_conversation_ids is not None:
            self._user_dm_conversations[user_id] = set(dm_conversation_ids)
        conv_set = set(conversation_ids)
        self._socket_conversations[websocket] = conv_set
        for conv_id in conv_set:
            self._conversation_sockets.setdefault(conv_id, set()).add(websocket)
        return not was_connected

    def disconnect(self, websocket: WebSocket, user_id: UUID) -> bool:
        user_now_offline = False
        user_socks = self._user_sockets.get(user_id)
        if user_socks is not None:
            user_socks.discard(websocket)
            if not user_socks:
                self._user_sockets.pop(user_id, None)
                self._last_presence_refresh.pop(user_id, None)
                user_now_offline = True

        conv_set = self._socket_conversations.pop(websocket, set())
        for conv_id in conv_set:
            room_socks = self._conversation_sockets.get(conv_id)
            if room_socks is not None:
                room_socks.discard(websocket)
                if not room_socks:
                    self._conversation_sockets.pop(conv_id, None)

        return user_now_offline

    async def clear_presence(self, user_id: UUID) -> None:
        """Immediately clear online:{user_id} in Redis when last socket closes."""
        self._last_presence_refresh.pop(user_id, None)
        if self._redis is not None:
            try:
                await self._redis.delete(f"online:{user_id}")
            except Exception as exc:
                logger.warning("Failed to clear Redis presence: %s", exc)

    def join_conversation(self, websocket: WebSocket, conversation_id: UUID) -> None:
        conv_set = self._socket_conversations.setdefault(websocket, set())
        conv_set.add(conversation_id)
        self._conversation_sockets.setdefault(conversation_id, set()).add(
            websocket
        )

    def register_user_in_conversation(
        self, user_id: UUID, conversation_id: UUID, *, is_dm: bool = False
    ) -> None:
        """Attach a newly created conversation to any active sockets of a member."""
        if is_dm:
            self._user_dm_conversations.setdefault(user_id, set()).add(
                conversation_id
            )
        for ws in list(self._user_sockets.get(user_id, set())):
            self.join_conversation(ws, conversation_id)

    def remove_user_from_conversation(
        self, user_id: UUID, conversation_id: UUID
    ) -> None:
        """Detach a removed member's sockets from a conversation room."""
        room_socks = self._conversation_sockets.get(conversation_id)
        for ws in list(self._user_sockets.get(user_id, set())):
            conv_set = self._socket_conversations.get(ws)
            if conv_set is not None:
                conv_set.discard(conversation_id)
            if room_socks is not None:
                room_socks.discard(ws)
        if room_socks is not None and not room_socks:
            self._conversation_sockets.pop(conversation_id, None)

    async def broadcast_presence_to_dm_peers(
        self, user_id: UUID, is_online: bool
    ) -> None:
        dm_conv_ids = list(self._user_dm_conversations.get(user_id, set()))
        if not dm_conv_ids:
            return
        await asyncio.gather(
            *(
                self.publish_event(
                    {
                        "type": "presence_update",
                        "conversation_id": str(conv_id),
                        "user_id": str(user_id),
                        "is_online": is_online,
                    }
                )
                for conv_id in dm_conv_ids
            )
        )

    async def refresh_presence(self, user_id: UUID) -> bool:
        """Set online:{user_id} with 90s TTL at most once every 60s per user."""
        now = time.monotonic()
        last = self._last_presence_refresh.get(user_id)
        if last is not None and (now - last) < PRESENCE_REFRESH_INTERVAL_SECONDS:
            return False

        self._last_presence_refresh[user_id] = now
        if self._redis is not None:
            try:
                await self._redis.setex(
                    f"online:{user_id}", PRESENCE_TTL_SECONDS, "1"
                )
            except Exception as exc:
                logger.warning("Failed to refresh Redis presence: %s", exc)
        return True

    async def publish_typing(
        self,
        user_id: UUID,
        full_name: str,
        conversation_id: UUID,
    ) -> bool:
        """Throttle typing events to at most 1 publish every 3s per (user, conversation)."""
        key = (user_id, conversation_id)
        now = time.monotonic()
        last = self._last_typing_publish.get(key)
        if last is not None and (now - last) < TYPING_THROTTLE_SECONDS:
            return False

        self._last_typing_publish[key] = now
        await self.publish_event(
            {
                "type": "typing",
                "conversation_id": str(conversation_id),
                "user_id": str(user_id),
                "full_name": full_name,
            }
        )
        return True

    async def publish_event(self, event: dict[str, Any]) -> None:
        """Publish to shared Redis channel, or dispatch in-memory when Redis is unset."""
        if self._redis is not None:
            try:
                await self._redis.publish(SHARED_CHANNEL, json.dumps(event))
                return
            except Exception as exc:
                logger.warning(
                    "Redis publish failed (%s); falling back to local dispatch",
                    exc,
                )
        await self.dispatch_local(event)

    async def dispatch_local(self, event: dict[str, Any]) -> None:
        """Fan out an event strictly to sockets authorized for the target conversation."""
        raw_conv_id = event.get("conversation_id")
        if not raw_conv_id:
            return
        try:
            conv_id = UUID(str(raw_conv_id))
        except ValueError:
            return

        sockets = list(self._conversation_sockets.get(conv_id, set()))
        if not sockets:
            return

        event_type = event.get("type")
        sender_id_str = (
            str(event.get("user_id"))
            if event_type
            in (
                "typing",
                "user_dm_status",
                "presence_update",
                "conversation_read",
            )
            and event.get("user_id")
            else None
        )
        sender_sockets = (
            self._user_sockets.get(UUID(sender_id_str), set())
            if sender_id_str
            else set()
        )

        for ws in sockets:
            if sender_id_str and ws in sender_sockets:
                continue
            try:
                await ws.send_json(event)
            except Exception:
                # Drop broken socket cleanly
                for uid, user_socks in list(self._user_sockets.items()):
                    if ws in user_socks:
                        self.disconnect(ws, uid)
                        break


chat_realtime_manager = ChatRealtimeManager()
router = APIRouter()


@asynccontextmanager
async def _open_ws_db_session(websocket: WebSocket) -> AsyncIterator[AsyncSession]:
    """Open a short-lived DB session honoring FastAPI dependency overrides for tests."""
    override = websocket.app.dependency_overrides.get(get_db)
    if override is not None:
        gen = override()
        session = await anext(gen)
        try:
            yield session
        finally:
            try:
                await gen.aclose()
            except Exception:
                pass
        return

    async with AsyncSessionLocal() as session:
        yield session


@router.websocket("/ws/chat")
async def chat_websocket(
    websocket: WebSocket,
    token: str | None = Query(default=None),
):
    if not token:
        await websocket.close(code=4001)
        return

    async with _open_ws_db_session(websocket) as db:
        user = await authenticate_jwt_token(token, db)
        if user is None:
            await websocket.close(code=4001)
            return

        stmt = (
            select(ConversationMember.conversation_id, Conversation.type)
            .join(
                Conversation,
                Conversation.id == ConversationMember.conversation_id,
            )
            .where(ConversationMember.user_id == user.id)
        )
        rows = (await db.execute(stmt)).all()
        conversation_ids = [cid for cid, _ in rows]
        dm_conversation_ids = [
            cid for cid, ctype in rows if ctype == "dm"
        ]

    await websocket.accept()
    became_online = chat_realtime_manager.connect(
        websocket,
        user.id,
        conversation_ids,
        dm_conversation_ids=dm_conversation_ids,
    )
    await chat_realtime_manager.refresh_presence(user.id)
    if became_online:
        await chat_realtime_manager.broadcast_presence_to_dm_peers(
            user.id, True
        )

    try:
        while True:
            try:
                payload = await websocket.receive_json()
            except ValueError:
                continue
            if not isinstance(payload, dict):
                continue

            event_type = payload.get("type")
            if event_type == "heartbeat":
                await chat_realtime_manager.refresh_presence(user.id)

            elif event_type == "away":
                try:
                    await websocket.close(code=1000)
                except Exception:
                    pass
                break

            elif event_type == "typing":
                raw_conv_id = payload.get("conversation_id")
                if not raw_conv_id:
                    continue
                try:
                    conv_id = UUID(str(raw_conv_id))
                except ValueError:
                    continue
                if conv_id in chat_realtime_manager._socket_conversations.get(
                    websocket, set()
                ):
                    await chat_realtime_manager.publish_typing(
                        user.id, user.full_name, conv_id
                    )

            elif event_type == "join_conversation":
                raw_conv_id = payload.get("conversation_id")
                if not raw_conv_id:
                    continue
                try:
                    conv_id = UUID(str(raw_conv_id))
                except ValueError:
                    continue
                async with _open_ws_db_session(websocket) as db:
                    member_res = await db.execute(
                        select(ConversationMember.conversation_id).where(
                            ConversationMember.conversation_id == conv_id,
                            ConversationMember.user_id == user.id,
                        )
                    )
                    if member_res.scalar_one_or_none() is not None:
                        chat_realtime_manager.join_conversation(
                            websocket, conv_id
                        )
    except WebSocketDisconnect:
        pass
    finally:
        is_now_offline = chat_realtime_manager.disconnect(websocket, user.id)
        if is_now_offline:
            await asyncio.gather(
                chat_realtime_manager.clear_presence(user.id),
                chat_realtime_manager.broadcast_presence_to_dm_peers(
                    user.id, False
                ),
            )
            chat_realtime_manager._user_dm_conversations.pop(user.id, None)
