from datetime import datetime, timedelta, timezone
from typing import Any, Literal
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import and_, delete, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.auth import get_current_user, require_roles
from app.database import get_db
from app.models import (
    Conversation,
    ConversationMember,
    FacultyProfile,
    Message,
    MessageHiddenFor,
    MessageReaction,
    MessageReport,
    User,
    UserKey,
    UserKeyBackup,
    UserPushToken,
)
from app.schemas import FacultyLevelUpdateRequest, UserOut
from chat_crypto import (
    decrypt_server_message,
    encrypt_server_message,
    verify_franking_tag,
)
from chat_push import build_expo_push_messages, send_expo_push_notifications
from chat_realtime import chat_realtime_manager

router = APIRouter()

FACULTY_ADMIN_ROLES = ("staff", "head", "admin", "super_admin")
BROADCAST_POSTER_CONVERSATION_ROLES = ("poster", "admin")
ALLOWED_REACTION_EMOJIS = ("👍", "❤️", "🙏", "😂", "😮")
_REACTION_ORDER = {emoji: idx for idx, emoji in enumerate(ALLOWED_REACTION_EMOJIS)}


# ---------------------------------------------------------------------------
# Pydantic Schemas (strictly snake_case)
# ---------------------------------------------------------------------------


class PublicKeyUpsertRequest(BaseModel):
    public_key: str = Field(..., min_length=1, max_length=8192)


class PublicKeyOut(BaseModel):
    user_id: UUID
    public_key: str
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class KeyBackupUpsertRequest(BaseModel):
    method: Literal["pin", "passkey_prf"]
    wrapped_private_key: str = Field(..., min_length=1, max_length=16384)
    salt: str = Field(..., min_length=1, max_length=512)
    prf_credential_id: str | None = Field(default=None, max_length=1024)


class KeyBackupOut(BaseModel):
    id: UUID
    user_id: UUID
    method: Literal["pin", "passkey_prf"]
    wrapped_private_key: str
    salt: str
    prf_credential_id: str | None = None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class KeyBackupListOut(BaseModel):
    backups: list[KeyBackupOut]


class UserSearchResultOut(BaseModel):
    id: UUID
    name: str
    email: str
    role: str
    dm_enabled: bool
    has_public_key: bool


class UserSearchListOut(BaseModel):
    users: list[UserSearchResultOut]


class DmSettingsPatchRequest(BaseModel):
    dm_enabled: bool


class DmSettingsOut(BaseModel):
    dm_enabled: bool


class CreateDmRequest(BaseModel):
    recipient_id: UUID


class CreateGroupRequest(BaseModel):
    type: Literal["group", "broadcast"]
    title: str = Field(..., min_length=1, max_length=200)
    member_ids: list[UUID] = Field(default_factory=list)
    poster_ids: list[UUID] = Field(default_factory=list)


class PeerSummaryOut(BaseModel):
    id: UUID
    full_name: str
    email: str
    avatar_url: str | None = None
    role: str
    college_id: str | None = None
    dm_enabled: bool


class ReactionSummaryOut(BaseModel):
    emoji: str
    count: int
    reacted_by_me: bool


class MessageOut(BaseModel):
    id: UUID
    conversation_id: UUID
    sender_id: UUID
    is_e2ee: bool
    body: str | None = None
    body_ciphertext: str
    wrapped_msg_key: str | None = None
    key_nonce: str | None = None
    body_nonce: str | None = None
    franking_tag: str | None = None
    attachments: list[dict[str, Any]] = Field(default_factory=list)
    reply_to_id: UUID | None = None
    delivered_at: datetime | None = None
    deleted_at: datetime | None = None
    deleted_by: UUID | None = None
    reactions: list[ReactionSummaryOut] = Field(default_factory=list)
    created_at: datetime


class ToggleReactionRequest(BaseModel):
    emoji: str = Field(..., min_length=1, max_length=16)


class ReactionToggleOut(BaseModel):
    message_id: UUID
    conversation_id: UUID
    reactions: list[ReactionSummaryOut]


class ConversationMuteRequest(BaseModel):
    is_muted: bool


class ConversationMuteOut(BaseModel):
    conversation_id: UUID
    is_muted: bool


class ConversationMemberOut(BaseModel):
    user_id: UUID
    full_name: str
    email: str
    avatar_url: str | None = None
    role: str
    user_role: str
    account_type: str
    access_level: int
    designation: str | None = None
    department: str | None = None


class ConversationMembersOut(BaseModel):
    conversation_id: UUID
    type: Literal["dm", "group", "broadcast"]
    title: str | None = None
    is_muted: bool
    my_role: str
    member_count: int
    members: list[ConversationMemberOut]


class AddMembersRequest(BaseModel):
    user_ids: list[UUID] = Field(..., min_length=1, max_length=100)
    role: Literal["member", "poster", "admin"] = "member"


class UpdateMemberRoleRequest(BaseModel):
    role: Literal["member", "poster", "admin"]


class ConversationOut(BaseModel):
    id: UUID
    type: Literal["dm", "group", "broadcast"]
    is_e2ee: bool
    title: str | None = None
    created_by: UUID
    created_at: datetime
    my_role: str
    last_read_at: datetime
    is_muted: bool
    unread_count: int
    member_count: int
    peer: PeerSummaryOut | None = None
    peer_user_id: str | None = None
    peer_account_type: Literal["student", "faculty"] | None = None
    peer_dm_enabled: bool = True
    peer_is_online: bool = False
    peer_last_read_at: datetime | None = None
    latest_message: MessageOut | None = None


class ConversationListOut(BaseModel):
    conversations: list[ConversationOut]


class ReadReceiptOut(BaseModel):
    conversation_id: UUID
    last_read_at: datetime


class SendMessageRequest(BaseModel):
    # Used for non-E2EE group/broadcast messages
    plaintext: str | None = Field(default=None, max_length=10000)
    # Used for E2EE 1-on-1 DM messages
    body_ciphertext: str | None = Field(default=None, max_length=32768)
    wrapped_msg_key: str | None = Field(default=None, max_length=4096)
    key_nonce: str | None = Field(default=None, max_length=512)
    body_nonce: str | None = Field(default=None, max_length=512)
    franking_tag: str | None = Field(default=None, max_length=256)
    attachments: list[dict[str, Any]] = Field(default_factory=list)
    reply_to_id: UUID | None = None


class MessageListOut(BaseModel):
    messages: list[MessageOut]
    next_cursor: str | None = None


class CreateReportRequest(BaseModel):
    message_id: UUID
    reason: str = Field(..., min_length=1, max_length=2000)
    revealed_plaintext: str | None = Field(default=None, max_length=10000)
    reveal_key_b64: str | None = Field(default=None, max_length=512)


class MessageReportOut(BaseModel):
    id: UUID
    reporter_id: UUID
    reported_user_id: UUID
    message_id: UUID
    revealed_plaintext: str
    is_cryptographically_verified: bool
    reason: str
    status: str
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class ReportListOut(BaseModel):
    reports: list[MessageReportOut]


class UpdateReportStatusRequest(BaseModel):
    status: Literal["pending", "reviewed", "resolved"]


