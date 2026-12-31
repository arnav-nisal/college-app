from datetime import datetime, timedelta, timezone
from typing import Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import and_, delete, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.auth import get_current_user
from app.database import get_db
from app.models import (
    AdminAuditLog,
    Conversation,
    ConversationMember,
    FacultyProfile,
    Message,
    MessageHiddenFor,
    MessageReaction,
    MessageReport,
    User,
    UserPushToken,
)
from app.schemas import FacultyLevelUpdateRequest, UserOut
from chat_crypto import (
    decrypt_message_body,
    decrypt_report_snapshot,
    encrypt_message_body,
    encrypt_report_snapshot,
    generate_wrapped_dek,
    unwrap_dek,
)
from chat_push import (
    build_expo_push_messages,
    is_within_working_hours,
    send_expo_push_notifications,
)
from chat_realtime import chat_realtime_manager

router = APIRouter()

FACULTY_ADMIN_ROLES = ("staff", "head", "admin", "super_admin")
BROADCAST_POSTER_CONVERSATION_ROLES = ("poster", "admin")
ALLOWED_REACTION_EMOJIS = ("👍", "❤️", "🙏", "😂", "😮")
_REACTION_ORDER = {emoji: idx for idx, emoji in enumerate(ALLOWED_REACTION_EMOJIS)}


# ---------------------------------------------------------------------------
# Pydantic Schemas (strictly snake_case)
# ---------------------------------------------------------------------------


class UserSearchResultOut(BaseModel):
    id: UUID
    name: str
    email: str
    role: str
    account_type: str = "student"
    dm_enabled: bool


class UserSearchListOut(BaseModel):
    users: list[UserSearchResultOut]


class PrivacySettingsPatchRequest(BaseModel):
    hide_notification_previews: bool | None = None
    silence_student_notifications_after_hours: bool | None = None


class PrivacySettingsOut(BaseModel):
    hide_notification_previews: bool
    silence_student_notifications_after_hours: bool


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


class ReplyPreviewOut(BaseModel):
    id: UUID
    sender_id: UUID
    sender_name: str | None = None
    plaintext: str | None = None
    is_deleted: bool = False


class MessageOut(BaseModel):
    id: UUID
    conversation_id: UUID
    sender_id: UUID
    sender_name: str | None = None
    plaintext: str | None = None
    reply_to_id: UUID | None = None
    reply_to: ReplyPreviewOut | None = None
    is_deleted: bool = False
    delivered_at: datetime | None = None
    deleted_for_everyone_at: datetime | None = None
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
    last_message_preview: str | None = None
    latest_message: MessageOut | None = None


class ConversationListOut(BaseModel):
    conversations: list[ConversationOut]


class ReadReceiptOut(BaseModel):
    conversation_id: UUID
    last_read_at: datetime


class SendMessageRequest(BaseModel):
    plaintext: str = Field(..., max_length=10000)
    reply_to_id: UUID | None = None


class MessageListOut(BaseModel):
    messages: list[MessageOut]
    next_cursor: str | None = None


ReportCategory = Literal[
    "harassment_bullying", "threats_violence", "abusive_explicit"
]
ReportStatus = Literal["pending", "reviewed", "dismissed", "action_taken"]


class CreateReportRequest(BaseModel):
    message_id: UUID
    category: ReportCategory
    reason_text: str = Field(..., max_length=2000)


class ReportOut(BaseModel):
    id: UUID
    reporter_id: UUID
    reporter_name: str
    reporter_email: str
    reported_user_id: UUID
    reported_user_name: str
    reported_user_email: str
    conversation_id: UUID
    message_id: UUID
    category: ReportCategory
    reason_text: str
    snapshot_plaintext: str
    status: ReportStatus
    reviewed_by: UUID | None = None
    reviewed_at: datetime | None = None
    created_at: datetime


class ReportListOut(BaseModel):
    reports: list[ReportOut]


class UpdateReportStatusRequest(BaseModel):
    status: Literal["reviewed", "dismissed", "action_taken"]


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


