import pytest
import jwt
from google.auth.exceptions import GoogleAuthError
from app.config import settings


@pytest.mark.asyncio
async def test_valid_despu_first_time_login(client, monkeypatch):
    """1. Valid @despu.edu.in first-time login creates user with is_profile_complete=False and returns valid JWT."""
    mock_payload = {
        "sub": "google-sub-12345",
        "email": "1012511001@despu.edu.in",
        "email_verified": True,
        "hd": "despu.edu.in",
        "name": "Aarav Sharma",
        "picture": "https://lh3.googleusercontent.com/avatar1.jpg",
    }

    monkeypatch.setattr(
        "app.routers.auth.verify_google_id_token",
        lambda token: mock_payload,
    )

    response = await client.post(
        "/auth/google", json={"id_token": "mock-valid-google-token"}
    )
    assert response.status_code == 200
    data = response.json()

    assert data["token_type"] == "bearer"
    assert data["is_profile_complete"] is False
    assert "access_token" in data
    assert data["access_token"] != ""

    user = data["user"]
    assert user["email"] == "1012511001@despu.edu.in"
    assert user["full_name"] == "Aarav Sharma"
    assert user["role"] == "student"
    assert user["account_type"] == "student"
    assert user["access_level"] == 0
    assert user["avatar_url"] == "https://lh3.googleusercontent.com/avatar1.jpg"
    assert user["is_profile_complete"] is False
    assert user["college_id"] == "1012511001"
    assert user["dm_enabled"] is True

    # Verify the issued JWT
    decoded = jwt.decode(
        data["access_token"],
        settings.JWT_SECRET,
        algorithms=[settings.JWT_ALGORITHM],
    )
    assert decoded["sub"] == user["id"]
    assert decoded["role"] == "student"


@pytest.mark.asyncio
async def test_personal_gmail_and_mismatched_domain_rejected(monkeypatch):
    """2. Personal @gmail.com or mismatched hd domain is rejected with 403 Forbidden."""
    from app.auth import verify_google_id_token
    from fastapi import HTTPException

    # Case A: Personal gmail.com account
    monkeypatch.setattr(
        "google.oauth2.id_token.verify_oauth2_token",
        lambda token, req, client_id: {
            "sub": "999",
            "email": "random_user@gmail.com",
            "email_verified": True,
            "hd": "gmail.com",
        },
    )
    with pytest.raises(HTTPException) as exc_info:
        verify_google_id_token("token-gmail")
    assert exc_info.value.status_code == 403
    assert "@despu.edu.in" in exc_info.value.detail

    # Case B: Missing hd or other organization
    monkeypatch.setattr(
        "google.oauth2.id_token.verify_oauth2_token",
        lambda token, req, client_id: {
            "sub": "888",
            "email": "hacker@othercollege.edu.in",
            "email_verified": True,
            "hd": "othercollege.edu.in",
        },
    )
    with pytest.raises(HTTPException) as exc_info:
        verify_google_id_token("token-other-domain")
    assert exc_info.value.status_code == 403

    # Case C: Unverified email
    monkeypatch.setattr(
        "google.oauth2.id_token.verify_oauth2_token",
        lambda token, req, client_id: {
            "sub": "777",
            "email": "fake@despu.edu.in",
            "email_verified": False,
            "hd": "despu.edu.in",
        },
    )
    with pytest.raises(HTTPException) as exc_info:
        verify_google_id_token("token-unverified")
    assert exc_info.value.status_code == 403

    # Case D: Invalid/expired token raises 401
    def raise_expired(*args, **kwargs):
        raise GoogleAuthError("Token expired")

    monkeypatch.setattr(
        "google.oauth2.id_token.verify_oauth2_token", raise_expired
    )
    with pytest.raises(HTTPException) as exc_info:
        verify_google_id_token("token-expired")
    assert exc_info.value.status_code == 401


@pytest.mark.asyncio
async def test_get_current_user_me(client, monkeypatch):
    """3. GET /users/me with valid JWT succeeds; missing/tampered JWT returns 401."""
    mock_payload = {
        "sub": "sub-test-me",
        "email": "1012511002@despu.edu.in",
        "email_verified": True,
        "hd": "despu.edu.in",
        "name": "Current User",
    }
    monkeypatch.setattr(
        "app.routers.auth.verify_google_id_token",
        lambda token: mock_payload,
    )

    # 1. Login to get a valid token
    login_res = await client.post(
        "/auth/google", json={"id_token": "valid-token"}
    )
    assert login_res.status_code == 200
    token = login_res.json()["access_token"]
    user_id = login_res.json()["user"]["id"]

    # 2. GET /users/me with valid token -> 200
    res = await client.get(
        "/users/me", headers={"Authorization": f"Bearer {token}"}
    )
    assert res.status_code == 200
    user_data = res.json()
    assert user_data["id"] == user_id
    assert user_data["email"] == "1012511002@despu.edu.in"
    assert user_data["full_name"] == "Current User"
    assert user_data["account_type"] == "student"
    assert user_data["hide_notification_previews"] is False
    assert user_data["faculty_profile"] is None

    # 3. GET /users/me with missing Authorization header -> 401
    res_no_auth = await client.get("/users/me")
    assert res_no_auth.status_code == 401
    assert "credentials" in res_no_auth.json()["detail"].lower()

    # 4. GET /users/me with tampered token -> 401
    res_tampered = await client.get(
        "/users/me", headers={"Authorization": "Bearer tampered.token.here"}
    )
    assert res_tampered.status_code == 401
    assert "credentials" in res_tampered.json()["detail"].lower()