class DeleteMessageOut(BaseModel):
    message_id: UUID
    scope: Literal["me", "everyone"]
    deleted_at: datetime | None = None


class PushTokenUpsertRequest(BaseModel):
    expo_push_token: str = Field(..., min_length=10, max_length=512)
    platform: Literal["ios", "android", "web"]


class PushTokenOut(BaseModel):
    id: UUID
    user_id: UUID
    expo_push_token: str
    platform: str
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


async def _build_reactions_map(
    db: AsyncSession,
    message_ids: list[UUID],
    current_user_id: UUID,
) -> dict[UUID, list[ReactionSummaryOut]]:
    if not message_ids:
        return {}
    rows = (
        await db.execute(
            select(
                MessageReaction.message_id,
                MessageReaction.emoji,
                MessageReaction.user_id,
            ).where(MessageReaction.message_id.in_(message_ids))
        )
    ).all()

    counts: dict[UUID, dict[str, int]] = {}
    mine: dict[UUID, set[str]] = {}
    for msg_id, emoji, uid in rows:
        msg_counts = counts.setdefault(msg_id, {})
        msg_counts[emoji] = msg_counts.get(emoji, 0) + 1
        if uid == current_user_id:
            mine.setdefault(msg_id, set()).add(emoji)

    result: dict[UUID, list[ReactionSummaryOut]] = {}
    for msg_id, emoji_map in counts.items():
        my_emojis = mine.get(msg_id, set())
        ordered = sorted(
            emoji_map.items(),
            key=lambda kv: _REACTION_ORDER.get(kv[0], 999),
        )
        result[msg_id] = [
            ReactionSummaryOut(
                emoji=emoji,
                count=cnt,
                reacted_by_me=emoji in my_emojis,
            )
            for emoji, cnt in ordered
        ]
    return result


def _serialize_message(
    msg: Message, reactions: list[ReactionSummaryOut] | None = None
) -> MessageOut:
    """Serialize a Message ORM row; decrypt server-side only when is_e2ee=False."""
    if msg.deleted_at is not None:
        return MessageOut(
            id=msg.id,
            conversation_id=msg.conversation_id,
            sender_id=msg.sender_id,
            is_e2ee=msg.is_e2ee,
            body=None,
            body_ciphertext="",
            wrapped_msg_key=None,
            key_nonce=None,
            body_nonce=None,
            franking_tag=None,
            attachments=[],
            reply_to_id=msg.reply_to_id,
            delivered_at=msg.delivered_at,
            deleted_at=msg.deleted_at,
            deleted_by=msg.deleted_by,
            reactions=[],
            created_at=msg.created_at,
        )

    plaintext_body: str | None = None
    if not msg.is_e2ee:
        if not msg.body_nonce:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Corrupted group message missing nonce",
            )
        try:
            plaintext_body = decrypt_server_message(
                msg.body_ciphertext,
                msg.body_nonce,
                msg.conversation_id,
                msg.sender_id,
            )
        except Exception as exc:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Failed to decrypt server-encrypted message",
            ) from exc

    return MessageOut(
        id=msg.id,
        conversation_id=msg.conversation_id,
        sender_id=msg.sender_id,
        is_e2ee=msg.is_e2ee,
        body=plaintext_body,
        body_ciphertext=msg.body_ciphertext,
        wrapped_msg_key=msg.wrapped_msg_key,
        key_nonce=msg.key_nonce,
        body_nonce=msg.body_nonce,
        franking_tag=msg.franking_tag,
        attachments=list(msg.attachments or []),
        reply_to_id=msg.reply_to_id,
        delivered_at=msg.delivered_at,
        deleted_at=msg.deleted_at,
        deleted_by=msg.deleted_by,
        reactions=reactions if reactions is not None else [],
        created_at=msg.created_at,
    )


def _is_faculty_user(user: User) -> bool:
    return user.account_type == "faculty" or user.role in FACULTY_ADMIN_ROLES


def _can_manage_members(
    conv: Conversation, member: ConversationMember, user: User
) -> bool:
    if user.role == "super_admin":
        return True
    if conv.type == "group":
        return member.role == "admin"
    if conv.type == "broadcast":
        return member.role in ("admin", "poster") and _is_faculty_user(user)
    return False


def _can_manage_roles(
    conv: Conversation, member: ConversationMember, user: User
) -> bool:
    if user.role == "super_admin":
        return True
    if conv.type == "group":
        return member.role == "admin"
    if conv.type == "broadcast":
        return member.role == "admin" and _is_faculty_user(user)
    return False


async def _build_conversation_members_out(
    db: AsyncSession,
    conv: Conversation,
    my_member: ConversationMember,
) -> ConversationMembersOut:
    rows = (
        await db.execute(
            select(ConversationMember, User, FacultyProfile)
            .join(User, User.id == ConversationMember.user_id)
            .outerjoin(FacultyProfile, FacultyProfile.user_id == User.id)
            .where(ConversationMember.conversation_id == conv.id)
        )
    ).all()

    role_rank = {"admin": 0, "poster": 1, "member": 2}
    sorted_rows = sorted(
        rows,
        key=lambda row: (role_rank.get(row[0].role, 9), row[1].full_name.lower()),
    )

    members = [
        ConversationMemberOut(
            user_id=usr.id,
            full_name=usr.full_name,
            email=usr.email,
            avatar_url=usr.avatar_url,
            role=mem.role,
            user_role=usr.role,
            account_type=usr.account_type,
            access_level=usr.access_level,
            designation=fp.designation if fp is not None else None,
            department=(
                fp.department if fp is not None and fp.department else usr.department
            ),
        )
        for mem, usr, fp in sorted_rows
    ]
    return ConversationMembersOut(
        conversation_id=conv.id,
        type=conv.type,  # type: ignore[arg-type]
        title=conv.title,
        is_muted=my_member.is_muted,
        my_role=my_member.role,
        member_count=len(members),
        members=members,
    )


async def _get_conversation_and_membership(
    db: AsyncSession,
    conversation_id: UUID,
    user_id: UUID,
) -> tuple[Conversation, ConversationMember]:
    conv_res = await db.execute(
        select(Conversation).where(Conversation.id == conversation_id)
    )
    conv = conv_res.scalar_one_or_none()
    if conv is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Conversation not found",
        )

    mem_res = await db.execute(
        select(ConversationMember).where(
            ConversationMember.conversation_id == conversation_id,
            ConversationMember.user_id == user_id,
        )
    )
    member = mem_res.scalar_one_or_none()
    if member is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Not a member of this conversation",
        )
    return conv, member


def _normalize_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


# ---------------------------------------------------------------------------
# Keys & Multi-Method Backups
# ---------------------------------------------------------------------------


@router.put("/keys", response_model=PublicKeyOut)
async def upsert_public_key(
    body: PublicKeyUpsertRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(UserKey).where(UserKey.user_id == current_user.id)
    )
    existing = res.scalar_one_or_none()
    now = datetime.now(timezone.utc)
    if existing is not None:
        existing.public_key = body.public_key.strip()
        existing.updated_at = now
        key_row = existing
    else:
        key_row = UserKey(
            user_id=current_user.id,
            public_key=body.public_key.strip(),
            updated_at=now,
        )
        db.add(key_row)

    await db.commit()
    await db.refresh(key_row)
    return key_row


