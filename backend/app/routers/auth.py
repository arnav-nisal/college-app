from fastapi import APIRouter, Body, Depends, HTTPException, status
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.auth import (
    classify_despu_email,
    create_access_token,
    is_super_admin_email,
    verify_google_id_token,
)
from app.config import settings
from app.database import get_db
from app.models import FacultyProfile, User
from app.schemas import (
    DemoFacultyLoginRequest,
    GoogleAuthRequest,
    TokenResponse,
    UserOut,
)

router = APIRouter()


@router.post("/google", response_model=TokenResponse)
async def google_auth(
    body: GoogleAuthRequest,
    db: AsyncSession = Depends(get_db),
):
    id_info = verify_google_id_token(body.id_token)

    raw_sub = id_info.get("sub")
    raw_email = id_info.get("email")
    if not raw_sub or not raw_email:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Google token missing required subject or email claims",
        )
    google_sub = str(raw_sub)
    email = str(raw_email).lower()
    full_name = id_info.get("name") or email.split("@")[0]
    avatar_url = id_info.get("picture")

    classified_type = classify_despu_email(email)
    if classified_type == "student" and body.portal == "faculty":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Student accounts cannot sign in to the Faculty Portal. Please use the Student Portal.",
        )
    if classified_type == "faculty" and body.portal == "student":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Faculty accounts cannot sign in to the Student Portal. Please use the Faculty Portal.",
        )

    stmt = (
        select(User)
        .options(selectinload(User.faculty_profile))
        .where((User.google_sub == google_sub) | (User.email == email))
    )
    res = await db.execute(stmt)
    user = res.scalar_one_or_none()

    if user:
        if user.google_sub != google_sub:
            user.google_sub = google_sub
        if avatar_url and user.avatar_url != avatar_url:
            user.avatar_url = avatar_url
        user.account_type = classified_type
        if classified_type == "student" and (
            not user.college_id or user.college_id != email.split("@")[0]
        ):
            user.college_id = email.split("@")[0]
        if (
            classified_type == "faculty"
            and is_super_admin_email(email)
            and user.access_level != 100
        ):
            user.access_level = 100
            user.role = "super_admin"
    else:
        if classified_type == "faculty":
            if is_super_admin_email(email):
                access_level = 100
                role = "super_admin"
            else:
                access_level = 0
                role = "staff"
            college_id = None
        else:
            access_level = 0
            role = "student"
            college_id = email.split("@")[0]

        user = User(
            google_sub=google_sub,
            email=email,
            full_name=full_name,
            avatar_url=avatar_url,
            role=role,
            account_type=classified_type,
            access_level=access_level,
            college_id=college_id,
            is_profile_complete=False,
            dm_enabled=True,
        )
        db.add(user)

    await db.commit()
    user = (
        await db.execute(
            select(User)
            .options(selectinload(User.faculty_profile))
            .where(User.id == user.id)
            .execution_options(populate_existing=True)
        )
    ).scalar_one()

    access_token = create_access_token(user.id, user.role)
    return TokenResponse(
        access_token=access_token,
        token_type="bearer",
        is_profile_complete=user.is_profile_complete,
        user=UserOut.model_validate(user),
    )


@router.post("/demo-faculty-login", response_model=TokenResponse)
async def demo_faculty_login(
    body: DemoFacultyLoginRequest = Body(default_factory=DemoFacultyLoginRequest),
    db: AsyncSession = Depends(get_db),
):
    if not settings.ENABLE_DEMO_FACULTY_LOGIN:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Not found"
        )

    demo_email = "test.user@despu.edu.in"
    demo_sub = "demo-faculty-test-user"

    stmt = (
        select(User)
        .options(selectinload(User.faculty_profile))
        .where((User.google_sub == demo_sub) | (User.email == demo_email))
    )
    res = await db.execute(stmt)
    user = res.scalar_one_or_none()

    if not user:
        user = User(
            google_sub=demo_sub,
            email=demo_email,
            full_name="Test User",
            role="staff",
            account_type="faculty",
            access_level=0,
            college_id=None,
            is_profile_complete=False,
            dm_enabled=True,
        )
        db.add(user)
        await db.flush()
    else:
        user.account_type = "faculty"

    if body.reset_onboarding:
        user.is_profile_complete = False
        user.college_id = None
        await db.execute(
            delete(FacultyProfile).where(FacultyProfile.user_id == user.id)
        )

    await db.commit()
    user = (
        await db.execute(
            select(User)
            .options(selectinload(User.faculty_profile))
            .where(User.id == user.id)
            .execution_options(populate_existing=True)
        )
    ).scalar_one()

    access_token = create_access_token(user.id, user.role)
    return TokenResponse(
        access_token=access_token,
        token_type="bearer",
        is_profile_complete=user.is_profile_complete,
        user=UserOut.model_validate(user),
    )