@pytest.mark.asyncio
async def test_onboarding_lifecycle_and_subsequent_login(client, monkeypatch):
    """4. PATCH /users/me/onboarding completes profile, and subsequent logins return is_profile_complete=True."""
    mock_payload = {
        "sub": "sub-onboarding-user",
        "email": "1012511003@despu.edu.in",
        "email_verified": True,
        "hd": "despu.edu.in",
        "name": "Priya Patil",
        "picture": "https://lh3.googleusercontent.com/priya.jpg",
    }
    monkeypatch.setattr(
        "app.routers.auth.verify_google_id_token",
        lambda token: mock_payload,
    )

    # First login -> is_profile_complete is False and college_id is auto-derived
    res1 = await client.post("/auth/google", json={"id_token": "priya-token"})
    assert res1.status_code == 200
    assert res1.json()["is_profile_complete"] is False
    assert res1.json()["user"]["college_id"] == "1012511003"
    token = res1.json()["access_token"]

    # Complete onboarding without manual college_id (auto-derived server side)
    onboard_payload = {
        "program": "B.Tech Computer Science & Engineering",
        "department": "School of Engineering & Technology (SOET)",
        "academic_year": "Third Year",
        "semester": "Semester 5",
        "division": "Div B",
        "bio": "Competitive programmer and ML enthusiast.",
    }
    patch_res = await client.patch(
        "/users/me/onboarding",
        headers={"Authorization": f"Bearer {token}"},
        json=onboard_payload,
    )
    assert patch_res.status_code == 200
    updated_user = patch_res.json()
    assert updated_user["is_profile_complete"] is True
    assert updated_user["college_id"] == "1012511003"
    assert updated_user["program"] == "B.Tech Computer Science & Engineering"
    assert updated_user["department"] == "School of Engineering & Technology (SOET)"
    assert updated_user["academic_year"] == "Third Year"
    assert updated_user["semester"] == "Semester 5"
    assert updated_user["division"] == "Div B"
    assert updated_user["bio"] == "Competitive programmer and ML enthusiast."

    # Verify subsequent login returns is_profile_complete=True
    res2 = await client.post("/auth/google", json={"id_token": "priya-token"})
    assert res2.status_code == 200
    data2 = res2.json()
    assert data2["is_profile_complete"] is True
    assert data2["user"]["is_profile_complete"] is True
    assert data2["user"]["college_id"] == "1012511003"


@pytest.mark.asyncio
async def test_onboarding_duplicate_college_id_conflict(client, test_db, monkeypatch):
    """Verify duplicate college_id / employee_id returns 409 Conflict for staff/faculty."""
    # User 1 (Staff)
    monkeypatch.setattr(
        "app.routers.auth.verify_google_id_token",
        lambda token: {
            "sub": "sub-user-1",
            "email": "prof.one@despu.edu.in",
            "email_verified": True,
            "hd": "despu.edu.in",
            "name": "Prof One",
        },
    )
    res1 = await client.post(
        "/auth/google", json={"id_token": "tok1", "portal": "faculty"}
    )
    assert res1.status_code == 200
    token1 = res1.json()["access_token"]

    onboard1 = await client.patch(
        "/users/me/onboarding",
        headers={"Authorization": f"Bearer {token1}"},
        json={
            "employee_id": "EMP9999",
            "department": "School of Engineering & Technology (SOET)",
        },
    )
    assert onboard1.status_code == 200

    # User 2 (Staff)
    monkeypatch.setattr(
        "app.routers.auth.verify_google_id_token",
        lambda token: {
            "sub": "sub-user-2",
            "email": "prof.two@despu.edu.in",
            "email_verified": True,
            "hd": "despu.edu.in",
            "name": "Prof Two",
        },
    )
    res2 = await client.post(
        "/auth/google", json={"id_token": "tok2", "portal": "faculty"}
    )
    assert res2.status_code == 200
    token2 = res2.json()["access_token"]

    # Try claiming same EMP9999
    res_conflict = await client.patch(
        "/users/me/onboarding",
        headers={"Authorization": f"Bearer {token2}"},
        json={
            "employee_id": "EMP9999",
            "department": "School of Engineering & Technology (SOET)",
        },
    )
    assert res_conflict.status_code == 409
    assert "already claimed" in res_conflict.json()["detail"].lower()