@router.put("/keys/backup", response_model=KeyBackupOut)
async def upsert_key_backup(
    body: KeyBackupUpsertRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(UserKeyBackup).where(
            UserKeyBackup.user_id == current_user.id,
            UserKeyBackup.method == body.method,
        )
    )
    existing = res.scalar_one_or_none()
    if existing is not None:
        existing.wrapped_private_key = body.wrapped_private_key
        existing.salt = body.salt
        existing.prf_credential_id = body.prf_credential_id
        backup_row = existing
    else:
        backup_row = UserKeyBackup(
            user_id=current_user.id,
            method=body.method,
            wrapped_private_key=body.wrapped_private_key,
            salt=body.salt,
            prf_credential_id=body.prf_credential_id,
        )
        db.add(backup_row)

    await db.commit()
    await db.refresh(backup_row)
    return backup_row


@router.get("/keys/backup", response_model=KeyBackupListOut)
async def list_my_key_backups(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    allowed = await chat_realtime_manager.check_rate_limit(
        f"rl:key_backup:{current_user.id}",
        limit=10,
        window_seconds=15 * 60,
    )
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many key backup requests. Please wait 15 minutes and try again.",
        )

    res = await db.execute(
        select(UserKeyBackup)
        .where(UserKeyBackup.user_id == current_user.id)
        .order_by(UserKeyBackup.created_at.asc())
    )
    return KeyBackupListOut(backups=list(res.scalars().all()))


@router.get("/users/search", response_model=UserSearchListOut)
async def search_chat_users(
    q: str = Query(default="", max_length=100),
    limit: int = Query(default=20, ge=1, le=50),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    term = q.strip()
    stmt = (
        select(User, UserKey.user_id)
        .outerjoin(UserKey, UserKey.user_id == User.id)
        .where(User.id != current_user.id)
    )
    if term:
        escaped = (
            term.replace("\\", "\\\\")
            .replace("%", "\\%")
            .replace("_", "\\_")
        )
        pattern = f"%{escaped}%"
        stmt = stmt.where(
            or_(
                User.full_name.ilike(pattern, escape="\\"),
                User.email.ilike(pattern, escape="\\"),
                User.college_id.ilike(pattern, escape="\\"),
            )
        )

    stmt = stmt.order_by(User.full_name.asc()).limit(limit)
    rows = (await db.execute(stmt)).all()
    return UserSearchListOut(
        users=[
            UserSearchResultOut(
                id=usr.id,
                name=usr.full_name,
                email=usr.email,
                role=usr.role,
                dm_enabled=usr.dm_enabled,
                has_public_key=key_uid is not None,
            )
            for usr, key_uid in rows
        ]
    )


@router.get("/keys/{user_id}", response_model=PublicKeyOut)
async def get_user_public_key(
    user_id: UUID,
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(UserKey).where(UserKey.user_id == user_id))
    key_row = res.scalar_one_or_none()
    if key_row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Public key not found for user",
        )
    return key_row


# ---------------------------------------------------------------------------
# Privacy Settings
# ---------------------------------------------------------------------------


async def broadcast_dm_status_for_user(
    db: AsyncSession, user: User
) -> None:
    """Broadcast a faculty user's updated dm_enabled status to their DM peers."""
    if user.account_type != "faculty" and user.role == "student":
        return

    dm_conv_ids = list(
        (
            await db.execute(
                select(Conversation.id)
                .join(
                    ConversationMember,
                    ConversationMember.conversation_id == Conversation.id,
                )
                .where(
                    Conversation.type == "dm",
                    ConversationMember.user_id == user.id,
                )
            )
        )
        .scalars()
        .all()
    )
    for conv_id in dm_conv_ids:
        await chat_realtime_manager.publish_event(
            {
                "type": "user_dm_status",
                "conversation_id": str(conv_id),
                "user_id": str(user.id),
                "dm_enabled": bool(user.dm_enabled),
            }
        )


