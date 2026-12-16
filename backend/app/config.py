import base64
import binascii
from functools import lru_cache
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict

ENV_PATH = Path(__file__).resolve().parent.parent / ".env"


class Settings(BaseSettings):
    DATABASE_URL: str
    GOOGLE_CLIENT_ID: str = ""
    ALLOWED_DOMAIN: str = "despu.edu.in"
    JWT_SECRET: str
    JWT_ALGORITHM: str = "HS256"
    JWT_EXPIRE_MINUTES: int = 10080
    REDIS_URL: str | None = None
    CHAT_ENCRYPTION_KEY: str = ""
    MESSAGE_ENCRYPTION_MASTER_KEY: str = ""
    ENABLE_DEMO_FACULTY_LOGIN: bool = False
    FACULTY_EMAILS: str = ""
    SUPER_ADMIN_EMAILS: str = ""

    model_config = SettingsConfigDict(
        env_file=(str(ENV_PATH), ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )


def decode_chat_encryption_key(raw_key: str) -> bytes:
    """Decode and strictly validate that CHAT_ENCRYPTION_KEY is 32 URL-safe base64 bytes."""
    cleaned = raw_key.strip()
    if not cleaned:
        raise ValueError("CHAT_ENCRYPTION_KEY is missing")
    padded = cleaned + "=" * (-len(cleaned) % 4)
    try:
        decoded = base64.b64decode(
            padded.encode("ascii"), altchars=b"-_", validate=True
        )
    except (ValueError, binascii.Error, UnicodeEncodeError) as exc:
        raise ValueError(
            "CHAT_ENCRYPTION_KEY must be valid URL-safe base64"
        ) from exc
    if len(decoded) != 32:
        raise ValueError(
            f"CHAT_ENCRYPTION_KEY must decode to exactly 32 bytes, got {len(decoded)}"
        )
    return decoded


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