def _unwrap_conversation_dek(conv: Conversation) -> bytes:
    """Unwrap the 32-byte AES-256-GCM conversation DEK."""
    if not conv.encrypted_dek or not conv.dek_nonce:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Conversation encryption key is missing",
        )
    try:
        return unwrap_dek(str(conv.id), conv.encrypted_dek, conv.dek_nonce)
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to unwrap conversation encryption key",
        ) from exc


def _decrypt_message_text(msg: Message, dek: bytes) -> str | None:
    """Decrypt a non-deleted Message row using the conversation's unwrapped DEK."""
    if msg.deleted_for_everyone_at is not None:
        return None
    if not msg.body_nonce:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Corrupted message missing nonce",
        )
    try:
        return decrypt_message_body(
            dek,
            str(msg.conversation_id),
            str(msg.id),
            str(msg.sender_id),
            msg.body_ciphertext,
            msg.body_nonce,
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to decrypt conversation message",
        ) from exc


def _build_reply_preview(
    reply_msg: Message | None,
    sender_names: dict[UUID, str],
    dek: bytes,
) -> ReplyPreviewOut | None:
    if reply_msg is None:
        return None
    if reply_msg.deleted_for_everyone_at is not None:
        return ReplyPreviewOut(
            id=reply_msg.id,
            sender_id=reply_msg.sender_id,
            sender_name=sender_names.get(reply_msg.sender_id),
            plaintext=None,
            is_deleted=True,
        )
    text = _decrypt_message_text(reply_msg, dek)
    return ReplyPreviewOut(
        id=reply_msg.id,
        sender_id=reply_msg.sender_id,
        sender_name=sender_names.get(reply_msg.sender_id),
        plaintext=text[:240] if text is not None else None,
        is_deleted=False,
    )