@router.patch("/settings/dm", response_model=DmSettingsOut)
async def update_dm_settings(
    body: DmSettingsPatchRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    current_user.dm_enabled = body.dm_enabled
    await db.commit()
    await db.refresh(current_user)
    await broadcast_dm_status_for_user(db, current_user)
    return DmSettingsOut(dm_enabled=current_user.dm_enabled)


# ---------------------------------------------------------------------------
# Conversations (2-Tab Segregated UI)
# ---------------------------------------------------------------------------


@router.get("/conversations", response_model=ConversationListOut)
async def list_conversations(
    tab: Literal["groups", "dms"] = Query(...),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    allowed_types = ("group", "broadcast") if tab == "groups" else ("dm",)
    conv_stmt = (
        select(Conversation, ConversationMember)
        .join(
            ConversationMember,
            ConversationMember.conversation_id == Conversation.id,
        )
        .where(
            ConversationMember.user_id == current_user.id,
            Conversation.type.in_(allowed_types),
        )
    )
    conv_rows = (await db.execute(conv_stmt)).all()
    if not conv_rows:
        return ConversationListOut(conversations=[])

    conv_ids = [conv.id for conv, _ in conv_rows]

    # Fetch all members + user info for peer metadata and member counts
    members_stmt = (
        select(ConversationMember, User)
        .join(User, User.id == ConversationMember.user_id)
        .where(ConversationMember.conversation_id.in_(conv_ids))
    )
    members_rows = (await db.execute(members_stmt)).all()

    members_by_conv: dict[UUID, list[tuple[ConversationMember, User]]] = {}
    for mem, usr in members_rows:
        members_by_conv.setdefault(mem.conversation_id, []).append((mem, usr))

    hidden_subq = select(MessageHiddenFor.message_id).where(
        MessageHiddenFor.user_id == current_user.id
    )

    # Fetch latest visible message per conversation using ROW_NUMBER() window function
    ranked_subq = (
        select(
            Message.id.label("msg_id"),
            func.row_number()
            .over(
                partition_by=Message.conversation_id,
                order_by=Message.created_at.desc(),
            )
            .label("rn"),
        )
        .where(
            Message.conversation_id.in_(conv_ids),
            ~Message.id.in_(hidden_subq),
        )
        .subquery()
    )
    latest_msgs_stmt = (
        select(Message)
        .join(ranked_subq, Message.id == ranked_subq.c.msg_id)
        .where(ranked_subq.c.rn == 1)
    )
    latest_by_conv: dict[UUID, Message] = {
        m.conversation_id: m
        for m in (await db.execute(latest_msgs_stmt)).scalars().all()
    }
    latest_reactions_map = await _build_reactions_map(
        db,
        [m.id for m in latest_by_conv.values() if m.deleted_at is None],
        current_user.id,
    )

    # Fetch unread counts (visible messages newer than caller's last_read_at, excluding self)
    my_member_alias = ConversationMember
    unread_stmt = (
        select(Message.conversation_id, func.count(Message.id))
        .join(
            my_member_alias,
            and_(
                my_member_alias.conversation_id == Message.conversation_id,
                my_member_alias.user_id == current_user.id,
            ),
        )
        .where(
            Message.conversation_id.in_(conv_ids),
            Message.created_at > my_member_alias.last_read_at,
            Message.sender_id != current_user.id,
            Message.deleted_at.is_(None),
            ~Message.id.in_(hidden_subq),
        )
        .group_by(Message.conversation_id)
    )
    unread_by_conv: dict[UUID, int] = {
        cid: int(cnt) for cid, cnt in (await db.execute(unread_stmt)).all()
    }

    dm_peer_ids: list[UUID] = []
    for conv, _ in conv_rows:
        if conv.type == "dm":
            for _, usr in members_by_conv.get(conv.id, []):
                if usr.id != current_user.id:
                    dm_peer_ids.append(usr.id)
                    break
    online_peer_ids = await chat_realtime_manager.get_online_user_ids(dm_peer_ids)

    results: list[ConversationOut] = []
    for conv, my_mem in conv_rows:
        conv_members = members_by_conv.get(conv.id, [])
        peer_summary: PeerSummaryOut | None = None
        peer_user_id: str | None = None
        peer_account_type: Literal["student", "faculty"] | None = None
        peer_dm_enabled = True
        peer_is_online = False
        peer_last_read_at: datetime | None = None
        if conv.type == "dm":
            for mem, usr in conv_members:
                if usr.id != current_user.id:
                    peer_user_id = str(usr.id)
                    peer_account_type = (
                        "faculty"
                        if usr.account_type == "faculty" or usr.role != "student"
                        else "student"
                    )
                    peer_dm_enabled = bool(usr.dm_enabled)
                    peer_is_online = usr.id in online_peer_ids
                    peer_last_read_at = mem.last_read_at
                    peer_summary = PeerSummaryOut(
                        id=usr.id,
                        full_name=usr.full_name,
                        email=usr.email,
                        avatar_url=usr.avatar_url,
                        role=usr.role,
                        college_id=usr.college_id,
                        dm_enabled=usr.dm_enabled,
                    )
                    break

        latest_msg = latest_by_conv.get(conv.id)
        serialized_latest = (
            _serialize_message(
                latest_msg, latest_reactions_map.get(latest_msg.id, [])
            )
            if latest_msg is not None
            else None
        )

        results.append(
            ConversationOut(
                id=conv.id,
                type=conv.type,  # type: ignore[arg-type]
                is_e2ee=conv.is_e2ee,
                title=conv.title,
                created_by=conv.created_by,
                created_at=conv.created_at,
                my_role=my_mem.role,
                last_read_at=my_mem.last_read_at,
                is_muted=my_mem.is_muted,
                unread_count=unread_by_conv.get(conv.id, 0),
                member_count=len(conv_members),
                peer=peer_summary,
                peer_user_id=peer_user_id,
                peer_account_type=peer_account_type,
                peer_dm_enabled=peer_dm_enabled,
                peer_is_online=peer_is_online,
                peer_last_read_at=peer_last_read_at,
                latest_message=serialized_latest,
            )
        )

    results.sort(
        key=lambda c: _normalize_utc(
            c.latest_message.created_at if c.latest_message else c.created_at
        ),
        reverse=True,
    )
    return ConversationListOut(conversations=results)


@router.post("/conversations/dm", response_model=ConversationOut)
async def get_or_create_dm(
    body: CreateDmRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if body.recipient_id == current_user.id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot create a direct message with yourself",
        )

    recipient_res = await db.execute(
        select(User).where(User.id == body.recipient_id)
    )
    recipient = recipient_res.scalar_one_or_none()
    if recipient is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Recipient user not found",
        )

    if (
        current_user.role == "student"
        and recipient.role in ("staff", "head")
        and not recipient.dm_enabled
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="DMs are currently disabled by this faculty member",
        )

    # Locate an existing 1-on-1 DM between caller and recipient
    caller_dm_subq = (
        select(ConversationMember.conversation_id)
        .join(
            Conversation, Conversation.id == ConversationMember.conversation_id
        )
        .where(
            ConversationMember.user_id == current_user.id,
            Conversation.type == "dm",
        )
    )
    existing_stmt = (
        select(Conversation)
        .join(
            ConversationMember,
            ConversationMember.conversation_id == Conversation.id,
        )
        .where(
            Conversation.id.in_(caller_dm_subq),
            ConversationMember.user_id == recipient.id,
        )
    )
    existing_conv = (await db.execute(existing_stmt)).scalar_one_or_none()

    if existing_conv is None:
        now = datetime.now(timezone.utc)
        existing_conv = Conversation(
            type="dm",
            is_e2ee=True,
            title=None,
            created_by=current_user.id,
            created_at=now,
        )
        db.add(existing_conv)
        await db.flush()

        my_member = ConversationMember(
            conversation_id=existing_conv.id,
            user_id=current_user.id,
            role="member",
            last_read_at=now,
        )
        peer_member = ConversationMember(
            conversation_id=existing_conv.id,
            user_id=recipient.id,
            role="member",
            last_read_at=now,
        )
        db.add_all([my_member, peer_member])
        await db.commit()
        await db.refresh(existing_conv)

        chat_realtime_manager.register_user_in_conversation(
            current_user.id, existing_conv.id, is_dm=True
        )
        chat_realtime_manager.register_user_in_conversation(
            recipient.id, existing_conv.id, is_dm=True
        )
    else:
        mem_rows = (
            await db.execute(
                select(ConversationMember).where(
                    ConversationMember.conversation_id == existing_conv.id,
                    ConversationMember.user_id.in_(
                        [current_user.id, recipient.id]
                    ),
                )
            )
        ).scalars().all()
        mem_map = {m.user_id: m for m in mem_rows}
        my_member = mem_map[current_user.id]
        peer_member = mem_map[recipient.id]

    hidden_subq = select(MessageHiddenFor.message_id).where(
        MessageHiddenFor.user_id == current_user.id
    )
    unread_cnt = (
        await db.execute(
            select(func.count(Message.id)).where(
                Message.conversation_id == existing_conv.id,
                Message.created_at > my_member.last_read_at,
                Message.sender_id != current_user.id,
                Message.deleted_at.is_(None),
                ~Message.id.in_(hidden_subq),
            )
        )
    ).scalar_one()

    latest_msg = (
        await db.execute(
            select(Message)
            .where(
                Message.conversation_id == existing_conv.id,
                ~Message.id.in_(hidden_subq),
            )
            .order_by(Message.created_at.desc())
            .limit(1)
        )
    ).scalar_one_or_none()

    recipient_account_type: Literal["student", "faculty"] = (
        "faculty"
        if recipient.account_type == "faculty" or recipient.role != "student"
        else "student"
    )
    peer_is_online = await chat_realtime_manager.is_user_online(recipient.id)
    latest_reactions = (
        await _build_reactions_map(db, [latest_msg.id], current_user.id)
        if latest_msg is not None and latest_msg.deleted_at is None
        else {}
    )
    return ConversationOut(
        id=existing_conv.id,
        type="dm",
        is_e2ee=existing_conv.is_e2ee,
        title=existing_conv.title,
        created_by=existing_conv.created_by,
        created_at=existing_conv.created_at,
        my_role=my_member.role,
        last_read_at=my_member.last_read_at,
        is_muted=my_member.is_muted,
        unread_count=int(unread_cnt),
        member_count=2,
        peer=PeerSummaryOut(
            id=recipient.id,
            full_name=recipient.full_name,
            email=recipient.email,
            avatar_url=recipient.avatar_url,
            role=recipient.role,
            college_id=recipient.college_id,
            dm_enabled=recipient.dm_enabled,
        ),
        peer_user_id=str(recipient.id),
        peer_account_type=recipient_account_type,
        peer_dm_enabled=bool(recipient.dm_enabled),
        peer_is_online=peer_is_online,
        peer_last_read_at=peer_member.last_read_at,
        latest_message=(
            _serialize_message(
                latest_msg, latest_reactions.get(latest_msg.id, [])
            )
            if latest_msg is not None
            else None
        ),
    )


@router.post(
    "/conversations/group",
    response_model=ConversationOut,
    status_code=status.HTTP_201_CREATED,
)
async def create_group_or_broadcast(
    body: CreateGroupRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if (
        body.type == "broadcast"
        and current_user.role not in FACULTY_ADMIN_ROLES
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only faculty or admins can create broadcast channels",
        )

    other_ids = set(body.member_ids) | set(body.poster_ids)
    other_ids.discard(current_user.id)

    if other_ids:
        found_users = set(
            (
                await db.execute(select(User.id).where(User.id.in_(other_ids)))
            ).scalars().all()
        )
        missing = other_ids - found_users
        if missing:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="One or more specified member users were not found",
            )

    now = datetime.now(timezone.utc)
    clean_title = body.title.strip()
    if not clean_title:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Conversation title cannot be empty",
        )
    conv = Conversation(
        type=body.type,
        is_e2ee=False,
        title=clean_title,
        created_by=current_user.id,
        created_at=now,
    )
    db.add(conv)
    await db.flush()

    creator_member = ConversationMember(
        conversation_id=conv.id,
        user_id=current_user.id,
        role="admin",
        last_read_at=now,
    )
    members_to_add: list[ConversationMember] = [creator_member]

    poster_set = set(body.poster_ids) - {current_user.id}
    for uid in poster_set:
        members_to_add.append(
            ConversationMember(
                conversation_id=conv.id,
                user_id=uid,
                role="poster",
                last_read_at=now,
            )
        )

    regular_set = set(body.member_ids) - poster_set - {current_user.id}
    for uid in regular_set:
        members_to_add.append(
            ConversationMember(
                conversation_id=conv.id,
                user_id=uid,
                role="member",
                last_read_at=now,
            )
        )

    db.add_all(members_to_add)
    await db.commit()
    await db.refresh(conv)

    for mem in members_to_add:
        chat_realtime_manager.register_user_in_conversation(mem.user_id, conv.id)

    return ConversationOut(
        id=conv.id,
        type=conv.type,  # type: ignore[arg-type]
        is_e2ee=conv.is_e2ee,
        title=conv.title,
        created_by=conv.created_by,
        created_at=conv.created_at,
        my_role=creator_member.role,
        last_read_at=creator_member.last_read_at,
        is_muted=creator_member.is_muted,
        unread_count=0,
        member_count=len(members_to_add),
        peer=None,
        latest_message=None,
    )