@pytest.mark.asyncio
async def test_email_classification_and_cross_portal_lockout(client, monkeypatch):
    """Verify student/faculty classification, override lists, invalid formats, and cross-portal lockout."""
    from fastapi import HTTPException
    from app.auth import classify_despu_email

    assert classify_despu_email("1012511059@despu.edu.in") == "student"
    assert classify_despu_email("ananya.sharma@despu.edu.in") == "faculty"

    with pytest.raises(HTTPException) as exc_bad:
        classify_despu_email("john_doe@despu.edu.in")
    assert exc_bad.value.status_code == 403

    with pytest.raises(HTTPException) as exc_mixed:
        classify_despu_email("student1@despu.edu.in")
    assert exc_mixed.value.status_code == 403

    # Override via FACULTY_EMAILS
    monkeypatch.setattr(settings, "FACULTY_EMAILS", "dean.office@despu.edu.in, registrar@despu.edu.in")
    assert classify_despu_email("registrar@despu.edu.in") == "faculty"

    # Cross-portal lockout: student on faculty portal -> 403
    monkeypatch.setattr(
        "app.routers.auth.verify_google_id_token",
        lambda token: {
            "sub": "sub-lock-student",
            "email": "1012511099@despu.edu.in",
            "email_verified": True,
            "hd": "despu.edu.in",
            "name": "Locked Student",
        },
    )
    res_stud_fac = await client.post(
        "/auth/google", json={"id_token": "tok-stud", "portal": "faculty"}
    )
    assert res_stud_fac.status_code == 403
    assert "student accounts cannot sign in to the faculty portal" in res_stud_fac.json()["detail"].lower()

    # Cross-portal lockout: faculty on student portal -> 403
    monkeypatch.setattr(
        "app.routers.auth.verify_google_id_token",
        lambda token: {
            "sub": "sub-lock-faculty",
            "email": "neha.kulkarni@despu.edu.in",
            "email_verified": True,
            "hd": "despu.edu.in",
            "name": "Prof Neha Kulkarni",
        },
    )
    res_fac_stud = await client.post(
        "/auth/google", json={"id_token": "tok-fac", "portal": "student"}
    )
    assert res_fac_stud.status_code == 403
    assert "faculty accounts cannot sign in to the student portal" in res_fac_stud.json()["detail"].lower()


@pytest.mark.asyncio
async def test_demo_faculty_login_and_faculty_onboarding(client, monkeypatch):
    """Verify demo faculty login returns 404 when disabled, 200 when enabled, and faculty onboarding."""
    # Disabled by default -> 404
    monkeypatch.setattr(settings, "ENABLE_DEMO_FACULTY_LOGIN", False)
    res_404 = await client.post("/auth/demo-faculty-login", json={"reset_onboarding": True})
    assert res_404.status_code == 404

    # Enabled -> 200
    monkeypatch.setattr(settings, "ENABLE_DEMO_FACULTY_LOGIN", True)
    res_200 = await client.post("/auth/demo-faculty-login", json={"reset_onboarding": True})
    assert res_200.status_code == 200
    data = res_200.json()
    assert data["is_profile_complete"] is False
    user = data["user"]
    assert user["email"] == "test.user@despu.edu.in"
    assert user["full_name"] == "Test User"
    assert user["account_type"] == "faculty"
    assert user["access_level"] == 0
    assert user["role"] == "staff"

    token = data["access_token"]

    # Complete faculty onboarding (attempting to pass access_level should not elevate)
    onboard_res = await client.patch(
        "/users/me/onboarding",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "faculty_category": "teaching",
            "designation": "Assistant Professor",
            "school": "School of Engineering & Technology",
            "department": "Computer Science & Engineering",
            "employee_id": "DESPU-FAC-042",
            "office_location": "SOET Block B, Room 304",
            "requested_level": 2,
            "bio": "Teaching distributed systems and databases.",
            "dm_enabled": False,
        },
    )
    assert onboard_res.status_code == 200
    updated = onboard_res.json()
    assert updated["is_profile_complete"] is True
    assert updated["account_type"] == "faculty"
    assert updated["access_level"] == 0
    assert updated["dm_enabled"] is False
    fp = updated["faculty_profile"]
    assert fp is not None
    assert fp["faculty_category"] == "teaching"
    assert fp["designation"] == "Assistant Professor"
    assert fp["school"] == "School of Engineering & Technology"
    assert fp["department"] == "Computer Science & Engineering"
    assert fp["employee_id"] == "DESPU-FAC-042"
    assert fp["office_location"] == "SOET Block B, Room 304"
    assert fp["requested_level"] == 2
    assert fp["access_level"] == 0

    # GET /users/me includes nested faculty_profile and persists is_profile_complete=True
    me_res = await client.get("/users/me", headers={"Authorization": f"Bearer {token}"})
    assert me_res.status_code == 200
    assert me_res.json()["is_profile_complete"] is True
    assert me_res.json()["faculty_profile"]["employee_id"] == "DESPU-FAC-042"

    # Subsequent demo login with reset_onboarding=False preserves onboarding & faculty_profile
    res_persist = await client.post("/auth/demo-faculty-login", json={"reset_onboarding": False})
    assert res_persist.status_code == 200
    persist_data = res_persist.json()
    assert persist_data["is_profile_complete"] is True
    assert persist_data["user"]["is_profile_complete"] is True
    assert persist_data["user"]["faculty_profile"]["employee_id"] == "DESPU-FAC-042"
    assert persist_data["user"]["faculty_profile"]["designation"] == "Assistant Professor"

    # Demo login with reset_onboarding=True resets profile & deletes faculty_profile
    res_reset = await client.post("/auth/demo-faculty-login", json={"reset_onboarding": True})
    assert res_reset.status_code == 200
    assert res_reset.json()["is_profile_complete"] is False
    assert res_reset.json()["user"]["faculty_profile"] is None


