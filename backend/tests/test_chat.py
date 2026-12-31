import base64
from datetime import datetime, timedelta, timezone
import os
from uuid import UUID

from cryptography.exceptions import InvalidTag
from fastapi.testclient import TestClient
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import (
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from starlette.websockets import WebSocketDisconnect

from app.auth import create_access_token
from app.config import settings
from app.database import Base, get_db
from app.models import AdminAuditLog, Conversation, Message, MessageReport, User
from chat_crypto import decrypt_message_body, decrypt_report_snapshot, unwrap_dek
import chat_routes
from chat_realtime import chat_realtime_manager
from main import app

TEST_MASTER_KEY_B64 = base64.b64encode(b"M" * 32).decode("ascii")


@pytest.fixture(autouse=True)
def _configure_chat_test_env(monkeypatch):
    monkeypatch.setattr(
        settings, "MESSAGE_ENCRYPTION_MASTER_KEY", TEST_MASTER_KEY_B64
    )
    monkeypatch.setattr(settings, "REDIS_URL", None)
    chat_realtime_manager._redis = None
    chat_realtime_manager._user_sockets.clear()
    chat_realtime_manager._socket_conversations.clear()
    chat_realtime_manager._conversation_sockets.clear()
    chat_realtime_manager._last_presence_refresh.clear()
    chat_realtime_manager._last_typing_publish.clear()
    yield
    chat_realtime_manager._user_sockets.clear()
    chat_realtime_manager._socket_conversations.clear()
    chat_realtime_manager._conversation_sockets.clear()


async def _create_user(
    db: AsyncSession,
    *,
    email: str,
    full_name: str,
    role: str = "student",
    dm_enabled: bool = True,
) -> tuple[User, dict[str, str]]:
    user = User(
        google_sub=f"sub-{email}",
        email=email,
        full_name=full_name,
        role=role,
        account_type="student" if role == "student" else "faculty",
        access_level=100 if role == "super_admin" else 0,
        college_id=email.split("@")[0],
        dm_enabled=dm_enabled,
        is_profile_complete=True,
    )
    db.add(user)
    await db.commit()
    await db.refresh(user)
    token = create_access_token(user.id, user.role)
    return user, {"Authorization": f"Bearer {token}"}


@pytest.mark.asyncio
async def test_legacy_dm_enabled_false_does_not_block_student_dm_creation(
    client, test_db
):
    """2. Legacy /chat/settings/dm is removed (404/405) and dm_enabled=False never blocks student DMs."""
    student, h_student = await _create_user(
        test_db, email="2024010@despu.edu.in", full_name="Student One"
    )
    faculty, h_faculty = await _create_user(
        test_db,
        email="prof.mehta@despu.edu.in",
        full_name="Prof Mehta",
        role="staff",
        dm_enabled=False,
    )

    # Dead PATCH /chat/settings/dm route is removed
    removed = await client.patch(
        "/chat/settings/dm", json={"dm_enabled": False}, headers=h_faculty
    )
    assert removed.status_code in (404, 405)

    # Student DM creation succeeds even when faculty has legacy dm_enabled=False in DB
    allowed = await client.post(
        "/chat/conversations/dm",
        json={"recipient_id": str(faculty.id)},
        headers=h_student,
    )
    assert allowed.status_code == 200
    conv_data = allowed.json()
    assert conv_data["type"] == "dm"
    assert conv_data["peer"]["id"] == str(faculty.id)

    dms_tab = await client.get("/chat/conversations?tab=dms", headers=h_student)
    assert len(dms_tab.json()["conversations"]) == 1
    groups_tab = await client.get(
        "/chat/conversations?tab=groups", headers=h_student
    )
    assert groups_tab.json()["conversations"] == []

    # Subsequent DM lookup returns the exact same conversation
    allowed_again = await client.post(
        "/chat/conversations/dm",
        json={"recipient_id": str(faculty.id)},
        headers=h_student,
    )
    assert allowed_again.status_code == 200
    assert allowed_again.json()["id"] == conv_data["id"]


@pytest.mark.asyncio
async def test_broadcast_write_lock_blocks_regular_student(client, test_db):
    """3. Broadcast channel write-lock blocks regular student posts (403)."""
    student, h_student = await _create_user(
        test_db, email="2024020@despu.edu.in", full_name="Regular Student"
    )
    staff, h_staff = await _create_user(
        test_db,
        email="hod.cs@despu.edu.in",
        full_name="HOD CS",
        role="head",
    )

    # Student cannot create a group or broadcast channel
    denied_group = await client.post(
        "/chat/conversations/group",
        json={
            "type": "group",
            "title": "Unofficial Group",
            "member_ids": [str(staff.id)],
        },
        headers=h_student,
    )
    assert denied_group.status_code == 403
    assert (
        denied_group.json()["detail"]
        == "Only faculty or admins can create groups or broadcast channels"
    )

    denied_create = await client.post(
        "/chat/conversations/group",
        json={
            "type": "broadcast",
            "title": "Unofficial Broadcast",
            "member_ids": [str(staff.id)],
        },
        headers=h_student,
    )
    assert denied_create.status_code == 403
    assert (
        denied_create.json()["detail"]
        == "Only faculty or admins can create groups or broadcast channels"
    )

    # Head creates broadcast channel with student as regular member
    created = await client.post(
        "/chat/conversations/group",
        json={
            "type": "broadcast",
            "title": "SOET Official Circulars",
            "member_ids": [str(student.id)],
        },
        headers=h_staff,
    )
    assert created.status_code == 201
    conv_id = created.json()["id"]

    # Regular student cannot post in broadcast channel
    student_post = await client.post(
        f"/chat/conversations/{conv_id}/messages",
        json={"plaintext": "Hello everyone!"},
        headers=h_student,
    )
    assert student_post.status_code == 403

    # Head can post; student sees unread_count=1 and clears via /read
    staff_post = await client.post(
        f"/chat/conversations/{conv_id}/messages",
        json={"plaintext": "Mid-sem timetable published."},
        headers=h_staff,
    )
    assert staff_post.status_code == 201
    assert staff_post.json()["plaintext"] == "Mid-sem timetable published."

    groups_res = await client.get(
        "/chat/conversations?tab=groups", headers=h_student
    )
    assert groups_res.status_code == 200
    convs = groups_res.json()["conversations"]
    assert len(convs) == 1
    assert convs[0]["unread_count"] == 1
    assert convs[0]["last_message_preview"] == "Mid-sem timetable published."
    assert convs[0]["latest_message"]["plaintext"] == "Mid-sem timetable published."

    read_res = await client.post(
        f"/chat/conversations/{conv_id}/read", headers=h_student
    )
    assert read_res.status_code == 200

    groups_after = await client.get(
        "/chat/conversations?tab=groups", headers=h_student
    )
    assert groups_after.json()["conversations"][0]["unread_count"] == 0


@pytest.mark.asyncio
async def test_group_envelope_encryption_replies_and_pagination(client, test_db):
    """4. Unified 2-tier envelope encryption, AAD tamper protection, reply_to hydration, and pagination."""
    s1, h1 = await _create_user(
        test_db, email="prof.group@despu.edu.in", full_name="Member One", role="staff"
    )
    s2, h2 = await _create_user(
        test_db, email="2024031@despu.edu.in", full_name="Member Two"
    )
    outsider, h_outsider = await _create_user(
        test_db, email="2024032@despu.edu.in", full_name="Outsider"
    )

    grp = await client.post(
        "/chat/conversations/group",
        json={
            "type": "group",
            "title": "TY CSE Div A",
            "member_ids": [str(s2.id)],
        },
        headers=h1,
    )
    assert grp.status_code == 201
    conv_id = grp.json()["id"]

    # Empty / whitespace-only plaintext rejected with 422
    empty_res = await client.post(
        f"/chat/conversations/{conv_id}/messages",
        json={"plaintext": "   "},
        headers=h1,
    )
    assert empty_res.status_code == 422

    # Send 3 messages (with #3 replying to #1) for cursor pagination + encryption verification
    sent_ids: list[str] = []
    for i in range(1, 4):
        payload = {"plaintext": f"Group update #{i}"}
        if i == 3:
            payload["reply_to_id"] = sent_ids[0]
        res = await client.post(
            f"/chat/conversations/{conv_id}/messages",
            json=payload,
            headers=h1,
        )
        assert res.status_code == 201
        data = res.json()
        assert data["plaintext"] == f"Group update #{i}"
        assert data["is_deleted"] is False
        sent_ids.append(data["id"])

    # Verify DB stores wrapped DEK on Conversation and encrypted ciphertext on Message
    db_conv = (
        await test_db.execute(
            select(Conversation).where(Conversation.id == UUID(conv_id))
        )
    ).scalar_one()
    assert db_conv.encrypted_dek != ""
    assert db_conv.dek_nonce != ""
    dek = unwrap_dek(str(db_conv.id), db_conv.encrypted_dek, db_conv.dek_nonce)

    db_msgs = list(
        (
            await test_db.execute(
                select(Message)
                .where(Message.conversation_id == UUID(conv_id))
                .order_by(Message.created_at.asc())
            )
        )
        .scalars()
        .all()
    )
    assert len(db_msgs) == 3
    first_msg = db_msgs[0]
    assert "Group update #1" not in first_msg.body_ciphertext
    assert first_msg.body_nonce != ""

    # Verify AAD tampering and ciphertext tampering fail decryption
    with pytest.raises(InvalidTag):
        decrypt_message_body(
            dek,
            "00000000-0000-0000-0000-000000000000",  # wrong conversation AAD
            str(first_msg.id),
            str(first_msg.sender_id),
            first_msg.body_ciphertext,
            first_msg.body_nonce,
        )
    raw_ct = bytearray(base64.b64decode(first_msg.body_ciphertext))
    raw_ct[0] ^= 0xFF
    tampered_ct = base64.b64encode(bytes(raw_ct)).decode("ascii")
    with pytest.raises(InvalidTag):
        decrypt_message_body(
            dek,
            str(first_msg.conversation_id),
            str(first_msg.id),
            str(first_msg.sender_id),
            tampered_ct,
            first_msg.body_nonce,
        )

    # Outsider cannot read messages
    outsider_read = await client.get(
        f"/chat/conversations/{conv_id}/messages", headers=h_outsider
    )
    assert outsider_read.status_code == 403

    # Member 2 reads page 1 (limit=2): note msg #3's reply_to preview is hydrated even when #1 is on page 2!
    page1 = await client.get(
        f"/chat/conversations/{conv_id}/messages?limit=2", headers=h2
    )
    assert page1.status_code == 200
    p1_data = page1.json()
    assert [m["plaintext"] for m in p1_data["messages"]] == [
        "Group update #3",
        "Group update #2",
    ]
    assert p1_data["messages"][0]["reply_to"]["id"] == sent_ids[0]
    assert p1_data["messages"][0]["reply_to"]["plaintext"] == "Group update #1"
    assert p1_data["next_cursor"] is not None

    page2 = await client.get(
        f"/chat/conversations/{conv_id}/messages",
        params={"before": p1_data["next_cursor"], "limit": 2},
        headers=h2,
    )
    assert page2.status_code == 200
    assert [m["plaintext"] for m in page2.json()["messages"]] == ["Group update #1"]
    assert page2.json()["next_cursor"] is None


@pytest.mark.asyncio
async def test_unified_dm_envelope_encryption_and_dek_isolation(client, test_db):
    """5. DMs use unified plaintext send/read backed by distinct per-conversation wrapped DEKs."""
    alice, h_alice = await _create_user(
        test_db, email="2024040@despu.edu.in", full_name="Alice"
    )
    bob, h_bob = await _create_user(
        test_db, email="2024041@despu.edu.in", full_name="Bob"
    )
    carol, _ = await _create_user(
        test_db, email="2024042@despu.edu.in", full_name="Carol"
    )

    dm1 = (
        await client.post(
            "/chat/conversations/dm",
            json={"recipient_id": str(bob.id)},
            headers=h_alice,
        )
    ).json()
    dm2 = (
        await client.post(
            "/chat/conversations/dm",
            json={"recipient_id": str(carol.id)},
            headers=h_alice,
        )
    ).json()

    secret = "Meet me at the library at 4pm"
    send_res = await client.post(
        f"/chat/conversations/{dm1['id']}/messages",
        json={"plaintext": secret},
        headers=h_alice,
    )
    assert send_res.status_code == 201
    msg_data = send_res.json()
    assert msg_data["plaintext"] == secret
    assert msg_data["sender_name"] == "Alice"
    assert msg_data["is_deleted"] is False

    # Verify DB message body_ciphertext does not contain plaintext and conversations have distinct encrypted_deks
    db_msg = (
        await test_db.execute(select(Message).where(Message.id == UUID(msg_data["id"])))
    ).scalar_one()
    assert secret not in db_msg.body_ciphertext
    assert base64.b64encode(secret.encode()).decode() not in db_msg.body_ciphertext

    c1 = (
        await test_db.execute(select(Conversation).where(Conversation.id == UUID(dm1["id"])))
    ).scalar_one()
    c2 = (
        await test_db.execute(select(Conversation).where(Conversation.id == UUID(dm2["id"])))
    ).scalar_one()
    assert c1.encrypted_dek != c2.encrypted_dek

    # Bob reads decrypted DM + inbox preview
    bob_msgs = await client.get(
        f"/chat/conversations/{dm1['id']}/messages", headers=h_bob
    )
    assert bob_msgs.status_code == 200
    assert bob_msgs.json()["messages"][0]["plaintext"] == secret

    bob_inbox = (
        await client.get("/chat/conversations?tab=dms", headers=h_bob)
    ).json()
    assert bob_inbox["conversations"][0]["last_message_preview"] == secret

    # Reporting a DM encrypts isolated single-message snapshot and decrypts cleanly
    rep_res = await client.post(
        "/chat/reports",
        json={
            "message_id": msg_data["id"],
            "category": "harassment_bullying",
            "reason_text": "Repeated unwanted messages causing ongoing harassment.",
        },
        headers=h_bob,
    )
    assert rep_res.status_code == 201
    rep_json = rep_res.json()
    assert rep_json["snapshot_plaintext"] == secret
    assert rep_json["category"] == "harassment_bullying"

    db_rep = (
        await test_db.execute(
            select(MessageReport).where(MessageReport.id == UUID(rep_json["id"]))
        )
    ).scalar_one()
    assert secret not in db_rep.snapshot_ciphertext
    assert (
        decrypt_report_snapshot(
            str(db_rep.id), db_rep.snapshot_ciphertext, db_rep.snapshot_nonce
        )
        == secret
    )


@pytest.mark.asyncio
async def test_super_admin_cannot_access_private_chats(client, test_db):
    """Verify Super Admin (access_level=100) has zero bypass to non-member DMs/chats (403)."""
    alice, h_alice = await _create_user(
        test_db, email="2024045@despu.edu.in", full_name="Alice Private"
    )
    bob, h_bob = await _create_user(
        test_db, email="2024046@despu.edu.in", full_name="Bob Private"
    )
    _, h_super = await _create_user(
        test_db,
        email="dean.super@despu.edu.in",
        full_name="Super Admin",
        role="super_admin",
    )

    dm_id = (
        await client.post(
            "/chat/conversations/dm",
            json={"recipient_id": str(bob.id)},
            headers=h_alice,
        )
    ).json()["id"]
    msg_id = (
        await client.post(
            f"/chat/conversations/{dm_id}/messages",
            json={"plaintext": "Private peer message"},
            headers=h_alice,
        )
    ).json()["id"]

    # Super Admin inbox does not contain Alice-Bob DM
    sa_dms = await client.get("/chat/conversations?tab=dms", headers=h_super)
    assert sa_dms.status_code == 200
    assert sa_dms.json()["conversations"] == []

    # Every conversation/message endpoint rejects non-member super_admin with 403
    assert (await client.get(f"/chat/conversations/{dm_id}/messages", headers=h_super)).status_code == 403
    assert (
        await client.post(
            f"/chat/conversations/{dm_id}/messages",
            json={"plaintext": "Sneak in"},
            headers=h_super,
        )
    ).status_code == 403
    assert (await client.post(f"/chat/conversations/{dm_id}/read", headers=h_super)).status_code == 403
    assert (
        await client.patch(
            f"/chat/conversations/{dm_id}/mute",
            json={"is_muted": True},
            headers=h_super,
        )
    ).status_code == 403
    assert (await client.get(f"/chat/conversations/{dm_id}/members", headers=h_super)).status_code == 403
    assert (
        await client.put(
            f"/chat/messages/{msg_id}/reaction",
            json={"emoji": "👍"},
            headers=h_super,
        )
    ).status_code == 403
    assert (await client.delete(f"/chat/messages/{msg_id}?scope=everyone", headers=h_super)).status_code == 403
    assert (
        await client.post(
            "/chat/reports",
            json={
                "message_id": msg_id,
                "category": "harassment_bullying",
                "reason_text": "Super admin attempting unauthorized report submission.",
            },
            headers=h_super,
        )
    ).status_code == 403
    assert alice.id != bob.id


@pytest.mark.asyncio
async def test_superadmin_reports_rbac(client, test_db):
    """6. Moderation RBAC (access_level==100), encrypted report snapshots, and AdminAuditLog trail."""
    student, h_student = await _create_user(
        test_db, email="2024050@despu.edu.in", full_name="Student Reporter"
    )
    staff, h_staff = await _create_user(
        test_db, email="staff50@despu.edu.in", full_name="Staff Member", role="staff"
    )
    head, h_head = await _create_user(
        test_db, email="head50@despu.edu.in", full_name="HOD CSE", role="head"
    )
    super_admin, h_super = await _create_user(
        test_db,
        email="admin@despu.edu.in",
        full_name="Super Admin",
        role="super_admin",
    )

    grp = await client.post(
        "/chat/conversations/group",
        json={
            "type": "group",
            "title": "Project Group",
            "member_ids": [str(student.id)],
        },
        headers=h_staff,
    )
    conv_id = grp.json()["id"]
    msg_res = await client.post(
        f"/chat/conversations/{conv_id}/messages",
        json={"plaintext": "Threatening message in group chat"},
        headers=h_staff,
    )
    msg_id = msg_res.json()["id"]

    report_res = await client.post(
        "/chat/reports",
        json={
            "message_id": msg_id,
            "category": "threats_violence",
            "reason_text": "Direct threat made in the project group channel.",
        },
        headers=h_student,
    )
    assert report_res.status_code == 201
    report_data = report_res.json()
    assert report_data["snapshot_plaintext"] == "Threatening message in group chat"
    assert report_data["reporter_name"] == "Student Reporter"
    assert report_data["reported_user_name"] == "Staff Member"
    report_id = report_data["id"]

    # Stored DB snapshot is encrypted ciphertext (no plaintext stored)
    db_report = (
        await test_db.execute(
            select(MessageReport).where(MessageReport.id == UUID(report_id))
        )
    ).scalar_one()
    assert "Threatening message" not in db_report.snapshot_ciphertext

    for headers in (h_student, h_staff, h_head):
        forbidden_list = await client.get(
            "/chat/admin/reports", headers=headers
        )
        assert forbidden_list.status_code == 403
        forbidden_patch = await client.patch(
            f"/chat/admin/reports/{report_id}",
            json={"status": "action_taken"},
            headers=headers,
        )
        assert forbidden_patch.status_code == 403

    # Super Admin lists reports -> decrypts snapshot & logs view_report_queue
    ok_list = await client.get("/chat/admin/reports?status=pending", headers=h_super)
    assert ok_list.status_code == 200
    items = ok_list.json()["reports"]
    assert len(items) == 1
    assert items[0]["snapshot_plaintext"] == "Threatening message in group chat"
    assert items[0]["reporter_email"] == "2024050@despu.edu.in"
    assert items[0]["reported_user_email"] == "staff50@despu.edu.in"

    # Super Admin resolves report -> sets reviewed_by/reviewed_at & logs resolve_report
    ok_patch = await client.patch(
        f"/chat/admin/reports/{report_id}",
        json={"status": "action_taken"},
        headers=h_super,
    )
    assert ok_patch.status_code == 200
    patched = ok_patch.json()
    assert patched["status"] == "action_taken"
    assert patched["reviewed_by"] == str(super_admin.id)
    assert patched["reviewed_at"] is not None

    audit_rows = list(
        (
            await test_db.execute(
                select(AdminAuditLog)
                .where(AdminAuditLog.admin_id == super_admin.id)
                .order_by(AdminAuditLog.created_at.asc())
            )
        )
        .scalars()
        .all()
    )
    assert [a.action for a in audit_rows] == ["view_report_queue", "resolve_report"]
    assert audit_rows[1].target_id == report_id
    assert "Threatening message" not in (audit_rows[0].details or "")


@pytest.mark.asyncio
async def test_safety_report_validation_duplicate_self_and_rate_limit(
    client, test_db
):
    """Safety report rejects invalid category, <30 chars, self-report, non-member, duplicate, and >2/7d."""
    alice, h_alice = await _create_user(
        test_db, email="prof.safety@despu.edu.in", full_name="Alice Safety", role="staff"
    )
    bob, h_bob = await _create_user(
        test_db, email="2024056@despu.edu.in", full_name="Bob Safety"
    )
    _, h_outsider = await _create_user(
        test_db, email="2024057@despu.edu.in", full_name="Outsider Safety"
    )

    grp = (
        await client.post(
            "/chat/conversations/group",
            json={"type": "group", "title": "Safety Group", "member_ids": [str(bob.id)]},
            headers=h_alice,
        )
    ).json()
    conv_id = grp["id"]

    msg_ids: list[str] = []
    for idx in range(3):
        m = (
            await client.post(
                f"/chat/conversations/{conv_id}/messages",
                json={"plaintext": f"Offensive msg #{idx}"},
                headers=h_alice,
            )
        ).json()["id"]
        msg_ids.append(m)

    valid_reason = "Persistent harassing messages directed at me in class group."

    # 1. Invalid category -> 422
    bad_cat = await client.post(
        "/chat/reports",
        json={"message_id": msg_ids[0], "category": "spam", "reason_text": valid_reason},
        headers=h_bob,
    )
    assert bad_cat.status_code == 422

    # 2. Reason under 30 chars -> 422
    short_reason = await client.post(
        "/chat/reports",
        json={
            "message_id": msg_ids[0],
            "category": "harassment_bullying",
            "reason_text": "Too short",
        },
        headers=h_bob,
    )
    assert short_reason.status_code == 422

    # 3. Non-member -> 403
    non_member = await client.post(
        "/chat/reports",
        json={
            "message_id": msg_ids[0],
            "category": "harassment_bullying",
            "reason_text": valid_reason,
        },
        headers=h_outsider,
    )
    assert non_member.status_code == 403

    # 4. Self-report -> 400
    self_rep = await client.post(
        "/chat/reports",
        json={
            "message_id": msg_ids[0],
            "category": "harassment_bullying",
            "reason_text": valid_reason,
        },
        headers=h_alice,
    )
    assert self_rep.status_code == 400

    # 5. Report #1 succeeds -> duplicate of msg_ids[0] rejected with 409
    r1 = await client.post(
        "/chat/reports",
        json={
            "message_id": msg_ids[0],
            "category": "harassment_bullying",
            "reason_text": valid_reason,
        },
        headers=h_bob,
    )
    assert r1.status_code == 201

    dup = await client.post(
        "/chat/reports",
        json={
            "message_id": msg_ids[0],
            "category": "abusive_explicit",
            "reason_text": valid_reason,
        },
        headers=h_bob,
    )
    assert dup.status_code == 409

    # 6. Report #2 succeeds; Report #3 within 7 days rejected with 429
    r2 = await client.post(
        "/chat/reports",
        json={
            "message_id": msg_ids[1],
            "category": "abusive_explicit",
            "reason_text": valid_reason,
        },
        headers=h_bob,
    )
    assert r2.status_code == 201

    r3 = await client.post(
        "/chat/reports",
        json={
            "message_id": msg_ids[2],
            "category": "threats_violence",
            "reason_text": valid_reason,
        },
        headers=h_bob,
    )
    assert r3.status_code == 429
    assert "maximum 2 reports per 7 days" in r3.json()["detail"].lower()


def test_websocket_auth_rejection_and_live_fanout(tmp_path):
    """7. WebSocket rejects invalid JWT (4001) and fans out live messages."""
    db_file = tmp_path / "ws_chat.db"
    ws_engine = create_async_engine(
        f"sqlite+aiosqlite:///{db_file}",
        connect_args={"check_same_thread": False},
        echo=False,
    )
    ws_session_factory = async_sessionmaker(
        bind=ws_engine,
        class_=AsyncSession,
        expire_on_commit=False,
    )
    schema_ready = False

    async def override_get_db():
        nonlocal schema_ready
        if not schema_ready:
            async with ws_engine.begin() as conn:
                await conn.run_sync(Base.metadata.create_all)
            schema_ready = True
        async with ws_session_factory() as session:
            yield session

    app.dependency_overrides[get_db] = override_get_db
    try:
        with TestClient(app) as tc:
            # Invalid JWT rejected with 4001
            with pytest.raises(WebSocketDisconnect) as exc_info:
                with tc.websocket_connect("/ws/chat?token=invalid.jwt.token"):
                    pass
            assert exc_info.value.code == 4001

            # Create two users via /auth/google mock
            with pytest.MonkeyPatch.context() as mp:
                mp.setattr(
                    "app.routers.auth.verify_google_id_token",
                    lambda token: {
                        "sub": f"sub-{token}",
                        "email": f"{token}@despu.edu.in",
                        "email_verified": True,
                        "hd": "despu.edu.in",
                        "name": f"User {token}",
                    },
                )
                r1 = tc.post(
                    "/auth/google", json={"id_token": "prof.ws", "portal": "faculty"}
                )
                r2 = tc.post("/auth/google", json={"id_token": "2024502"})
                assert r1.status_code == 200 and r2.status_code == 200
                t1 = r1.json()["access_token"]
                t2 = r2.json()["access_token"]
                u2_id = r2.json()["user"]["id"]

            # User 1 creates a group with User 2 BEFORE connecting WS
            grp = tc.post(
                "/chat/conversations/group",
                json={
                    "type": "group",
                    "title": "Live Fanout Room",
                    "member_ids": [u2_id],
                },
                headers={"Authorization": f"Bearer {t1}"},
            )
            assert grp.status_code == 201
            conv_id = grp.json()["id"]

            with (
                tc.websocket_connect(f"/ws/chat?token={t1}") as ws1,
                tc.websocket_connect(f"/ws/chat?token={t2}") as ws2,
            ):
                # Heartbeat + typing check
                ws1.send_json({"type": "heartbeat"})
                ws1.send_json({"type": "typing", "conversation_id": conv_id})
                typing_evt = ws2.receive_json()
                assert typing_evt["type"] == "typing"
                assert typing_evt["conversation_id"] == conv_id

                # User 1 sends message via REST -> both sockets receive live fan-out
                post_res = tc.post(
                    f"/chat/conversations/{conv_id}/messages",
                    json={"plaintext": "Hello over WebSocket!"},
                    headers={"Authorization": f"Bearer {t1}"},
                )
                assert post_res.status_code == 201

                evt1 = ws1.receive_json()
                evt2 = ws2.receive_json()
                for evt in (evt1, evt2):
                    assert evt["type"] == "new_message"
                    assert evt["conversation_id"] == conv_id
                    assert evt["message"]["plaintext"] == "Hello over WebSocket!"

                # DM presence check: User 2 sends away -> User 1 receives offline presence_update
                dm = tc.post(
                    "/chat/conversations/dm",
                    json={"recipient_id": u2_id},
                    headers={"Authorization": f"Bearer {t1}"},
                )
                assert dm.status_code == 200
                ws2.send_json({"type": "away"})
                presence_evt = ws1.receive_json()
                assert presence_evt["type"] == "presence_update"
                assert presence_evt["user_id"] == u2_id
                assert presence_evt["is_online"] is False
    finally:
        app.dependency_overrides.clear()
        ws_engine.sync_engine.dispose()


@pytest.mark.asyncio
async def test_presence_and_typing_throttling():
    """Presence refreshes at most once per 60s and typing publishes at most once per 3s."""
    class FakeRedis:
        def __init__(self):
            self.setex_calls = []
            self.publish_calls = []

        async def setex(self, key, ttl, value):
            self.setex_calls.append((key, ttl, value))

        async def publish(self, channel, payload):
            self.publish_calls.append((channel, payload))

    fake_redis = FakeRedis()
    chat_realtime_manager._redis = fake_redis
    uid = UUID("11111111-1111-1111-1111-111111111111")
    cid = UUID("22222222-2222-2222-2222-222222222222")

    assert await chat_realtime_manager.refresh_presence(uid) is True
    assert await chat_realtime_manager.refresh_presence(uid) is False
    assert len(fake_redis.setex_calls) == 1
    assert fake_redis.setex_calls[0] == (f"online:{uid}", 90, "1")

    assert await chat_realtime_manager.publish_typing(uid, "Test User", cid) is True
    assert await chat_realtime_manager.publish_typing(uid, "Test User", cid) is False
    assert len(fake_redis.publish_calls) == 1


@pytest.mark.asyncio
async def test_root_and_health_realtime_mode(client):
    """GET/HEAD / returns 200 OK and GET /health reports realtime_mode."""
    root_get = await client.get("/")
    assert root_get.status_code == 200
    assert root_get.json() == {"service": "despu-connect", "status": "ok"}

    root_head = await client.head("/")
    assert root_head.status_code == 200

    health_mem = await client.get("/health")
    assert health_mem.status_code == 200
    assert health_mem.json() == {"status": "ok", "realtime_mode": "memory"}

    chat_realtime_manager._redis = object()
    try:
        health_redis = await client.get("/health")
        assert health_redis.status_code == 200
        assert health_redis.json() == {"status": "ok", "realtime_mode": "redis"}
    finally:
        chat_realtime_manager._redis = None


@pytest.mark.asyncio
async def test_user_search_endpoint(client, test_db):
    """GET /chat/users/search searches name/email/PRN, excludes caller, and reports account_type/dm_enabled."""
    _, h_caller = await _create_user(
        test_db, email="2024100@despu.edu.in", full_name="Caller Student"
    )
    peer_student, _ = await _create_user(
        test_db,
        email="2024101@despu.edu.in",
        full_name="Aanya Kulkarni",
        role="student",
        dm_enabled=True,
    )
    faculty_user, _ = await _create_user(
        test_db,
        email="dr.kulkarni@despu.edu.in",
        full_name="Dr. Kulkarni",
        role="staff",
        dm_enabled=False,
    )

    # Search by surname matches both Aanya and Dr. Kulkarni, excludes caller
    res_name = await client.get(
        "/chat/users/search", params={"q": "kulkarni"}, headers=h_caller
    )
    assert res_name.status_code == 200
    users = res_name.json()["users"]
    assert len(users) == 2
    by_id = {u["id"]: u for u in users}
    assert by_id[str(peer_student.id)]["account_type"] == "student"
    assert by_id[str(peer_student.id)]["dm_enabled"] is True
    assert by_id[str(faculty_user.id)]["account_type"] == "faculty"
    assert by_id[str(faculty_user.id)]["dm_enabled"] is False
    assert by_id[str(faculty_user.id)]["role"] == "staff"

    # Search by PRN matches exact student
    res_prn = await client.get(
        "/chat/users/search", params={"q": "2024101"}, headers=h_caller
    )
    assert res_prn.status_code == 200
    assert [u["id"] for u in res_prn.json()["users"]] == [str(peer_student.id)]


@pytest.mark.asyncio
async def test_delete_message_scope_me_hides_only_for_caller(client, test_db):
    """DELETE /chat/messages/{id}?scope=me hides message only for the caller."""
    alice, h_alice = await _create_user(
        test_db, email="prof.del@despu.edu.in", full_name="Alice Del", role="staff"
    )
    bob, h_bob = await _create_user(
        test_db, email="2024301@despu.edu.in", full_name="Bob Del"
    )

    grp = await client.post(
        "/chat/conversations/group",
        json={"type": "group", "title": "Delete Me Room", "member_ids": [str(bob.id)]},
        headers=h_alice,
    )
    conv_id = grp.json()["id"]

    msg_res = await client.post(
        f"/chat/conversations/{conv_id}/messages",
        json={"plaintext": "Hide this for Bob only"},
        headers=h_alice,
    )
    msg_id = msg_res.json()["id"]

    del_res = await client.delete(
        f"/chat/messages/{msg_id}", params={"scope": "me"}, headers=h_bob
    )
    assert del_res.status_code == 200
    assert del_res.json()["scope"] == "me"

    bob_msgs = await client.get(
        f"/chat/conversations/{conv_id}/messages", headers=h_bob
    )
    assert bob_msgs.json()["messages"] == []

    alice_msgs = await client.get(
        f"/chat/conversations/{conv_id}/messages", headers=h_alice
    )
    assert len(alice_msgs.json()["messages"]) == 1


@pytest.mark.asyncio
async def test_delete_message_scope_everyone_rbac_and_preserves_reports(
    client, test_db
):
    """DELETE ?scope=everyone enforces sender<=24h or admin, clears ciphertext, and preserves reports."""
    admin_user, h_admin = await _create_user(
        test_db, email="admin.del@despu.edu.in", full_name="Group Admin", role="staff"
    )
    s1, h1 = await _create_user(
        test_db, email="2024310@despu.edu.in", full_name="Sender Student"
    )
    s2, h2 = await _create_user(
        test_db, email="2024311@despu.edu.in", full_name="Peer Student"
    )

    grp = await client.post(
        "/chat/conversations/group",
        json={
            "type": "group",
            "title": "Tombstone Room",
            "member_ids": [str(s1.id), str(s2.id)],
        },
        headers=h_admin,
    )
    conv_id = grp.json()["id"]

    m1 = (
        await client.post(
            f"/chat/conversations/{conv_id}/messages",
            json={"plaintext": "Message to report then delete"},
            headers=h1,
        )
    ).json()["id"]
    m2 = (
        await client.post(
            f"/chat/conversations/{conv_id}/messages",
            json={"plaintext": "Old message > 24h"},
            headers=h1,
        )
    ).json()["id"]

    # Peer reports m1 before deletion
    rep = await client.post(
        "/chat/reports",
        json={
            "message_id": m1,
            "category": "abusive_explicit",
            "reason_text": "Abusive explicit message sent in the room prior to delete.",
        },
        headers=h2,
    )
    assert rep.status_code == 201
    report_id = UUID(rep.json()["id"])

    # Peer (non-sender, non-admin) cannot delete m1 for everyone
    peer_del = await client.delete(
        f"/chat/messages/{m1}", params={"scope": "everyone"}, headers=h2
    )
    assert peer_del.status_code == 403

    # Age m2 > 24h -> sender can no longer delete m2 for everyone, but group admin can
    db_m2 = (
        await test_db.execute(select(Message).where(Message.id == UUID(m2)))
    ).scalar_one()
    db_m2.created_at = datetime.now(timezone.utc) - timedelta(hours=25)
    await test_db.commit()

    old_sender_del = await client.delete(
        f"/chat/messages/{m2}", params={"scope": "everyone"}, headers=h1
    )
    assert old_sender_del.status_code == 403

    admin_del = await client.delete(
        f"/chat/messages/{m2}", params={"scope": "everyone"}, headers=h_admin
    )
    assert admin_del.status_code == 200

    # Sender deletes m1 within 24h -> tombstone stored, ciphertext cleared, report intact
    sender_del = await client.delete(
        f"/chat/messages/{m1}", params={"scope": "everyone"}, headers=h1
    )
    assert sender_del.status_code == 200
    assert sender_del.json()["deleted_at"] is not None

    msgs_after = (
        await client.get(f"/chat/conversations/{conv_id}/messages", headers=h2)
    ).json()["messages"]
    by_id = {m["id"]: m for m in msgs_after}
    assert by_id[m1]["is_deleted"] is True
    assert by_id[m1]["plaintext"] is None
    assert by_id[m1]["deleted_for_everyone_at"] is not None

    db_m1 = (
        await test_db.execute(select(Message).where(Message.id == UUID(m1)))
    ).scalar_one()
    assert db_m1.body_ciphertext == ""
    assert db_m1.deleted_for_everyone_at is not None

    preserved_report = (
        await test_db.execute(
            select(MessageReport).where(MessageReport.id == report_id)
        )
    ).scalar_one_or_none()
    assert preserved_report is not None
    assert (
        decrypt_report_snapshot(
            str(preserved_report.id),
            preserved_report.snapshot_ciphertext,
            preserved_report.snapshot_nonce,
        )
        == "Message to report then delete"
    )


def test_websocket_receives_message_deleted_event(tmp_path):
    """WebSocket connected clients receive message_deleted events on scope=everyone."""
    db_file = tmp_path / "ws_del.db"
    ws_engine = create_async_engine(
        f"sqlite+aiosqlite:///{db_file}",
        connect_args={"check_same_thread": False},
        echo=False,
    )
    ws_session_factory = async_sessionmaker(
        bind=ws_engine,
        class_=AsyncSession,
        expire_on_commit=False,
    )
    schema_ready = False

    async def override_get_db():
        nonlocal schema_ready
        if not schema_ready:
            async with ws_engine.begin() as conn:
                await conn.run_sync(Base.metadata.create_all)
            schema_ready = True
        async with ws_session_factory() as session:
            yield session

    app.dependency_overrides[get_db] = override_get_db
    try:
        with TestClient(app) as tc:
            with pytest.MonkeyPatch.context() as mp:
                mp.setattr(
                    "app.routers.auth.verify_google_id_token",
                    lambda token: {
                        "sub": f"sub-{token}",
                        "email": f"{token}@despu.edu.in",
                        "email_verified": True,
                        "hd": "despu.edu.in",
                        "name": f"User {token}",
                    },
                )
                r1 = tc.post(
                    "/auth/google", json={"id_token": "prof.delws", "portal": "faculty"}
                )
                r2 = tc.post("/auth/google", json={"id_token": "2024602"})
                t1 = r1.json()["access_token"]
                t2 = r2.json()["access_token"]
                u2_id = r2.json()["user"]["id"]

            conv_id = tc.post(
                "/chat/conversations/group",
                json={"type": "group", "title": "WS Delete", "member_ids": [u2_id]},
                headers={"Authorization": f"Bearer {t1}"},
            ).json()["id"]

            with (
                tc.websocket_connect(f"/ws/chat?token={t1}") as ws1,
                tc.websocket_connect(f"/ws/chat?token={t2}") as ws2,
            ):
                msg_id = tc.post(
                    f"/chat/conversations/{conv_id}/messages",
                    json={"plaintext": "Delete live"},
                    headers={"Authorization": f"Bearer {t1}"},
                ).json()["id"]
                assert ws1.receive_json()["type"] == "new_message"
                assert ws2.receive_json()["type"] == "new_message"

                del_res = tc.delete(
                    f"/chat/messages/{msg_id}",
                    params={"scope": "everyone"},
                    headers={"Authorization": f"Bearer {t1}"},
                )
                assert del_res.status_code == 200

                del_evt = ws2.receive_json()
                assert del_evt["type"] == "message_deleted"
                assert del_evt["conversation_id"] == conv_id
                assert del_evt["message_id"] == msg_id
    finally:
        app.dependency_overrides.clear()
        ws_engine.sync_engine.dispose()


@pytest.mark.asyncio
async def test_push_tokens_and_privacy_preserving_dispatch(
    client, test_db, monkeypatch
):
    """Push notifications show previews by default for DMs/Groups and mask when hide_notification_previews=True."""
    alice, h_alice = await _create_user(
        test_db, email="prof.push@despu.edu.in", full_name="Alice Push", role="staff"
    )
    bob, h_bob = await _create_user(
        test_db, email="2024401@despu.edu.in", full_name="Bob Push"
    )

    me_default = await client.get("/users/me", headers=h_bob)
    assert me_default.status_code == 200
    assert me_default.json()["hide_notification_previews"] is False

    dispatched: list[list[dict]] = []

    async def fake_send_push(messages: list[dict]) -> None:
        dispatched.append(messages)

    monkeypatch.setattr(
        chat_routes, "send_expo_push_notifications", fake_send_push
    )

    # Register Bob's push token
    reg = await client.put(
        "/chat/push-token",
        json={"expo_push_token": "ExponentPushToken[bob-token-123]", "platform": "android"},
        headers=h_bob,
    )
    assert reg.status_code == 200

    # 1. DM with hide_notification_previews=False -> push shows sender + preview
    dm = (
        await client.post(
            "/chat/conversations/dm",
            json={"recipient_id": str(bob.id)},
            headers=h_alice,
        )
    ).json()
    dm_send = await client.post(
        f"/chat/conversations/{dm['id']}/messages",
        json={"plaintext": "Meet at 4pm near library!"},
        headers=h_alice,
    )
    assert dm_send.status_code == 201
    assert len(dispatched) == 1
    dm_push = dispatched[0][0]
    assert dm_push["to"] == "ExponentPushToken[bob-token-123]"
    assert dm_push["title"] == "Alice Push"
    assert dm_push["body"] == "Alice Push: Meet at 4pm near library!"

    # 2. Group message with hide_notification_previews=False -> push shows title + sender: preview
    grp = (
        await client.post(
            "/chat/conversations/group",
            json={"type": "group", "title": "SOET Group", "member_ids": [str(bob.id)]},
            headers=h_alice,
        )
    ).json()
    grp_send = await client.post(
        f"/chat/conversations/{grp['id']}/messages",
        json={"plaintext": "Lab moved to 305"},
        headers=h_alice,
    )
    assert grp_send.status_code == 201
    assert len(dispatched) == 2
    grp_push = dispatched[1][0]
    assert grp_push["title"] == "SOET Group"
    assert grp_push["body"] == "Alice Push: Lab moved to 305"

    # 3. Enable hide_notification_previews -> DM and Group mask body with zero message text
    priv_res = await client.patch(
        "/chat/settings/privacy",
        json={"hide_notification_previews": True},
        headers=h_bob,
    )
    assert priv_res.status_code == 200
    assert priv_res.json()["hide_notification_previews"] is True

    me_updated = await client.get("/users/me", headers=h_bob)
    assert me_updated.json()["hide_notification_previews"] is True

    secret_dm = "Confidential exam paper note"
    await client.post(
        f"/chat/conversations/{dm['id']}/messages",
        json={"plaintext": secret_dm},
        headers=h_alice,
    )
    assert len(dispatched) == 3
    masked_dm_push = dispatched[2][0]
    assert masked_dm_push["body"] == "New message from Alice Push"
    assert secret_dm not in str(masked_dm_push)

    secret_grp = "Confidential group alert"
    await client.post(
        f"/chat/conversations/{grp['id']}/messages",
        json={"plaintext": secret_grp},
        headers=h_alice,
    )
    assert len(dispatched) == 4
    masked_grp_push = dispatched[3][0]
    assert masked_grp_push["body"] == "New message from Alice Push"
    assert secret_grp not in str(masked_grp_push)

    # 4. Unregister Bob's token -> no push sent on next message
    unreg = await client.delete(
        "/chat/push-token",
        params={"expo_push_token": "ExponentPushToken[bob-token-123]"},
        headers=h_bob,
    )
    assert unreg.status_code == 204

    await client.post(
        f"/chat/conversations/{grp['id']}/messages",
        json={"plaintext": "After logout"},
        headers=h_alice,
    )
    assert len(dispatched) == 4
    assert alice.id != bob.id


@pytest.mark.asyncio
async def test_push_test_endpoint_400_and_200(client, test_db, monkeypatch):
    """POST /chat/push-token/test returns 400 without token and 200 with mocked Expo dispatch."""
    _, h_user = await _create_user(
        test_db, email="2024410@despu.edu.in", full_name="Test Push User"
    )

    res_empty = await client.post("/chat/push-token/test", headers=h_user)
    assert res_empty.status_code == 400
    assert "no push token" in res_empty.json()["detail"].lower()

    reg = await client.put(
        "/chat/push-token",
        json={"expo_push_token": "ExponentPushToken[test-token-1]", "platform": "android"},
        headers=h_user,
    )
    assert reg.status_code == 200

    captured: list[list[dict]] = []

    async def fake_send(messages: list[dict], *, db=None) -> list[dict]:
        captured.append(messages)
        return [{"status": "ok", "id": "ticket-123"}]

    monkeypatch.setattr(chat_routes, "send_expo_push_notifications", fake_send)

    res_ok = await client.post("/chat/push-token/test", headers=h_user)
    assert res_ok.status_code == 200
    body = res_ok.json()
    assert body["tokens_targeted"] == 1
    assert body["expo_response"] == [{"status": "ok", "id": "ticket-123"}]
    assert len(captured) == 1
    assert captured[0][0]["channelId"] == "despu-messages"
    assert captured[0][0]["priority"] == "high"
    assert captured[0][0]["sound"] == "default"


@pytest.mark.asyncio
async def test_device_not_registered_prunes_stale_token(client, test_db, monkeypatch):
    """DeviceNotRegistered ticket from Expo deletes the stale token from user_push_tokens."""
    import chat_push
    from app.models import UserPushToken
    from sqlalchemy import select

    user, h_user = await _create_user(
        test_db, email="2024411@despu.edu.in", full_name="Prune User"
    )
    await client.put(
        "/chat/push-token",
        json={"expo_push_token": "ExponentPushToken[valid-tok]", "platform": "android"},
        headers=h_user,
    )
    await client.put(
        "/chat/push-token",
        json={"expo_push_token": "ExponentPushToken[stale-tok]", "platform": "android"},
        headers=h_user,
    )

    class FakeResponse:
        status_code = 200
        text = ""

        def json(self):
            return {
                "data": [
                    {"status": "ok", "id": "ok-1"},
                    {
                        "status": "error",
                        "message": "Not registered",
                        "details": {"error": "DeviceNotRegistered"},
                    },
                ]
            }

    async def fake_post(self, url, json=None, headers=None):
        return FakeResponse()

    monkeypatch.setattr(chat_push.httpx.AsyncClient, "post", fake_post)

    tickets = await chat_push.send_expo_push_notifications(
        [
            {"to": "ExponentPushToken[valid-tok]", "title": "Hi", "body": "1"},
            {"to": "ExponentPushToken[stale-tok]", "title": "Hi", "body": "2"},
        ],
        db=test_db,
    )
    assert len(tickets) == 2

    remaining = list(
        (
            await test_db.execute(
                select(UserPushToken.expo_push_token).where(
                    UserPushToken.user_id == user.id
                )
            )
        )
        .scalars()
        .all()
    )
    assert remaining == ["ExponentPushToken[valid-tok]"]


@pytest.mark.asyncio
async def test_ws_disconnect_clears_presence_immediately(test_db):
    """Disconnecting the last WebSocket clears Redis presence and marks user offline immediately."""
    from types import SimpleNamespace
    from chat_realtime import ChatRealtimeManager

    user, _ = await _create_user(
        test_db, email="2024412@despu.edu.in", full_name="Presence User"
    )

    deleted_keys: list[str] = []

    class FakeRedis:
        async def delete(self, key: str):
            deleted_keys.append(key)

    manager = ChatRealtimeManager()
    manager._redis = FakeRedis()  # type: ignore[assignment]
    fake_ws = object()

    manager.connect(fake_ws, user.id, [])  # type: ignore[arg-type]
    assert manager.is_user_connected(user.id) is True

    is_offline = manager.disconnect(fake_ws, user.id)  # type: ignore[arg-type]
    assert is_offline is True
    assert manager.is_user_connected(user.id) is False

    await manager.clear_presence(user.id)
    assert deleted_keys == [f"online:{user.id}"]


@pytest.mark.asyncio
async def test_legacy_dm_enabled_false_allows_sending_in_existing_dm(
    client, test_db
):
    """Student can send messages in an existing DM even if faculty has legacy dm_enabled=False."""
    student, h_student = await _create_user(
        test_db, email="2024420@despu.edu.in", full_name="Student DM"
    )
    faculty, _ = await _create_user(
        test_db,
        email="dr.sharma@despu.edu.in",
        full_name="Dr Sharma",
        role="staff",
        dm_enabled=False,
    )

    dm_res = await client.post(
        "/chat/conversations/dm",
        json={"recipient_id": str(faculty.id)},
        headers=h_student,
    )
    assert dm_res.status_code == 200
    dm_data = dm_res.json()
    conv_id = dm_data["id"]
    assert dm_data["peer_user_id"] == str(faculty.id)
    assert dm_data["peer_account_type"] == "faculty"
    assert dm_data["peer_dm_enabled"] is False

    msg_res = await client.post(
        f"/chat/conversations/{conv_id}/messages",
        json={"plaintext": "Hello professor"},
        headers=h_student,
    )
    assert msg_res.status_code == 201


@pytest.mark.asyncio
async def test_presence_delivered_at_and_read_receipt_broadcasts(
    client, test_db, monkeypatch
):
    """Verify delivered_at, peer_is_online, peer_last_read_at, and conversation_read broadcast."""
    async def noop_push(*args, **kwargs):
        return None

    monkeypatch.setattr(chat_routes, "send_expo_push_notifications", noop_push)

    alice, h_alice = await _create_user(
        test_db, email="2024430@despu.edu.in", full_name="Alice Receipt"
    )
    bob, h_bob = await _create_user(
        test_db, email="2024431@despu.edu.in", full_name="Bob Receipt"
    )

    dm_res = await client.post(
        "/chat/conversations/dm",
        json={"recipient_id": str(bob.id)},
        headers=h_alice,
    )
    assert dm_res.status_code == 200
    dm_data = dm_res.json()
    conv_id = dm_data["id"]
    assert dm_data["peer_is_online"] is False
    assert dm_data["peer_last_read_at"] is not None

    msg_payload = {"plaintext": "Hi Bob"}

    # 1. Offline & no push token -> delivered_at is None
    m1 = (
        await client.post(
            f"/chat/conversations/{conv_id}/messages",
            json=msg_payload,
            headers=h_alice,
        )
    ).json()
    assert m1["delivered_at"] is None

    # 2. Bob registers push token -> delivered_at is populated immediately
    await client.put(
        "/chat/push-token",
        json={"expo_push_token": "ExponentPushToken[bob-receipt-1]", "platform": "android"},
        headers=h_bob,
    )
    m2 = (
        await client.post(
            f"/chat/conversations/{conv_id}/messages",
            json=msg_payload,
            headers=h_alice,
        )
    ).json()
    assert m2["delivered_at"] is not None

    # 3. Bob connects online -> peer_is_online=True in Alice's DM list & delivered_at set even without push token
    await client.delete("/chat/push-token", headers=h_bob)
    bob_ws = object()
    chat_realtime_manager.connect(bob_ws, bob.id, [UUID(conv_id)])  # type: ignore[arg-type]

    alice_inbox = (
        await client.get("/chat/conversations?tab=dms", headers=h_alice)
    ).json()
    assert alice_inbox["conversations"][0]["peer_is_online"] is True

    m3 = (
        await client.post(
            f"/chat/conversations/{conv_id}/messages",
            json=msg_payload,
            headers=h_alice,
        )
    ).json()
    assert m3["delivered_at"] is not None

    chat_realtime_manager.disconnect(bob_ws, bob.id)  # type: ignore[arg-type]
    alice_inbox_after = (
        await client.get("/chat/conversations?tab=dms", headers=h_alice)
    ).json()
    assert alice_inbox_after["conversations"][0]["peer_is_online"] is False

    # 4. Bob marks conversation read -> broadcasts conversation_read & updates Alice's peer_last_read_at
    published: list[dict] = []

    async def capture_publish(event: dict) -> None:
        published.append(event)

    monkeypatch.setattr(chat_realtime_manager, "publish_event", capture_publish)

    read_res = await client.post(
        f"/chat/conversations/{conv_id}/read", headers=h_bob
    )
    assert read_res.status_code == 200
    read_at = read_res.json()["last_read_at"]
    assert any(
        ev.get("type") == "conversation_read"
        and ev.get("conversation_id") == conv_id
        and ev.get("user_id") == str(bob.id)
        and ev.get("last_read_at") is not None
        and datetime.fromisoformat(ev["last_read_at"]) == datetime.fromisoformat(read_at)
        for ev in published
    )

    alice_inbox_read = (
        await client.get("/chat/conversations?tab=dms", headers=h_alice)
    ).json()
    assert alice_inbox_read["conversations"][0]["peer_last_read_at"] is not None


@pytest.mark.asyncio
async def test_reactions_everywhere_and_deleted_guard(client, test_db, monkeypatch):
    """Verify 1-per-user emoji reactions work in broadcasts (for read-only students), groups, and DMs."""
    published: list[dict] = []

    async def capture_publish(event: dict) -> None:
        published.append(event)

    monkeypatch.setattr(chat_realtime_manager, "publish_event", capture_publish)

    async def noop_push(*args, **kwargs):
        return []

    monkeypatch.setattr(chat_routes, "send_expo_push_notifications", noop_push)

    hod, h_hod = await _create_user(
        test_db, email="hod.cse@despu.edu.in", full_name="HOD CSE", role="head"
    )
    stu1, h_stu1 = await _create_user(
        test_db, email="2024601@despu.edu.in", full_name="Stu One"
    )
    stu2, h_stu2 = await _create_user(
        test_db, email="2024602@despu.edu.in", full_name="Stu Two"
    )
    outsider, h_outsider = await _create_user(
        test_db, email="2024603@despu.edu.in", full_name="Outsider"
    )

    # 1. Broadcast: read-only student can react 👍, switch to ❤️, and untoggle
    bcast = (
        await client.post(
            "/chat/conversations/group",
            json={
                "type": "broadcast",
                "title": "Exam Circulars",
                "member_ids": [str(stu1.id), str(stu2.id)],
            },
            headers=h_hod,
        )
    ).json()
    bmsg = (
        await client.post(
            f"/chat/conversations/{bcast['id']}/messages",
            json={"plaintext": "Finals start Monday"},
            headers=h_hod,
        )
    ).json()

    r1 = await client.put(
        f"/chat/messages/{bmsg['id']}/reaction",
        json={"emoji": "👍"},
        headers=h_stu1,
    )
    assert r1.status_code == 200
    assert r1.json()["reactions"] == [{"emoji": "👍", "count": 1, "reacted_by_me": True}]

    r2 = await client.put(
        f"/chat/messages/{bmsg['id']}/reaction",
        json={"emoji": "👍"},
        headers=h_stu2,
    )
    assert r2.status_code == 200
    assert r2.json()["reactions"] == [{"emoji": "👍", "count": 2, "reacted_by_me": True}]

    # Stu1 switches 👍 -> ❤️ (1 reaction per user)
    r3 = await client.put(
        f"/chat/messages/{bmsg['id']}/reaction",
        json={"emoji": "❤️"},
        headers=h_stu1,
    )
    assert r3.status_code == 200
    assert r3.json()["reactions"] == [
        {"emoji": "👍", "count": 1, "reacted_by_me": False},
        {"emoji": "❤️", "count": 1, "reacted_by_me": True},
    ]

    # Unsupported emoji rejected with 422; outsider rejected with 403
    bad_emoji = await client.put(
        f"/chat/messages/{bmsg['id']}/reaction",
        json={"emoji": "💩"},
        headers=h_stu1,
    )
    assert bad_emoji.status_code == 422

    outsider_res = await client.put(
        f"/chat/messages/{bmsg['id']}/reaction",
        json={"emoji": "🙏"},
        headers=h_outsider,
    )
    assert outsider_res.status_code == 403

    # Untoggle stu1's ❤️
    r4 = await client.put(
        f"/chat/messages/{bmsg['id']}/reaction",
        json={"emoji": "❤️"},
        headers=h_stu1,
    )
    assert r4.status_code == 200
    assert r4.json()["reactions"] == [{"emoji": "👍", "count": 1, "reacted_by_me": False}]

    # Verify broadcast event & list_messages hydration
    assert any(ev.get("type") == "message_reaction" for ev in published)
    msgs_res = (
        await client.get(
            f"/chat/conversations/{bcast['id']}/messages", headers=h_stu2
        )
    ).json()
    assert msgs_res["messages"][0]["reactions"] == [
        {"emoji": "👍", "count": 1, "reacted_by_me": True}
    ]

    # 2. Group & DM support reactions too
    grp = (
        await client.post(
            "/chat/conversations/group",
            json={
                "type": "group",
                "title": "Project",
                "member_ids": [str(stu1.id), str(stu2.id)],
            },
            headers=h_hod,
        )
    ).json()
    gmsg = (
        await client.post(
            f"/chat/conversations/{grp['id']}/messages",
            json={"plaintext": "Draft uploaded"},
            headers=h_stu2,
        )
    ).json()
    rg = await client.put(
        f"/chat/messages/{gmsg['id']}/reaction", json={"emoji": "🙏"}, headers=h_stu1
    )
    assert rg.status_code == 200
    assert rg.json()["reactions"][0]["emoji"] == "🙏"

    dm = (
        await client.post(
            "/chat/conversations/dm",
            json={"recipient_id": str(stu2.id)},
            headers=h_stu1,
        )
    ).json()
    dmsg = (
        await client.post(
            f"/chat/conversations/{dm['id']}/messages",
            json={"plaintext": "React test DM"},
            headers=h_stu1,
        )
    ).json()
    rd = await client.put(
        f"/chat/messages/{dmsg['id']}/reaction", json={"emoji": "😂"}, headers=h_stu2
    )
    assert rd.status_code == 200
    assert rd.json()["reactions"] == [{"emoji": "😂", "count": 1, "reacted_by_me": True}]

    # Deleted message rejects reactions with 400
    await client.delete(f"/chat/messages/{gmsg['id']}?scope=everyone", headers=h_stu2)
    deleted_react = await client.put(
        f"/chat/messages/{gmsg['id']}/reaction", json={"emoji": "😮"}, headers=h_stu1
    )
    assert deleted_react.status_code == 400


@pytest.mark.asyncio
async def test_group_whatsapp_admins_broadcast_members_and_mute(
    client, test_db, monkeypatch
):
    """Verify mute filtering, WhatsApp-style multiple group admins, and broadcast faculty/admin member RBAC."""
    captured_pushes: list[list[dict]] = []

    async def capture_push(messages: list[dict], **kwargs):
        captured_pushes.append(messages)
        return []

    monkeypatch.setattr(chat_routes, "send_expo_push_notifications", capture_push)

    hod, h_hod = await _create_user(
        test_db, email="hod.it@despu.edu.in", full_name="HOD IT", role="head"
    )
    prof, h_prof = await _create_user(
        test_db, email="prof.it@despu.edu.in", full_name="Prof IT", role="staff"
    )
    lead, h_lead = await _create_user(
        test_db, email="lead.it@despu.edu.in", full_name="Lead IT", role="staff"
    )
    s1, h_s1 = await _create_user(
        test_db, email="2024701@despu.edu.in", full_name="Alice Group"
    )
    s2, h_s2 = await _create_user(
        test_db, email="2024702@despu.edu.in", full_name="Bob Group"
    )
    s3, h_s3 = await _create_user(
        test_db, email="2024703@despu.edu.in", full_name="Charlie Group"
    )

    # 1. Group: lead (faculty) creates with s2. s2 (member) cannot add/remove; lead promotes s2 -> admin; s2 adds s3!
    grp = (
        await client.post(
            "/chat/conversations/group",
            json={"type": "group", "title": "Hackathon", "member_ids": [str(s2.id)]},
            headers=h_lead,
        )
    ).json()
    gid = grp["id"]

    denied_add = await client.post(
        f"/chat/conversations/{gid}/members",
        json={"user_ids": [str(s3.id)]},
        headers=h_s2,
    )
    assert denied_add.status_code == 403

    promo = await client.patch(
        f"/chat/conversations/{gid}/members/{s2.id}",
        json={"role": "admin"},
        headers=h_lead,
    )
    assert promo.status_code == 200
    assert {m["user_id"]: m["role"] for m in promo.json()["members"]} == {
        str(lead.id): "admin",
        str(s2.id): "admin",
    }

    # Now s2 (second admin) adds s3
    added = await client.post(
        f"/chat/conversations/{gid}/members",
        json={"user_ids": [str(s3.id)]},
        headers=h_s2,
    )
    assert added.status_code == 200
    assert added.json()["member_count"] == 3

    # Mute s3 and confirm s3 does not receive push notifications, while s2 does
    await client.put(
        "/chat/push-token",
        json={"expo_push_token": "ExponentPushToken[s2-token]", "platform": "android"},
        headers=h_s2,
    )
    await client.put(
        "/chat/push-token",
        json={"expo_push_token": "ExponentPushToken[s3-token]", "platform": "android"},
        headers=h_s3,
    )
    mute_res = await client.patch(
        f"/chat/conversations/{gid}/mute",
        json={"is_muted": True},
        headers=h_s3,
    )
    assert mute_res.status_code == 200
    assert mute_res.json()["is_muted"] is True

    await client.post(
        f"/chat/conversations/{gid}/messages",
        json={"plaintext": "Hello team"},
        headers=h_lead,
    )
    assert len(captured_pushes) == 1
    assert [p["to"] for p in captured_pushes[0]] == ["ExponentPushToken[s2-token]"]

    # lead demotes s2, then cannot demote self (last admin)
    demote_s2 = await client.patch(
        f"/chat/conversations/{gid}/members/{s2.id}",
        json={"role": "member"},
        headers=h_lead,
    )
    assert demote_s2.status_code == 200
    demote_last = await client.patch(
        f"/chat/conversations/{gid}/members/{lead.id}",
        json={"role": "member"},
        headers=h_lead,
    )
    assert demote_last.status_code == 400

    # lead (last admin) leaves -> oldest remaining member gets auto-promoted to admin
    leave_lead = await client.delete(
        f"/chat/conversations/{gid}/members/{lead.id}",
        headers=h_lead,
    )
    assert leave_lead.status_code == 200
    remaining_members = (
        await client.get(f"/chat/conversations/{gid}/members", headers=h_s2)
    ).json()["members"]
    assert any(m["role"] == "admin" for m in remaining_members)

    # 2. Broadcast: only faculty/admin & super_admin can add/remove; students get 403
    bcast = (
        await client.post(
            "/chat/conversations/group",
            json={
                "type": "broadcast",
                "title": "IT Dept Broadcast",
                "member_ids": [str(s1.id)],
                "poster_ids": [str(prof.id)],
            },
            headers=h_hod,
        )
    ).json()
    bid = bcast["id"]

    stu_add = await client.post(
        f"/chat/conversations/{bid}/members",
        json={"user_ids": [str(s2.id)]},
        headers=h_s1,
    )
    assert stu_add.status_code == 403

    # Cannot promote a student to poster in a broadcast
    bad_role = await client.patch(
        f"/chat/conversations/{bid}/members/{s1.id}",
        json={"role": "poster"},
        headers=h_hod,
    )
    assert bad_role.status_code == 400

    # Faculty poster/admin adds s2 and removes s1 -> s1 loses read access (403)
    prof_add = await client.post(
        f"/chat/conversations/{bid}/members",
        json={"user_ids": [str(s2.id)]},
        headers=h_prof,
    )
    assert prof_add.status_code == 200
    hod_remove = await client.delete(
        f"/chat/conversations/{bid}/members/{s1.id}",
        headers=h_hod,
    )
    assert hod_remove.status_code == 200
    s1_blocked = await client.get(
        f"/chat/conversations/{bid}/messages", headers=h_s1
    )
    assert s1_blocked.status_code == 403


def test_is_within_working_hours_ist_boundaries():
    """Working hours are Mon–Fri, 09:00–17:00 IST (09:00 inclusive, 17:00 exclusive)."""
    from chat_push import IST_TZ, is_within_working_hours

    # 2026-12-28 is a Monday
    assert is_within_working_hours(datetime(2026, 12, 28, 8, 59, tzinfo=IST_TZ)) is False
    assert is_within_working_hours(datetime(2026, 12, 28, 9, 0, tzinfo=IST_TZ)) is True
    # 2027-01-01 is a Friday
    assert is_within_working_hours(datetime(2027, 1, 1, 16, 59, tzinfo=IST_TZ)) is True
    assert is_within_working_hours(datetime(2027, 1, 1, 17, 0, tzinfo=IST_TZ)) is False
    # 2027-01-02 Saturday & 2027-01-03 Sunday
    assert is_within_working_hours(datetime(2027, 1, 2, 12, 0, tzinfo=IST_TZ)) is False
    assert is_within_working_hours(datetime(2027, 1, 3, 12, 0, tzinfo=IST_TZ)) is False
    # Naive datetime is treated as UTC: 03:30 UTC == 09:00 IST (Monday)
    assert is_within_working_hours(datetime(2026, 12, 28, 3, 29)) is False
    assert is_within_working_hours(datetime(2026, 12, 28, 3, 30)) is True


@pytest.mark.asyncio
async def test_privacy_settings_independent_toggles(client, test_db):
    """PATCH /chat/settings/privacy updates each boolean without clobbering the other."""
    _, h_fac = await _create_user(
        test_db,
        email="quiet.prof@despu.edu.in",
        full_name="Quiet Prof",
        role="staff",
    )

    me_initial = await client.get("/users/me", headers=h_fac)
    assert me_initial.status_code == 200
    assert me_initial.json()["hide_notification_previews"] is False
    assert me_initial.json()["silence_student_notifications_after_hours"] is False

    # Enable quiet hours only -> hide_notification_previews stays False
    r1 = await client.patch(
        "/chat/settings/privacy",
        json={"silence_student_notifications_after_hours": True},
        headers=h_fac,
    )
    assert r1.status_code == 200
    assert r1.json() == {
        "hide_notification_previews": False,
        "silence_student_notifications_after_hours": True,
    }

    # Enable preview hiding only -> quiet hours stays True
    r2 = await client.patch(
        "/chat/settings/privacy",
        json={"hide_notification_previews": True},
        headers=h_fac,
    )
    assert r2.status_code == 200
    assert r2.json() == {
        "hide_notification_previews": True,
        "silence_student_notifications_after_hours": True,
    }

    # Disable quiet hours only -> hide_notification_previews stays True
    r3 = await client.patch(
        "/chat/settings/privacy",
        json={"silence_student_notifications_after_hours": False},
        headers=h_fac,
    )
    assert r3.status_code == 200
    assert r3.json() == {
        "hide_notification_previews": True,
        "silence_student_notifications_after_hours": False,
    }


@pytest.mark.asyncio
async def test_silence_student_notifications_after_hours_push_dispatch(
    client, test_db, monkeypatch
):
    """Student -> faculty pushes are silenced outside working hours when enabled; others are unaffected."""
    stu1, h_stu1 = await _create_user(
        test_db, email="2024901@despu.edu.in", full_name="Student One"
    )
    stu2, h_stu2 = await _create_user(
        test_db, email="2024902@despu.edu.in", full_name="Student Two"
    )
    fac1, h_fac1 = await _create_user(
        test_db, email="fac.one@despu.edu.in", full_name="Faculty One", role="staff"
    )
    fac2, h_fac2 = await _create_user(
        test_db, email="fac.two@despu.edu.in", full_name="Faculty Two", role="staff"
    )

    dispatched: list[list[dict]] = []

    async def fake_send(messages: list[dict], **kwargs) -> list[dict]:
        dispatched.append(messages)
        return []

    monkeypatch.setattr(chat_routes, "send_expo_push_notifications", fake_send)

    # Register push tokens for fac1 and stu2
    await client.put(
        "/chat/push-token",
        json={"expo_push_token": "ExponentPushToken[fac1-quiet]", "platform": "android"},
        headers=h_fac1,
    )
    await client.put(
        "/chat/push-token",
        json={"expo_push_token": "ExponentPushToken[stu2-quiet]", "platform": "android"},
        headers=h_stu2,
    )

    # Faculty One enables quiet hours
    priv = await client.patch(
        "/chat/settings/privacy",
        json={"silence_student_notifications_after_hours": True},
        headers=h_fac1,
    )
    assert priv.status_code == 200

    # Create DMs: stu1 -> fac1, fac2 -> fac1, stu1 -> stu2
    dm_stu_fac = (
        await client.post(
            "/chat/conversations/dm",
            json={"recipient_id": str(fac1.id)},
            headers=h_stu1,
        )
    ).json()["id"]
    dm_fac_fac = (
        await client.post(
            "/chat/conversations/dm",
            json={"recipient_id": str(fac1.id)},
            headers=h_fac2,
        )
    ).json()["id"]
    dm_stu_stu = (
        await client.post(
            "/chat/conversations/dm",
            json={"recipient_id": str(stu2.id)},
            headers=h_stu1,
        )
    ).json()["id"]

    # Outside working hours: student -> faculty silenced (message still persisted with 201)
    monkeypatch.setattr(chat_routes, "is_within_working_hours", lambda: False)
    msg_silenced = await client.post(
        f"/chat/conversations/{dm_stu_fac}/messages",
        json={"plaintext": "Late night doubt"},
        headers=h_stu1,
    )
    assert msg_silenced.status_code == 201
    assert len(dispatched) == 0

    # Outside working hours: faculty -> faculty NOT silenced
    msg_fac_fac = await client.post(
        f"/chat/conversations/{dm_fac_fac}/messages",
        json={"plaintext": "Meeting tomorrow"},
        headers=h_fac2,
    )
    assert msg_fac_fac.status_code == 201
    assert len(dispatched) == 1
    assert dispatched[0][0]["to"] == "ExponentPushToken[fac1-quiet]"

    # Outside working hours: student -> student NOT silenced
    msg_stu_stu = await client.post(
        f"/chat/conversations/{dm_stu_stu}/messages",
        json={"plaintext": "Share notes?"},
        headers=h_stu1,
    )
    assert msg_stu_stu.status_code == 201
    assert len(dispatched) == 2
    assert dispatched[1][0]["to"] == "ExponentPushToken[stu2-quiet]"

    # During working hours: student -> faculty push IS sent
    monkeypatch.setattr(chat_routes, "is_within_working_hours", lambda: True)
    msg_working = await client.post(
        f"/chat/conversations/{dm_stu_fac}/messages",
        json={"plaintext": "Morning doubt"},
        headers=h_stu1,
    )
    assert msg_working.status_code == 201
    assert len(dispatched) == 3
    assert dispatched[2][0]["to"] == "ExponentPushToken[fac1-quiet]"


@pytest.mark.asyncio
async def test_privacy_settings_ignores_quiet_hours_for_students(client, test_db):
    """Students cannot toggle silence_student_notifications_after_hours via PATCH /chat/settings/privacy."""
    _, h_stu = await _create_user(
        test_db, email="2024910@despu.edu.in", full_name="Student Privacy"
    )
    res = await client.patch(
        "/chat/settings/privacy",
        json={
            "hide_notification_previews": True,
            "silence_student_notifications_after_hours": True,
        },
        headers=h_stu,
    )
    assert res.status_code == 200
    assert res.json() == {
        "hide_notification_previews": True,
        "silence_student_notifications_after_hours": False,
    }


@pytest.mark.asyncio
async def test_silence_after_hours_mixed_group(client, test_db, monkeypatch):
    """In a mixed group outside working hours, only quiet-hours faculty are silenced."""
    sender_stu, h_sender = await _create_user(
        test_db, email="2024920@despu.edu.in", full_name="Sender Student"
    )
    peer_stu, h_peer = await _create_user(
        test_db, email="2024921@despu.edu.in", full_name="Peer Student"
    )
    quiet_fac, h_quiet = await _create_user(
        test_db, email="quiet.fac@despu.edu.in", full_name="Quiet Fac", role="staff"
    )
    normal_fac, h_normal = await _create_user(
        test_db, email="normal.fac@despu.edu.in", full_name="Normal Fac", role="staff"
    )

    for headers, tok in (
        (h_peer, "ExponentPushToken[peer-stu]"),
        (h_quiet, "ExponentPushToken[quiet-fac]"),
        (h_normal, "ExponentPushToken[normal-fac]"),
    ):
        await client.put(
            "/chat/push-token",
            json={"expo_push_token": tok, "platform": "android"},
            headers=headers,
        )

    await client.patch(
        "/chat/settings/privacy",
        json={"silence_student_notifications_after_hours": True},
        headers=h_quiet,
    )

    grp_id = (
        await client.post(
            "/chat/conversations/group",
            json={
                "type": "group",
                "title": "Mixed Group",
                "member_ids": [str(sender_stu.id), str(peer_stu.id), str(quiet_fac.id)],
            },
            headers=h_normal,
        )
    ).json()["id"]

    dispatched: list[list[dict]] = []

    async def fake_send(messages: list[dict], **kwargs) -> list[dict]:
        dispatched.append(messages)
        return []

    monkeypatch.setattr(chat_routes, "send_expo_push_notifications", fake_send)
    monkeypatch.setattr(chat_routes, "is_within_working_hours", lambda: False)

    msg = await client.post(
        f"/chat/conversations/{grp_id}/messages",
        json={"plaintext": "Late question in group"},
        headers=h_sender,
    )
    assert msg.status_code == 201
    assert len(dispatched) == 1
    recipients = {p["to"] for p in dispatched[0]}
    assert recipients == {
        "ExponentPushToken[peer-stu]",
        "ExponentPushToken[normal-fac]",
    }


@pytest.mark.asyncio
async def test_group_and_broadcast_poster_ids_validation(client, test_db):
    """Groups reject poster_ids (422) and broadcasts reject student poster_ids (400)."""
    _, h_fac = await _create_user(
        test_db, email="creator.fac@despu.edu.in", full_name="Creator Fac", role="staff"
    )
    student, _ = await _create_user(
        test_db, email="2024930@despu.edu.in", full_name="Not A Poster"
    )

    grp_bad = await client.post(
        "/chat/conversations/group",
        json={
            "type": "group",
            "title": "Bad Group",
            "poster_ids": [str(student.id)],
        },
        headers=h_fac,
    )
    assert grp_bad.status_code == 422

    bcast_bad = await client.post(
        "/chat/conversations/group",
        json={
            "type": "broadcast",
            "title": "Bad Broadcast",
            "poster_ids": [str(student.id)],
        },
        headers=h_fac,
    )
    assert bcast_bad.status_code == 400


@pytest.mark.asyncio
async def test_expo_push_survives_failed_batch(monkeypatch):
    """A network failure in batch 1 must not drop batch 2."""
    import chat_push

    calls = 0

    class OkResponse:
        status_code = 200
        text = ""

        def json(self):
            return {"data": [{"status": "ok", "id": "t2"}]}

    async def fake_post(self, url, json=None, headers=None):
        nonlocal calls
        calls += 1
        if calls == 1:
            raise chat_push.httpx.ConnectError("transient failure")
        return OkResponse()

    monkeypatch.setattr(chat_push.httpx.AsyncClient, "post", fake_post)
    msgs = [
        {"to": f"ExponentPushToken[u{i}]", "title": "T", "body": "B"}
        for i in range(105)
    ]
    tickets = await chat_push.send_expo_push_notifications(msgs)
    assert calls == 2
    assert len(tickets) == 1


@pytest.mark.asyncio
async def test_dm_pair_key_canonical_and_idempotent(client, test_db):
    """Opening a DM from either side reuses the same row and stores sorted dm_pair_key."""
    u1, h1 = await _create_user(
        test_db, email="2024940@despu.edu.in", full_name="Pair One"
    )
    u2, h2 = await _create_user(
        test_db, email="2024941@despu.edu.in", full_name="Pair Two"
    )
    dm_a = await client.post(
        "/chat/conversations/dm", json={"recipient_id": str(u2.id)}, headers=h1
    )
    dm_b = await client.post(
        "/chat/conversations/dm", json={"recipient_id": str(u1.id)}, headers=h2
    )
    assert dm_a.status_code == 200 and dm_b.status_code == 200
    assert dm_a.json()["id"] == dm_b.json()["id"]

    conv = (
        await test_db.execute(
            select(Conversation).where(Conversation.id == UUID(dm_a.json()["id"]))
        )
    ).scalar_one()
    expected_key = f"{min(str(u1.id), str(u2.id))}:{max(str(u1.id), str(u2.id))}"
    assert conv.dm_pair_key == expected_key


@pytest.mark.asyncio
async def test_admin_reports_pagination_limit_and_before(client, test_db):
    """GET /chat/admin/reports honors limit and before cursor pagination."""
    fac, h_fac = await _create_user(
        test_db, email="rep.fac@despu.edu.in", full_name="Rep Fac", role="staff"
    )
    stu, h_stu = await _create_user(
        test_db, email="2024950@despu.edu.in", full_name="Rep Stu"
    )
    _, h_super = await _create_user(
        test_db, email="rep.admin@despu.edu.in", full_name="Rep Admin", role="super_admin"
    )

    grp_id = (
        await client.post(
            "/chat/conversations/group",
            json={"type": "group", "title": "Paginate Rep", "member_ids": [str(stu.id)]},
            headers=h_fac,
        )
    ).json()["id"]

    now = datetime.now(timezone.utc)
    from chat_crypto import encrypt_report_snapshot
    from uuid import uuid4

    for idx in range(3):
        msg_id = (
            await client.post(
                f"/chat/conversations/{grp_id}/messages",
                json={"plaintext": f"Reportable message {idx}"},
                headers=h_fac,
            )
        ).json()["id"]
        rid = uuid4()
        ct, nonce = encrypt_report_snapshot(str(rid), f"Reportable message {idx}")
        test_db.add(
            MessageReport(
                id=rid,
                reporter_id=stu.id,
                reported_user_id=fac.id,
                conversation_id=UUID(grp_id),
                message_id=UUID(msg_id),
                category="harassment_bullying",
                reason_text="Repeated harassment report entry for pagination testing.",
                snapshot_ciphertext=ct,
                snapshot_nonce=nonce,
                status="pending",
                created_at=now - timedelta(minutes=3 - idx),
            )
        )
    await test_db.commit()

    page1 = await client.get("/chat/admin/reports?limit=2", headers=h_super)
    assert page1.status_code == 200
    r1 = page1.json()["reports"]
    assert len(r1) == 2
    assert r1[0]["snapshot_plaintext"] == "Reportable message 2"
    assert r1[1]["snapshot_plaintext"] == "Reportable message 1"

    page2 = await client.get(
        "/chat/admin/reports",
        params={"limit": 2, "before": r1[-1]["created_at"]},
        headers=h_super,
    )
    assert page2.status_code == 200
    r2 = page2.json()["reports"]
    assert len(r2) == 1
    assert r2[0]["snapshot_plaintext"] == "Reportable message 0"