@router.post("/conversations/{conversation_id}/read", response_model=ReadReceiptOut)
async def mark_conversation_read(
    conversation_id: UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    _, member = await _get_conversation_and_membership(
        db, conversation_id, current_user.id
    )
    now = datetime.now(timezone.utc)
    member.last_read_at = now
    await db.commit()
    await chat_realtime_manager.publish_event(
        {
            "type": "conversation_read",
            "conversation_id": str(conversation_id),
            "user_id": str(current_user.id),
            "last_read_at": now.isoformat(),
        }
    )
    return ReadReceiptOut(conversation_id=conversation_id, last_read_at=now)


# ---------------------------------------------------------------------------
# Messages (Insert-First, Cursor-Paginated)
# ---------------------------------------------------------------------------


@router.get(
    "/conversations/{conversation_id}/messages",
    response_model=MessageListOut,
)
async def list_messages(
    conversation_id: UUID,
    before: datetime | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=100),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    await _get_conversation_and_membership(db, conversation_id, current_user.id)

    hidden_subq = select(MessageHiddenFor.message_id).where(
        MessageHiddenFor.user_id == current_user.id
    )
    stmt = select(Message).where(
        Message.conversation_id == conversation_id,
        ~Message.id.in_(hidden_subq),
    )
    if before is not None:
        stmt = stmt.where(Message.created_at < _normalize_utc(before))

    stmt = stmt.order_by(Message.created_at.desc()).limit(limit)
    rows = list((await db.execute(stmt)).scalars().all())
    reactions_map = await _build_reactions_map(
        db,
        [row.id for row in rows if row.deleted_at is None],
        current_user.id,
    )
    serialized = [
        _serialize_message(row, reactions_map.get(row.id, [])) for row in rows
    ]
    next_cursor = (
        rows[-1].created_at.isoformat() if len(rows) == limit else None
    )
    return MessageListOut(messages=serialized, next_cursor=next_cursor)


@router.post(
    "/conversations/{conversation_id}/messages",
    response_model=MessageOut,
    status_code=status.HTTP_201_CREATED,
)
async def send_message(
    conversation_id: UUID,
    body: SendMessageRequest,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    conv, member = await _get_conversation_and_membership(
        db, conversation_id, current_user.id
    )

    if conv.type == "dm" and current_user.account_type == "student":
        peer_user = (
            await db.execute(
                select(User)
                .join(
                    ConversationMember,
                    ConversationMember.user_id == User.id,
                )
                .where(
                    ConversationMember.conversation_id == conv.id,
                    ConversationMember.user_id != current_user.id,
                )
            )
        ).scalar_one_or_none()
        if (
            peer_user is not None
            and peer_user.account_type == "faculty"
            and not peer_user.dm_enabled
        ):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="This faculty member has disabled student DMs at this time.",
            )

    if conv.type == "broadcast":
        if (
            member.role not in BROADCAST_POSTER_CONVERSATION_ROLES
            and current_user.role not in FACULTY_ADMIN_ROLES
        ):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only authorized posters or faculty can post in broadcast channels",
            )

    if body.reply_to_id is not None:
        reply_exists = (
            await db.execute(
                select(Message.id).where(
                    Message.id == body.reply_to_id,
                    Message.conversation_id == conversation_id,
                )
            )
        ).scalar_one_or_none()
        if reply_exists is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Replied-to message not found in this conversation",
            )

    if conv.is_e2ee:
        if (
            not body.body_ciphertext
            or not body.wrapped_msg_key
            or not body.key_nonce
            or not body.body_nonce
            or not body.franking_tag
        ):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=(
                    "E2EE messages require body_ciphertext, wrapped_msg_key, "
                    "key_nonce, body_nonce, and franking_tag"
                ),
            )
        msg = Message(
            conversation_id=conv.id,
            sender_id=current_user.id,
            is_e2ee=True,
            body_ciphertext=body.body_ciphertext,
            wrapped_msg_key=body.wrapped_msg_key,
            key_nonce=body.key_nonce,
            body_nonce=body.body_nonce,
            franking_tag=body.franking_tag,
            attachments=body.attachments,
            reply_to_id=body.reply_to_id,
            created_at=datetime.now(timezone.utc),
        )
    else:
        if not body.plaintext or not body.plaintext.strip():
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="plaintext is required for group and broadcast messages",
            )
        ciphertext_b64, nonce_b64 = encrypt_server_message(
            body.plaintext, conv.id, current_user.id
        )
        msg = Message(
            conversation_id=conv.id,
            sender_id=current_user.id,
            is_e2ee=False,
            body_ciphertext=ciphertext_b64,
            wrapped_msg_key=None,
            key_nonce=None,
            body_nonce=nonce_b64,
            franking_tag=None,
            attachments=body.attachments,
            reply_to_id=body.reply_to_id,
            created_at=datetime.now(timezone.utc),
        )

    # Mark delivered immediately if any recipient is currently online or has a registered push token
    other_member_ids = list(
        (
            await db.execute(
                select(ConversationMember.user_id).where(
                    ConversationMember.conversation_id == conv.id,
                    ConversationMember.user_id != current_user.id,
                )
            )
        )
        .scalars()
        .all()
    )
    if other_member_ids:
        online_recipients = await chat_realtime_manager.get_online_user_ids(
            other_member_ids
        )
        has_push_token = False
        if not online_recipients:
            has_push_token = (
                await db.execute(
                    select(UserPushToken.id)
                    .where(UserPushToken.user_id.in_(other_member_ids))
                    .limit(1)
                )
            ).scalar_one_or_none() is not None
        if online_recipients or has_push_token:
            msg.delivered_at = datetime.now(timezone.utc)

    # Insert-first into PostgreSQL before publishing to Pub/Sub
    db.add(msg)
    member.last_read_at = msg.created_at
    await db.commit()
    await db.refresh(msg)

    serialized = _serialize_message(msg)
    await chat_realtime_manager.publish_event(
        {
            "type": "new_message",
            "conversation_id": str(conv.id),
            "message": serialized.model_dump(mode="json"),
        }
    )

    # Dispatch Expo push notifications asynchronously to unmuted offline members
    push_rows = (
        await db.execute(
            select(ConversationMember.user_id, UserPushToken.expo_push_token)
            .join(
                UserPushToken,
                UserPushToken.user_id == ConversationMember.user_id,
            )
            .where(
                ConversationMember.conversation_id == conv.id,
                ConversationMember.is_muted.is_(False),
                ConversationMember.user_id != current_user.id,
            )
        )
    ).all()
    offline_tokens = [
        tok
        for uid, tok in push_rows
        if not chat_realtime_manager.is_user_connected(uid)
    ]
    if offline_tokens:
        push_payloads = build_expo_push_messages(
            offline_tokens,
            conversation_id=conv.id,
            conversation_title=conv.title,
            sender_name=current_user.full_name,
            is_e2ee=conv.is_e2ee,
            plaintext_preview=None if conv.is_e2ee else body.plaintext,
        )
        background_tasks.add_task(send_expo_push_notifications, push_payloads)

    return serialized