def _serialize_message(
    msg: Message,
    *,
    plaintext: str | None = None,
    sender_name: str | None = None,
    reply_to: ReplyPreviewOut | None = None,
    reactions: list[ReactionSummaryOut] | None = None,
) -> MessageOut:
    """Serialize a unified envelope-encrypted Message ORM row."""
    if msg.deleted_for_everyone_at is not None:
        return MessageOut(
            id=msg.id,
            conversation_id=msg.conversation_id,
            sender_id=msg.sender_id,
            sender_name=sender_name,
            plaintext=None,
            reply_to_id=msg.reply_to_id,
            reply_to=None,
            is_deleted=True,
            delivered_at=msg.delivered_at,
            deleted_for_everyone_at=msg.deleted_for_everyone_at,
            reactions=[],
            created_at=msg.created_at,
        )

    return MessageOut(
        id=msg.id,
        conversation_id=msg.conversation_id,
        sender_id=msg.sender_id,
        sender_name=sender_name,
        plaintext=plaintext,
        reply_to_id=msg.reply_to_id,
        reply_to=reply_to,
        is_deleted=False,
        delivered_at=msg.delivered_at,
        deleted_for_everyone_at=None,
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
# User Directory & Privacy Settings
# ---------------------------------------------------------------------------


@router.get("/users/search", response_model=UserSearchListOut)
async def search_chat_users(
    q: str = Query(default="", max_length=100),
    limit: int = Query(default=20, ge=1, le=50),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    term = q.strip()
    stmt = select(User).where(User.id != current_user.id)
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
    users = list((await db.execute(stmt)).scalars().all())
    return UserSearchListOut(
        users=[
            UserSearchResultOut(
                id=usr.id,
                name=usr.full_name,
                email=usr.email,
                role=usr.role,
                account_type=usr.account_type,
                dm_enabled=usr.dm_enabled,
            )
            for usr in users
        ]
    )


@router.patch("/settings/privacy", response_model=PrivacySettingsOut)
async def update_privacy_settings(
    body: PrivacySettingsPatchRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    changed = False
    if (
        body.hide_notification_previews is not None
        and body.hide_notification_previews
        != current_user.hide_notification_previews
    ):
        current_user.hide_notification_previews = body.hide_notification_previews
        changed = True
    if (
        body.silence_student_notifications_after_hours is not None
        and current_user.role in FACULTY_ADMIN_ROLES
        and body.silence_student_notifications_after_hours
        != current_user.silence_student_notifications_after_hours
    ):
        current_user.silence_student_notifications_after_hours = (
            body.silence_student_notifications_after_hours
        )
        changed = True
    if changed:
        await db.commit()
    return PrivacySettingsOut(
        hide_notification_previews=current_user.hide_notification_previews,
        silence_student_notifications_after_hours=current_user.silence_student_notifications_after_hours,
    )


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
        [
            m.id
            for m in latest_by_conv.values()
            if m.deleted_for_everyone_at is None
        ],
        current_user.id,
    )

    sender_names: dict[UUID, str] = {
        usr.id: usr.full_name for _, usr in members_rows
    }
    missing_sender_ids = {
        m.sender_id
        for m in latest_by_conv.values()
        if m.sender_id not in sender_names
    }
    if missing_sender_ids:
        extra_senders = (
            await db.execute(
                select(User.id, User.full_name).where(
                    User.id.in_(missing_sender_ids)
                )
            )
        ).all()
        for uid, fname in extra_senders:
            sender_names[uid] = fname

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
            Message.deleted_for_everyone_at.is_(None),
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
        serialized_latest: MessageOut | None = None
        last_preview: str | None = None
        if latest_msg is not None:
            latest_plaintext: str | None = None
            if latest_msg.deleted_for_everyone_at is None:
                conv_dek = _unwrap_conversation_dek(conv)
                latest_plaintext = _decrypt_message_text(latest_msg, conv_dek)
                if latest_plaintext is not None:
                    last_preview = " ".join(latest_plaintext.split())[:120]
            serialized_latest = _serialize_message(
                latest_msg,
                plaintext=latest_plaintext,
                sender_name=sender_names.get(latest_msg.sender_id),
                reactions=latest_reactions_map.get(latest_msg.id, []),
            )

        results.append(
            ConversationOut(
                id=conv.id,
                type=conv.type,  # type: ignore[arg-type]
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
                last_message_preview=last_preview,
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

    # Locate an existing 1-on-1 DM between caller and recipient via canonical pair key
    pair_key = (
        f"{min(str(current_user.id), str(recipient.id))}:"
        f"{max(str(current_user.id), str(recipient.id))}"
    )
    existing_conv = (
        await db.execute(
            select(Conversation).where(Conversation.dm_pair_key == pair_key)
        )
    ).scalar_one_or_none()

    if existing_conv is None:
        # Legacy fallback for DM rows created before dm_pair_key existed
        caller_dm_subq = (
            select(ConversationMember.conversation_id)
            .join(
                Conversation,
                Conversation.id == ConversationMember.conversation_id,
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
            .order_by(Conversation.created_at.asc())
            .limit(1)
        )
        existing_conv = (await db.execute(existing_stmt)).scalar_one_or_none()
        if existing_conv is not None and existing_conv.dm_pair_key is None:
            existing_conv.dm_pair_key = pair_key
            try:
                await db.commit()
            except IntegrityError:
                await db.rollback()
                existing_conv = (
                    await db.execute(
                        select(Conversation).where(
                            Conversation.dm_pair_key == pair_key
                        )
                    )
                ).scalar_one_or_none()

    created_new_dm = False
    if existing_conv is None:
        now = datetime.now(timezone.utc)
        conv_id = uuid4()
        encrypted_dek, dek_nonce = generate_wrapped_dek(str(conv_id))
        existing_conv = Conversation(
            id=conv_id,
            type="dm",
            title=None,
            dm_pair_key=pair_key,
            encrypted_dek=encrypted_dek,
            dek_nonce=dek_nonce,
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
        try:
            await db.commit()
            created_new_dm = True
        except IntegrityError:
            await db.rollback()
            existing_conv = (
                await db.execute(
                    select(Conversation).where(
                        Conversation.dm_pair_key == pair_key
                    )
                )
            ).scalar_one()

    if created_new_dm:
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
                Message.deleted_for_everyone_at.is_(None),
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
        if latest_msg is not None and latest_msg.deleted_for_everyone_at is None
        else {}
    )
    serialized_latest: MessageOut | None = None
    last_preview: str | None = None
    if latest_msg is not None:
        latest_plaintext: str | None = None
        if latest_msg.deleted_for_everyone_at is None:
            conv_dek = _unwrap_conversation_dek(existing_conv)
            latest_plaintext = _decrypt_message_text(latest_msg, conv_dek)
            if latest_plaintext is not None:
                last_preview = " ".join(latest_plaintext.split())[:120]
        sender_name = (
            current_user.full_name
            if latest_msg.sender_id == current_user.id
            else recipient.full_name
        )
        serialized_latest = _serialize_message(
            latest_msg,
            plaintext=latest_plaintext,
            sender_name=sender_name,
            reactions=latest_reactions.get(latest_msg.id, []),
        )

    return ConversationOut(
        id=existing_conv.id,
        type="dm",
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
        last_message_preview=last_preview,
        latest_message=serialized_latest,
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
    if current_user.role not in FACULTY_ADMIN_ROLES:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only faculty or admins can create groups or broadcast channels",
        )

    if body.type == "group" and body.poster_ids:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Groups only support admin and member roles",
        )

    other_ids = set(body.member_ids) | set(body.poster_ids)
    other_ids.discard(current_user.id)

    users_by_id: dict[UUID, User] = {}
    if other_ids:
        found_users = (
            await db.execute(select(User).where(User.id.in_(other_ids)))
        ).scalars().all()
        users_by_id = {u.id: u for u in found_users}
        missing = other_ids - set(users_by_id)
        if missing:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="One or more specified member users were not found",
            )

    poster_set = set(body.poster_ids) - {current_user.id}
    if body.type == "broadcast":
        for uid in poster_set:
            if not _is_faculty_user(users_by_id[uid]):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Only faculty accounts can hold poster or admin roles in broadcasts",
                )

    now = datetime.now(timezone.utc)
    clean_title = body.title.strip()
    if not clean_title:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Conversation title cannot be empty",
        )
    conv_id = uuid4()
    encrypted_dek, dek_nonce = generate_wrapped_dek(str(conv_id))
    conv = Conversation(
        id=conv_id,
        type=body.type,
        title=clean_title,
        encrypted_dek=encrypted_dek,
        dek_nonce=dek_nonce,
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

    for mem in members_to_add:
        chat_realtime_manager.register_user_in_conversation(mem.user_id, conv.id)

    return ConversationOut(
        id=conv.id,
        type=conv.type,  # type: ignore[arg-type]
        title=conv.title,
        created_by=conv.created_by,
        created_at=conv.created_at,
        my_role=creator_member.role,
        last_read_at=creator_member.last_read_at,
        is_muted=creator_member.is_muted,
        unread_count=0,
        member_count=len(members_to_add),
        peer=None,
        last_message_preview=None,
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
    conv, _ = await _get_conversation_and_membership(
        db, conversation_id, current_user.id
    )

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
    if not rows:
        return MessageListOut(messages=[], next_cursor=None)

    dek = _unwrap_conversation_dek(conv)
    reactions_map = await _build_reactions_map(
        db,
        [row.id for row in rows if row.deleted_for_everyone_at is None],
        current_user.id,
    )

    rows_by_id: dict[UUID, Message] = {r.id: r for r in rows}
    missing_reply_ids = {
        r.reply_to_id
        for r in rows
        if r.reply_to_id is not None and r.reply_to_id not in rows_by_id
    }
    if missing_reply_ids:
        extra_replies = (
            await db.execute(
                select(Message).where(
                    Message.conversation_id == conversation_id,
                    Message.id.in_(missing_reply_ids),
                    ~Message.id.in_(hidden_subq),
                )
            )
        ).scalars().all()
        for rm in extra_replies:
            rows_by_id[rm.id] = rm

    all_sender_ids = {m.sender_id for m in rows_by_id.values()}
    sender_names: dict[UUID, str] = {}
    if all_sender_ids:
        sender_rows = (
            await db.execute(
                select(User.id, User.full_name).where(
                    User.id.in_(all_sender_ids)
                )
            )
        ).all()
        sender_names = {uid: fname for uid, fname in sender_rows}

    serialized: list[MessageOut] = []
    for row in rows:
        reply_preview: ReplyPreviewOut | None = None
        if row.reply_to_id is not None and row.deleted_for_everyone_at is None:
            reply_preview = _build_reply_preview(
                rows_by_id.get(row.reply_to_id),
                sender_names,
                dek,
            )
        plaintext = _decrypt_message_text(row, dek)
        serialized.append(
            _serialize_message(
                row,
                plaintext=plaintext,
                sender_name=sender_names.get(row.sender_id),
                reply_to=reply_preview,
                reactions=reactions_map.get(row.id, []),
            )
        )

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

    if conv.type == "broadcast":
        if (
            member.role not in BROADCAST_POSTER_CONVERSATION_ROLES
            and current_user.role not in FACULTY_ADMIN_ROLES
        ):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only authorized posters or faculty can post in broadcast channels",
            )

    if not body.plaintext or not body.plaintext.strip():
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Message plaintext cannot be empty",
        )

    reply_parent: Message | None = None
    reply_parent_sender_name: str | None = None
    if body.reply_to_id is not None:
        reply_parent = (
            await db.execute(
                select(Message).where(
                    Message.id == body.reply_to_id,
                    Message.conversation_id == conversation_id,
                )
            )
        ).scalar_one_or_none()
        if reply_parent is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Replied-to message not found in this conversation",
            )
        reply_parent_sender_name = (
            await db.execute(
                select(User.full_name).where(User.id == reply_parent.sender_id)
            )
        ).scalar_one_or_none()

    dek = _unwrap_conversation_dek(conv)
    msg_id = uuid4()
    body_ciphertext, body_nonce = encrypt_message_body(
        dek,
        str(conv.id),
        str(msg_id),
        str(current_user.id),
        body.plaintext,
    )
    msg = Message(
        id=msg_id,
        conversation_id=conv.id,
        sender_id=current_user.id,
        body_ciphertext=body_ciphertext,
        body_nonce=body_nonce,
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
    online_recipients: set[UUID] = set()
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

    reply_preview = _build_reply_preview(
        reply_parent,
        {reply_parent.sender_id: reply_parent_sender_name}
        if reply_parent and reply_parent_sender_name
        else {},
        dek,
    )
    serialized = _serialize_message(
        msg,
        plaintext=body.plaintext,
        sender_name=current_user.full_name,
        reply_to=reply_preview,
    )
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
            select(
                ConversationMember.user_id,
                UserPushToken.expo_push_token,
                User.hide_notification_previews,
                User.account_type,
                User.role,
                User.silence_student_notifications_after_hours,
            )
            .join(
                UserPushToken,
                UserPushToken.user_id == ConversationMember.user_id,
            )
            .join(User, User.id == ConversationMember.user_id)
            .where(
                ConversationMember.conversation_id == conv.id,
                ConversationMember.is_muted.is_(False),
                ConversationMember.user_id != current_user.id,
            )
        )
    ).all()
    sender_is_student = (
        current_user.role == "student" and current_user.account_type == "student"
    )
    outside_working_hours = not is_within_working_hours()
    offline_recipients = [
        (tok, bool(hide_previews))
        for uid, tok, hide_previews, acct_type, role, silence_after_hours in push_rows
        if uid not in online_recipients
        and not (
            sender_is_student
            and outside_working_hours
            and bool(silence_after_hours)
            and (acct_type == "faculty" or role in FACULTY_ADMIN_ROLES)
        )
    ]
    if offline_recipients:
        push_payloads = build_expo_push_messages(
            offline_recipients,
            conversation_id=conv.id,
            conversation_title=conv.title,
            conversation_type=conv.type,
            sender_name=current_user.full_name,
            plaintext_preview=body.plaintext,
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

    if msg.deleted_for_everyone_at is None:
        msg.deleted_for_everyone_at = now
        msg.body_ciphertext = ""
        msg.body_nonce = ""
        await db.commit()

    deleted_at_val = msg.deleted_for_everyone_at
    await chat_realtime_manager.publish_event(
        {
            "type": "message_deleted",
            "conversation_id": str(msg.conversation_id),
            "message_id": str(msg.id),
            "deleted_at": deleted_at_val.isoformat() if deleted_at_val else now.isoformat(),
            "deleted_by": str(current_user.id),
        }
    )
    return DeleteMessageOut(
        message_id=msg.id,
        scope="everyone",
        deleted_at=msg.deleted_for_everyone_at,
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
    if msg.deleted_for_everyone_at is not None:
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
        try:
            await db.commit()
        except IntegrityError:
            await db.rollback()
            return await _build_conversation_members_out(db, conv, my_member)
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
                    None,
                )
            else:
                successor = remaining[0][0]
            if successor is not None:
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
# Safety Reporting & Superadmin Moderation
# ---------------------------------------------------------------------------


def _require_super_admin_level(user: User) -> None:
    if user.access_level != 100:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only Super Admin (level 100) can access this resource",
        )


