import re
from datetime import datetime, timedelta, timezone
from typing import Literal
from uuid import UUID
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from google.auth.exceptions import GoogleAuthError
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token
import jwt
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.config import settings
from app.database import get_db
from app.models import User

security = HTTPBearer(auto_error=False)


def _parse_email_set(raw: str) -> set[str]:
    return {item.strip().lower() for item in raw.split(",") if item.strip()}


def is_super_admin_email(email: str) -> bool:
    return email.strip().lower() in _parse_email_set(settings.SUPER_ADMIN_EMAILS)


def classify_despu_email(email: str) -> Literal["student", "faculty"]:
    normalized = email.strip().lower()
    if "@" not in normalized:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Unrecognized DESPU email format. Students must use PRN@despu.edu.in and faculty must use fname.lname@despu.edu.in.",
        )

    local_part, domain = normalized.split("@", 1)
    if domain != settings.ALLOWED_DOMAIN.lower():
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Access restricted to verified @{settings.ALLOWED_DOMAIN} accounts",
        )

    super_admin_emails = _parse_email_set(settings.SUPER_ADMIN_EMAILS)
    faculty_emails = _parse_email_set(settings.FACULTY_EMAILS)
    if normalized in super_admin_emails or normalized in faculty_emails:
        return "faculty"

    if re.fullmatch(r"\d+", local_part):
        return "student"
    if re.fullmatch(r"[a-z]+\.[a-z]+", local_part):
        return "faculty"

    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Unrecognized DESPU email format. Students must use PRN@despu.edu.in and faculty must use fname.lname@despu.edu.in.",
    )


def verify_google_id_token(token: str) -> dict:
    try:
        request = google_requests.Request()
        id_info = id_token.verify_oauth2_token(
            token,
            request,
            settings.GOOGLE_CLIENT_ID if settings.GOOGLE_CLIENT_ID else None,
        )
    except (ValueError, GoogleAuthError) as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=f"Invalid or expired Google token: {str(exc)}",
        ) from exc

    email_verified = id_info.get("email_verified")
    hd = id_info.get("hd")
    email = (id_info.get("email") or "").lower()
    allowed_domain = settings.ALLOWED_DOMAIN.lower()

    if (
        email_verified is not True
        or hd != allowed_domain
        or not email.endswith(f"@{allowed_domain}")
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Access restricted to verified @{settings.ALLOWED_DOMAIN} accounts",
        )

    return id_info


def create_access_token(user_id: UUID, role: str) -> str:
    now = datetime.now(timezone.utc)
    expire = now + timedelta(minutes=settings.JWT_EXPIRE_MINUTES)
    payload = {
        "sub": str(user_id),
        "role": role,
        "exp": expire,
        "iat": now,
    }
    return jwt.encode(
        payload, settings.JWT_SECRET, algorithm=settings.JWT_ALGORITHM
    )


async def authenticate_jwt_token(token: str, db: AsyncSession) -> User | None:
    """Validate an app JWT and return the matching User, or None if invalid."""
    try:
        payload = jwt.decode(
            token,
            settings.JWT_SECRET,
            algorithms=[settings.JWT_ALGORITHM],
        )
        user_id_str: str | None = payload.get("sub")
        if not user_id_str:
            return None
        user_id = UUID(user_id_str)
    except (jwt.PyJWTError, ValueError):
        return None

    result = await db.execute(
        select(User)
        .options(selectinload(User.faculty_profile))
        .where(User.id == user_id)
    )
    return result.scalar_one_or_none()


async def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(security),
    db: AsyncSession = Depends(get_db),
) -> User:
    if not credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing authentication credentials",
            headers={"WWW-Authenticate": "Bearer"},
        )
    user = await authenticate_jwt_token(credentials.credentials, db)
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Could not validate credentials",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return user


def require_roles(allowed_roles: list[str]):
    async def role_checker(
        current_user: User = Depends(get_current_user),
    ) -> User:
        if current_user.role not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Operation not permitted for current role",
            )
        return current_user

    return role_checker