@router.delete("/messages/{message_id}", response_model=DeleteMessageOut)
async def delete_message(
    message_id: UUID,
    scope: Literal["me", "everyone"] = Query(default="me"),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    msg = (
        await db.execute(select(Message).where(Message.id == message_id))
    ).scalar_one_or_none()
    if msg is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Message not found",
        )

    _, member = await _get_conversation_and_membership(
        db, msg.conversation_id, current_user.id
    )

    if scope == "me":
        existing_hidden = (
            await db.execute(
                select(MessageHiddenFor).where(
                    MessageHiddenFor.message_id == msg.id,
                    MessageHiddenFor.user_id == current_user.id,
                )
            )
        ).scalar_one_or_none()
        if existing_hidden is None:
            db.add(
                MessageHiddenFor(
                    message_id=msg.id,
                    user_id=current_user.id,
                )
            )
            try:
                await db.commit()
            except IntegrityError:
                await db.rollback()
        return DeleteMessageOut(message_id=msg.id, scope="me", deleted_at=None)

    # scope == "everyone"
    now = datetime.now(timezone.utc)
    is_sender_within_24h = msg.sender_id == current_user.id and (
        now - _normalize_utc(msg.created_at)
    ) <= timedelta(hours=24)
    is_admin = member.role == "admin" or current_user.role == "super_admin"

    if not (is_sender_within_24h or is_admin):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the sender (within 24h) or an admin can delete for everyone",
        )

    if msg.deleted_at is None:
        msg.deleted_at = now
        msg.deleted_by = current_user.id
        msg.body_ciphertext = ""
        msg.wrapped_msg_key = None
        msg.key_nonce = None
        msg.body_nonce = None
        msg.franking_tag = None
        msg.attachments = []
        await db.commit()
        await db.refresh(msg)

    await chat_realtime_manager.publish_event(
        {
            "type": "message_deleted",
            "conversation_id": str(msg.conversation_id),
            "message_id": str(msg.id),
            "deleted_at": msg.deleted_at.isoformat(),
            "deleted_by": str(current_user.id),
        }
    )
    return DeleteMessageOut(
        message_id=msg.id,
        scope="everyone",
        deleted_at=msg.deleted_at,
    )


@router.put("/messages/{message_id}/reaction", response_model=ReactionToggleOut)
async def toggle_message_reaction(
    message_id: UUID,
    body: ToggleReactionRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    emoji = body.emoji.strip()
    if emoji not in ALLOWED_REACTION_EMOJIS:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Unsupported reaction emoji. Allowed: {' '.join(ALLOWED_REACTION_EMOJIS)}",
        )

    msg = (
        await db.execute(select(Message).where(Message.id == message_id))
    ).scalar_one_or_none()
    if msg is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Message not found",
        )

    await _get_conversation_and_membership(
        db, msg.conversation_id, current_user.id
    )
    if msg.deleted_at is not None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot react to a deleted message",
        )

    existing = (
        await db.execute(
            select(MessageReaction).where(
                MessageReaction.message_id == msg.id,
                MessageReaction.user_id == current_user.id,
            )
        )
    ).scalar_one_or_none()

    active_user_emoji: str | None = emoji
    if existing is not None and existing.emoji == emoji:
        await db.delete(existing)
        active_user_emoji = None
    elif existing is not None:
        existing.emoji = emoji
        existing.created_at = datetime.now(timezone.utc)
    else:
        db.add(
            MessageReaction(
                message_id=msg.id,
                user_id=current_user.id,
                emoji=emoji,
                created_at=datetime.now(timezone.utc),
            )
        )

    await db.commit()
    reactions_map = await _build_reactions_map(db, [msg.id], current_user.id)
    updated_reactions = reactions_map.get(msg.id, [])

    await chat_realtime_manager.publish_event(
        {
            "type": "message_reaction",
            "conversation_id": str(msg.conversation_id),
            "message_id": str(msg.id),
            "user_id": str(current_user.id),
            "user_emoji": active_user_emoji,
            "reactions": [
                {"emoji": item.emoji, "count": item.count}
                for item in updated_reactions
            ],
        }
    )

    return ReactionToggleOut(
        message_id=msg.id,
        conversation_id=msg.conversation_id,
        reactions=updated_reactions,
    )