def _serialize_report_out(
    report: MessageReport,
    users_by_id: dict[UUID, User],
    snapshot_plaintext: str,
) -> ReportOut:
    reporter = users_by_id.get(report.reporter_id)
    reported = users_by_id.get(report.reported_user_id)
    return ReportOut(
        id=report.id,
        reporter_id=report.reporter_id,
        reporter_name=reporter.full_name if reporter else "Unknown User",
        reporter_email=reporter.email if reporter else "",
        reported_user_id=report.reported_user_id,
        reported_user_name=reported.full_name if reported else "Unknown User",
        reported_user_email=reported.email if reported else "",
        conversation_id=report.conversation_id,
        message_id=report.message_id,
        category=report.category,  # type: ignore[arg-type]
        reason_text=report.reason_text,
        snapshot_plaintext=snapshot_plaintext,
        status=report.status,  # type: ignore[arg-type]
        reviewed_by=report.reviewed_by,
        reviewed_at=report.reviewed_at,
        created_at=report.created_at,
    )


@router.post(
    "/reports",
    response_model=ReportOut,
    status_code=status.HTTP_201_CREATED,
)
async def report_message(
    body: CreateReportRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    reason_clean = body.reason_text.strip()
    if len(reason_clean) < 30:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Please provide at least 30 characters explaining the harassment or safety issue.",
        )

    msg = (
        await db.execute(select(Message).where(Message.id == body.message_id))
    ).scalar_one_or_none()
    if msg is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Message not found",
        )

    conv, _ = await _get_conversation_and_membership(
        db, msg.conversation_id, current_user.id
    )
    if msg.deleted_for_everyone_at is not None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot report a message that has been deleted",
        )
    if msg.sender_id == current_user.id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="You cannot report your own message.",
        )

    dup = (
        await db.execute(
            select(MessageReport.id).where(
                MessageReport.reporter_id == current_user.id,
                MessageReport.message_id == msg.id,
            )
        )
    ).scalar_one_or_none()
    if dup is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="You have already reported this message.",
        )

    # Serialize report-quota checks per reporter on Postgres
    await db.execute(
        select(User.id).where(User.id == current_user.id).with_for_update()
    )
    now = datetime.now(timezone.utc)
    cutoff = now - timedelta(days=7)
    recent_count = (
        await db.execute(
            select(func.count())
            .select_from(MessageReport)
            .where(
                MessageReport.reporter_id == current_user.id,
                MessageReport.created_at >= cutoff,
            )
        )
    ).scalar_one()
    if recent_count >= 2:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Safety report limit reached (maximum 2 reports per 7 days).",
        )

    dek = _unwrap_conversation_dek(conv)
    snapshot_plaintext = _decrypt_message_text(msg, dek) or ""
    report_id = uuid4()
    snapshot_ciphertext, snapshot_nonce = encrypt_report_snapshot(
        str(report_id), snapshot_plaintext
    )

    report = MessageReport(
        id=report_id,
        reporter_id=current_user.id,
        reported_user_id=msg.sender_id,
        conversation_id=conv.id,
        message_id=msg.id,
        category=body.category,
        reason_text=reason_clean,
        snapshot_ciphertext=snapshot_ciphertext,
        snapshot_nonce=snapshot_nonce,
        status="pending",
        created_at=now,
    )
    db.add(report)
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="You have already reported this message.",
        )

    reported_user = (
        await db.execute(select(User).where(User.id == msg.sender_id))
    ).scalar_one()
    return _serialize_report_out(
        report,
        {current_user.id: current_user, reported_user.id: reported_user},
        snapshot_plaintext,
    )