@pytest.mark.asyncio
async def test_super_admin_faculty_level_promotion_and_last_admin_guard(
    client, test_db, monkeypatch
):
    """Verify super_admin level promotion logs AdminAuditLog and guards against demoting last admin."""
    from sqlalchemy import select
    from app.models import AdminAuditLog
    from uuid import UUID

    monkeypatch.setattr(settings, "SUPER_ADMIN_EMAILS", "principal.admin@despu.edu.in")

    # 1. Login as Super Admin
    monkeypatch.setattr(
        "app.routers.auth.verify_google_id_token",
        lambda token: {
            "sub": "sub-super-admin",
            "email": "principal.admin@despu.edu.in",
            "email_verified": True,
            "hd": "despu.edu.in",
            "name": "Principal Admin",
        },
    )
    admin_res = await client.post(
        "/auth/google", json={"id_token": "tok-admin", "portal": "faculty"}
    )
    assert admin_res.status_code == 200
    admin_user = admin_res.json()["user"]
    assert admin_user["access_level"] == 100
    assert admin_user["role"] == "super_admin"
    admin_token = admin_res.json()["access_token"]

    # 2. Login as regular faculty
    monkeypatch.setattr(
        "app.routers.auth.verify_google_id_token",
        lambda token: {
            "sub": "sub-reg-fac",
            "email": "anita.joshi@despu.edu.in",
            "email_verified": True,
            "hd": "despu.edu.in",
            "name": "Dr Anita Joshi",
        },
    )
    fac_res = await client.post(
        "/auth/google", json={"id_token": "tok-fac", "portal": "faculty"}
    )
    assert fac_res.status_code == 200
    fac_user = fac_res.json()["user"]
    assert fac_user["access_level"] == 0
    fac_token = fac_res.json()["access_token"]

    # 3. Non-super-admin cannot promote -> 403
    forbidden_res = await client.post(
        "/chat/admin/faculty/level",
        headers={"Authorization": f"Bearer {fac_token}"},
        json={"user_id": fac_user["id"], "access_level": 2},
    )
    assert forbidden_res.status_code == 403

    # 4. Super Admin promotes faculty to Level 2 (HOD -> role "head")
    promote_res = await client.post(
        "/chat/admin/faculty/level",
        headers={"Authorization": f"Bearer {admin_token}"},
        json={"user_id": fac_user["id"], "access_level": 2},
    )
    assert promote_res.status_code == 200
    promoted = promote_res.json()
    assert promoted["access_level"] == 2
    assert promoted["role"] == "head"
    assert promoted["faculty_profile"]["access_level"] == 2
    assert promoted["faculty_profile"]["level_updated_by"] == admin_user["id"]
    assert promoted["faculty_profile"]["level_updated_at"] is not None

    audit = (
        await test_db.execute(
            select(AdminAuditLog).where(
                AdminAuditLog.admin_id == UUID(admin_user["id"]),
                AdminAuditLog.action == "update_faculty_level",
            )
        )
    ).scalar_one_or_none()
    assert audit is not None
    assert audit.target_id == fac_user["id"]
    assert audit.details == "new_level=2"

    # 5. Last super_admin cannot demote themselves -> 400
    demote_self_res = await client.post(
        "/chat/admin/faculty/level",
        headers={"Authorization": f"Bearer {admin_token}"},
        json={"user_id": admin_user["id"], "access_level": 3},
    )
    assert demote_self_res.status_code == 400
    assert "last super_admin" in demote_self_res.json()["detail"].lower()