@router.patch("/conversations/{conversation_id}/mute", response_model=ConversationMuteOut)
async def update_conversation_mute(
    conversation_id: UUID,
    body: ConversationMuteRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    _, member = await _get_conversation_and_membership(
        db, conversation_id, current_user.id
    )
    member.is_muted = body.is_muted
    await db.commit()
    return ConversationMuteOut(
        conversation_id=conversation_id,
        is_muted=member.is_muted,
    )


@router.get("/conversations/{conversation_id}/members", response_model=ConversationMembersOut)
async def get_conversation_members(
    conversation_id: UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    conv, my_member = await _get_conversation_and_membership(
        db, conversation_id, current_user.id
    )
    return await _build_conversation_members_out(db, conv, my_member)


@router.post(
    "/conversations/{conversation_id}/members",
    response_model=ConversationMembersOut,
)
async def add_conversation_members(
    conversation_id: UUID,
    body: AddMembersRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    conv, my_member = await _get_conversation_and_membership(
        db, conversation_id, current_user.id
    )
    if conv.type == "dm":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot add members to a direct message",
        )
    if not _can_manage_members(conv, my_member, current_user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=(
                "Only group admins can add members"
                if conv.type == "group"
                else "Only faculty admins or super_admin can add broadcast members"
            ),
        )

    if conv.type == "group" and body.role == "poster":
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Groups only support admin and member roles",
        )
    if body.role != "member" and not _can_manage_roles(conv, my_member, current_user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only admins can assign elevated conversation roles",
        )

    requested_ids = set(body.user_ids)
    users_rows = (
        await db.execute(select(User).where(User.id.in_(requested_ids)))
    ).scalars().all()
    users_by_id = {u.id: u for u in users_rows}
    if len(users_by_id) != len(requested_ids):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="One or more specified users were not found",
        )

    if conv.type == "broadcast" and body.role in ("poster", "admin"):
        for target_u in users_by_id.values():
            if not _is_faculty_user(target_u):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Only faculty accounts can hold poster or admin roles in broadcasts",
                )

    existing_ids = set(
        (
            await db.execute(
                select(ConversationMember.user_id).where(
                    ConversationMember.conversation_id == conv.id,
                    ConversationMember.user_id.in_(requested_ids),
                )
            )
        )
        .scalars()
        .all()
    )

    now = datetime.now(timezone.utc)
    added_ids: list[UUID] = []
    for uid in requested_ids:
        if uid in existing_ids:
            continue
        db.add(
            ConversationMember(
                conversation_id=conv.id,
                user_id=uid,
                role=body.role,
                last_read_at=now,
            )
        )
        added_ids.append(uid)

    if added_ids:
        await db.commit()
        for uid in added_ids:
            chat_realtime_manager.register_user_in_conversation(uid, conv.id)
        await chat_realtime_manager.publish_event(
            {
                "type": "conversation_members_updated",
                "conversation_id": str(conv.id),
            }
        )

    return await _build_conversation_members_out(db, conv, my_member)


@router.patch(
    "/conversations/{conversation_id}/members/{target_user_id}",
    response_model=ConversationMembersOut,
)
async def update_conversation_member_role(
    conversation_id: UUID,
    target_user_id: UUID,
    body: UpdateMemberRoleRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    conv, my_member = await _get_conversation_and_membership(
        db, conversation_id, current_user.id
    )
    if conv.type == "dm":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Direct message roles cannot be changed",
        )
    if not _can_manage_roles(conv, my_member, current_user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only conversation admins can update member roles",
        )
    if conv.type == "group" and body.role == "poster":
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Groups only support admin and member roles",
        )

    target_row = (
        await db.execute(
            select(ConversationMember, User)
            .join(User, User.id == ConversationMember.user_id)
            .where(
                ConversationMember.conversation_id == conv.id,
                ConversationMember.user_id == target_user_id,
            )
        )
    ).first()
    if target_row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Member not found in this conversation",
        )
    target_member, target_user = target_row

    if (
        conv.type == "broadcast"
        and body.role in ("poster", "admin")
        and not _is_faculty_user(target_user)
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only faculty accounts can hold poster or admin roles in broadcasts",
        )

    if target_member.role == "admin" and body.role != "admin":
        admin_count = (
            await db.execute(
                select(func.count())
                .select_from(ConversationMember)
                .where(
                    ConversationMember.conversation_id == conv.id,
                    ConversationMember.role == "admin",
                )
            )
        ).scalar_one()
        if admin_count <= 1:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Cannot demote the last admin",
            )

    target_member.role = body.role
    await db.commit()
    await chat_realtime_manager.publish_event(
        {
            "type": "conversation_members_updated",
            "conversation_id": str(conv.id),
        }
    )
    return await _build_conversation_members_out(db, conv, my_member)


@router.delete(
    "/conversations/{conversation_id}/members/{target_user_id}",
    response_model=ConversationMembersOut,
)
async def remove_or_leave_conversation_member(
    conversation_id: UUID,
    target_user_id: UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    conv, my_member = await _get_conversation_and_membership(
        db, conversation_id, current_user.id
    )
    if conv.type == "dm":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot remove members from a direct message",
        )

    is_self_leave = target_user_id == current_user.id
    if not is_self_leave:
        if not _can_manage_members(conv, my_member, current_user):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=(
                    "Only group admins can remove members"
                    if conv.type == "group"
                    else "Only faculty admins or super_admin can remove broadcast members"
                ),
            )

    target_member = (
        await db.execute(
            select(ConversationMember).where(
                ConversationMember.conversation_id == conv.id,
                ConversationMember.user_id == target_user_id,
            )
        )
    ).scalar_one_or_none()
    if target_member is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Member not found in this conversation",
        )

    if (
        not is_self_leave
        and conv.type == "broadcast"
        and target_member.role == "admin"
        and not _can_manage_roles(conv, my_member, current_user)
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only broadcast admins or super_admin can remove another admin",
        )

    was_admin = target_member.role == "admin"
    await db.delete(target_member)
    await db.flush()

    if was_admin:
        remaining = (
            await db.execute(
                select(ConversationMember, User)
                .join(User, User.id == ConversationMember.user_id)
                .where(ConversationMember.conversation_id == conv.id)
                .order_by(ConversationMember.last_read_at.asc())
            )
        ).all()
        if remaining and not any(m.role == "admin" for m, _ in remaining):
            if conv.type == "broadcast":
                successor = next(
                    (m for m, u in remaining if _is_faculty_user(u)),
                    remaining[0][0],
                )
            else:
                successor = remaining[0][0]
            successor.role = "admin"

    await db.commit()

    await chat_realtime_manager.publish_event(
        {
            "type": "member_removed",
            "conversation_id": str(conv.id),
            "user_id": str(target_user_id),
        }
    )
    chat_realtime_manager.remove_user_from_conversation(target_user_id, conv.id)
    await chat_realtime_manager.publish_event(
        {
            "type": "conversation_members_updated",
            "conversation_id": str(conv.id),
        }
    )

    if is_self_leave:
        return ConversationMembersOut(
            conversation_id=conv.id,
            type=conv.type,  # type: ignore[arg-type]
            title=conv.title,
            is_muted=my_member.is_muted,
            my_role=my_member.role,
            member_count=0,
            members=[],
        )

    return await _build_conversation_members_out(db, conv, my_member)