@router.get("/admin/reports", response_model=ReportListOut)
async def list_reports_for_superadmin(
    status_filter: ReportStatus | None = Query(default=None, alias="status"),
    before: datetime | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    _require_super_admin_level(current_user)

    stmt = select(MessageReport).order_by(MessageReport.created_at.desc())
    if status_filter is not None:
        stmt = stmt.where(MessageReport.status == status_filter)
    if before is not None:
        stmt = stmt.where(MessageReport.created_at < _normalize_utc(before))
    stmt = stmt.limit(limit)
    reports = list((await db.execute(stmt)).scalars().all())

    user_ids = {
        uid
        for r in reports
        for uid in (r.reporter_id, r.reported_user_id)
    }
    users_by_id: dict[UUID, User] = {}
    if user_ids:
        user_rows = (
            await db.execute(select(User).where(User.id.in_(user_ids)))
        ).scalars().all()
        users_by_id = {u.id: u for u in user_rows}

    items: list[ReportOut] = []
    for report in reports:
        snapshot_plaintext = decrypt_report_snapshot(
            str(report.id), report.snapshot_ciphertext, report.snapshot_nonce
        )
        items.append(
            _serialize_report_out(report, users_by_id, snapshot_plaintext)
        )

    db.add(
        AdminAuditLog(
            admin_id=current_user.id,
            action="view_report_queue",
            target_id=None,
            details=f"filter={status_filter or 'all'}, count={len(items)}",
            created_at=datetime.now(timezone.utc),
        )
    )
    await db.commit()
    return ReportListOut(reports=items)


@router.patch("/admin/reports/{report_id}", response_model=ReportOut)
async def update_report_status(
    report_id: UUID,
    body: UpdateReportStatusRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    _require_super_admin_level(current_user)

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

    now = datetime.now(timezone.utc)
    report.status = body.status
    report.reviewed_by = current_user.id
    report.reviewed_at = now
    db.add(
        AdminAuditLog(
            admin_id=current_user.id,
            action="resolve_report",
            target_id=str(report.id),
            details=f"status={body.status}",
            created_at=now,
        )
    )
    await db.commit()

    user_rows = (
        await db.execute(
            select(User).where(
                User.id.in_([report.reporter_id, report.reported_user_id])
            )
        )
    ).scalars().all()
    users_by_id = {u.id: u for u in user_rows}
    snapshot_plaintext = decrypt_report_snapshot(
        str(report.id), report.snapshot_ciphertext, report.snapshot_nonce
    )
    return _serialize_report_out(report, users_by_id, snapshot_plaintext)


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

    db.add(
        AdminAuditLog(
            admin_id=current_user.id,
            action="update_faculty_level",
            target_id=str(target_user.id),
            details=f"new_level={body.access_level}",
            created_at=now,
        )
    )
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