# ---------------------------------------------------------------------------
# Expo Push Tokens
# ---------------------------------------------------------------------------


@router.put("/push-token", response_model=PushTokenOut)
async def register_push_token(
    body: PushTokenUpsertRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    token_str = body.expo_push_token.strip()
    if len(token_str) < 10:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Invalid expo_push_token",
        )
    existing = (
        await db.execute(
            select(UserPushToken).where(
                UserPushToken.expo_push_token == token_str
            )
        )
    ).scalar_one_or_none()
    now = datetime.now(timezone.utc)

    if existing is not None:
        existing.user_id = current_user.id
        existing.platform = body.platform
        existing.updated_at = now
        row = existing
    else:
        row = UserPushToken(
            user_id=current_user.id,
            expo_push_token=token_str,
            platform=body.platform,
            updated_at=now,
        )
        db.add(row)

    await db.commit()
    await db.refresh(row)
    return row


@router.delete("/push-token", status_code=status.HTTP_204_NO_CONTENT)
async def unregister_push_token(
    expo_push_token: str | None = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    stmt = delete(UserPushToken).where(
        UserPushToken.user_id == current_user.id
    )
    if expo_push_token:
        stmt = stmt.where(
            UserPushToken.expo_push_token == expo_push_token.strip()
        )
    await db.execute(stmt)
    await db.commit()
    return None


@router.post("/push-token/test")
async def test_push_notification(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    tokens = list(
        (
            await db.execute(
                select(UserPushToken.expo_push_token).where(
                    UserPushToken.user_id == current_user.id
                )
            )
        )
        .scalars()
        .all()
    )
    if not tokens:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No push token registered for this account yet.",
        )

    payloads = [
        {
            "to": tok,
            "sound": "default",
            "priority": "high",
            "title": "DESPU Connect",
            "body": "Push notifications are active!",
            "channelId": "despu-messages",
            "data": {"type": "push_test"},
        }
        for tok in tokens
    ]
    expo_response = await send_expo_push_notifications(payloads, db=db)
    return {
        "tokens_targeted": len(tokens),
        "expo_response": expo_response,
    }


# ---------------------------------------------------------------------------
# Tamper-Proof Reporting & Superadmin Moderation
# ---------------------------------------------------------------------------


@router.post(
    "/reports",
    response_model=MessageReportOut,
    status_code=status.HTTP_201_CREATED,
)
async def report_message(
    body: CreateReportRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    msg = (
        await db.execute(select(Message).where(Message.id == body.message_id))
    ).scalar_one_or_none()
    if msg is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Message not found",
        )

    await _get_conversation_and_membership(
        db, msg.conversation_id, current_user.id
    )
    if msg.deleted_at is not None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot report a message that has been deleted",
        )

    if msg.is_e2ee:
        if body.revealed_plaintext is None or not body.reveal_key_b64:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="E2EE message reports require revealed_plaintext and reveal_key_b64",
            )
        is_verified = verify_franking_tag(
            body.reveal_key_b64,
            msg.conversation_id,
            msg.sender_id,
            body.revealed_plaintext,
            msg.franking_tag,
        )
        plaintext_to_store = body.revealed_plaintext
    else:
        if not msg.body_nonce:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Corrupted group message missing nonce",
            )
        plaintext_to_store = decrypt_server_message(
            msg.body_ciphertext,
            msg.body_nonce,
            msg.conversation_id,
            msg.sender_id,
        )
        is_verified = True

    report = MessageReport(
        reporter_id=current_user.id,
        reported_user_id=msg.sender_id,
        message_id=msg.id,
        revealed_plaintext=plaintext_to_store,
        is_cryptographically_verified=is_verified,
        reason=body.reason.strip(),
        status="pending",
        created_at=datetime.now(timezone.utc),
    )
    db.add(report)
    await db.commit()
    await db.refresh(report)
    return report


@router.get("/admin/reports", response_model=ReportListOut)
async def list_reports_for_superadmin(
    status_filter: Literal["pending", "reviewed", "resolved"] | None = Query(
        default=None, alias="status"
    ),
    _: User = Depends(require_roles(["super_admin"])),
    db: AsyncSession = Depends(get_db),
):
    stmt = select(MessageReport).order_by(MessageReport.created_at.desc())
    if status_filter is not None:
        stmt = stmt.where(MessageReport.status == status_filter)
    reports = list((await db.execute(stmt)).scalars().all())
    return ReportListOut(reports=reports)


@router.patch("/admin/reports/{report_id}", response_model=MessageReportOut)
async def update_report_status(
    report_id: UUID,
    body: UpdateReportStatusRequest,
    _: User = Depends(require_roles(["super_admin"])),
    db: AsyncSession = Depends(get_db),
):
    report = (
        await db.execute(
            select(MessageReport).where(MessageReport.id == report_id)
        )
    ).scalar_one_or_none()
    if report is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Report not found",
        )
    report.status = body.status
    await db.commit()
    await db.refresh(report)
    return report


_LEVEL_TO_ROLE: dict[int, str] = {
    0: "staff",
    1: "staff",
    2: "head",
    3: "head",
    100: "super_admin",
}


@router.post("/admin/faculty/level", response_model=UserOut)
async def update_faculty_access_level(
    body: FacultyLevelUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if current_user.access_level != 100:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only Super Admin (level 100) can update faculty access levels",
        )

    if body.access_level not in _LEVEL_TO_ROLE:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="access_level must be 0, 1, 2, 3, or 100",
        )

    target_user = (
        await db.execute(
            select(User)
            .options(selectinload(User.faculty_profile))
            .where(User.id == body.user_id)
        )
    ).scalar_one_or_none()
    if target_user is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Target user not found",
        )
    if target_user.account_type != "faculty":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Access level can only be updated for faculty accounts",
        )

    if (
        target_user.id == current_user.id
        and target_user.access_level == 100
        and body.access_level != 100
    ):
        super_admin_count = (
            await db.execute(
                select(func.count())
                .select_from(User)
                .where(User.access_level == 100)
            )
        ).scalar_one()
        if super_admin_count <= 1:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Cannot demote the last super_admin",
            )

    now = datetime.now(timezone.utc)
    target_user.access_level = body.access_level
    target_user.role = _LEVEL_TO_ROLE[body.access_level]

    faculty_profile = target_user.faculty_profile
    if faculty_profile is None:
        faculty_profile = FacultyProfile(
            user_id=target_user.id,
            access_level=body.access_level,
            level_updated_by=current_user.id,
            level_updated_at=now,
        )
        db.add(faculty_profile)
    else:
        faculty_profile.access_level = body.access_level
        faculty_profile.level_updated_by = current_user.id
        faculty_profile.level_updated_at = now

    await db.commit()
    target_user = (
        await db.execute(
            select(User)
            .options(selectinload(User.faculty_profile))
            .where(User.id == target_user.id)
            .execution_options(populate_existing=True)
        )
    ).scalar_one()
    return UserOut.model_validate(target_user)
