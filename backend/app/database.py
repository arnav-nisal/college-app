from collections.abc import AsyncGenerator
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit
from sqlalchemy.ext.asyncio import (
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.orm import DeclarativeBase

from app.config import settings


class Base(DeclarativeBase):
    pass


def _prepare_db_engine():
    raw_url = settings.DATABASE_URL
    if raw_url.startswith("sqlite"):
        return create_async_engine(raw_url, echo=False, future=True)

    parsed = urlsplit(raw_url)
    scheme = parsed.scheme

    if scheme in ("postgresql", "postgres"):
        scheme = "postgresql+asyncpg"

    query_params = parse_qsl(parsed.query)
    filtered_query = [
        (k, v)
        for k, v in query_params
        if k.lower() not in ("sslmode", "channel_binding")
    ]
    new_query = urlencode(filtered_query)

    cleaned_url = urlunsplit(
        (scheme, parsed.netloc, parsed.path, new_query, parsed.fragment)
    )

    connect_args = {}
    is_localhost = (
        parsed.hostname in ("localhost", "127.0.0.1", "::1")
        if parsed.hostname
        else False
    )
    if "asyncpg" in scheme and not is_localhost:
        connect_args["ssl"] = "require"
        connect_args["statement_cache_size"] = 0

    return create_async_engine(
        cleaned_url,
        echo=False,
        future=True,
        pool_pre_ping=True,
        pool_recycle=240,
        pool_size=5,
        max_overflow=10,
        connect_args=connect_args,
    )


engine = _prepare_db_engine()

AsyncSessionLocal = async_sessionmaker(
    bind=engine,
    class_=AsyncSession,
    expire_on_commit=False,
    autoflush=False,
)


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    async with AsyncSessionLocal() as session:
        try:
            yield session
        finally:
            await session.close()


async def init_db() -> None:
    # Ensure models are loaded before creating tables
    import app.models  # noqa: F401
    from sqlalchemy import text

    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        if conn.dialect.name == "postgresql":
            pg_statements = [
                "ALTER TABLE users ADD COLUMN IF NOT EXISTS program VARCHAR;",
                "ALTER TABLE users ADD COLUMN IF NOT EXISTS semester VARCHAR;",
                "ALTER TABLE users ADD COLUMN IF NOT EXISTS dm_enabled BOOLEAN NOT NULL DEFAULT TRUE;",
                "ALTER TABLE users ADD COLUMN IF NOT EXISTS hide_notification_previews BOOLEAN NOT NULL DEFAULT FALSE;",
                "ALTER TABLE users ADD COLUMN IF NOT EXISTS silence_student_notifications_after_hours BOOLEAN NOT NULL DEFAULT FALSE;",
                "ALTER TABLE users ADD COLUMN IF NOT EXISTS account_type VARCHAR NOT NULL DEFAULT 'student';",
                "ALTER TABLE users ADD COLUMN IF NOT EXISTS access_level SMALLINT NOT NULL DEFAULT 0;",
                """
                CREATE TABLE IF NOT EXISTS faculty_profiles (
                    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
                    access_level SMALLINT NOT NULL DEFAULT 0,
                    requested_level SMALLINT NULL,
                    faculty_category VARCHAR NOT NULL DEFAULT 'teaching',
                    designation VARCHAR NULL,
                    school VARCHAR NULL,
                    department VARCHAR NULL,
                    employee_id VARCHAR UNIQUE NULL,
                    office_location VARCHAR NULL,
                    level_updated_by UUID NULL REFERENCES users(id),
                    level_updated_at TIMESTAMPTZ NULL,
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                );
                """,
                """
                CREATE TABLE IF NOT EXISTS conversations (
                    id UUID PRIMARY KEY,
                    type VARCHAR NOT NULL,
                    title TEXT NULL,
                    encrypted_dek TEXT NOT NULL DEFAULT '',
                    dek_nonce TEXT NOT NULL DEFAULT '',
                    created_by UUID NOT NULL REFERENCES users(id),
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                );
                """,
                "ALTER TABLE conversations ADD COLUMN IF NOT EXISTS dm_pair_key VARCHAR;",
                "CREATE UNIQUE INDEX IF NOT EXISTS ix_conversations_dm_pair_key ON conversations (dm_pair_key) WHERE dm_pair_key IS NOT NULL;",
                "ALTER TABLE conversations ADD COLUMN IF NOT EXISTS encrypted_dek TEXT NOT NULL DEFAULT '';",
                "ALTER TABLE conversations ADD COLUMN IF NOT EXISTS dek_nonce TEXT NOT NULL DEFAULT '';",
                "ALTER TABLE conversations DROP COLUMN IF EXISTS is_e2ee;",
                """
                CREATE TABLE IF NOT EXISTS conversation_members (
                    conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
                    user_id UUID NOT NULL REFERENCES users(id),
                    role VARCHAR NOT NULL DEFAULT 'member',
                    last_read_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    is_muted BOOLEAN NOT NULL DEFAULT FALSE,
                    PRIMARY KEY (conversation_id, user_id)
                );
                """,
                "CREATE INDEX IF NOT EXISTS ix_conversation_members_user_id ON conversation_members (user_id);",
                """
                CREATE TABLE IF NOT EXISTS messages (
                    id UUID PRIMARY KEY,
                    conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
                    sender_id UUID NOT NULL REFERENCES users(id),
                    body_ciphertext TEXT NOT NULL,
                    body_nonce TEXT NOT NULL,
                    reply_to_id UUID NULL REFERENCES messages(id),
                    delivered_at TIMESTAMPTZ NULL,
                    deleted_for_everyone_at TIMESTAMPTZ NULL,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                );
                """,
                "CREATE INDEX IF NOT EXISTS idx_messages_conv_created ON messages (conversation_id, created_at DESC);",
                "ALTER TABLE messages ADD COLUMN IF NOT EXISTS delivered_at TIMESTAMPTZ NULL;",
                "ALTER TABLE messages ADD COLUMN IF NOT EXISTS deleted_for_everyone_at TIMESTAMPTZ NULL;",
                """
                DO $$
                BEGIN
                    IF EXISTS (
                        SELECT 1 FROM information_schema.columns
                        WHERE table_name = 'messages' AND column_name = 'deleted_at'
                    ) THEN
                        UPDATE messages
                        SET deleted_for_everyone_at = COALESCE(deleted_for_everyone_at, deleted_at)
                        WHERE deleted_at IS NOT NULL;
                    END IF;
                END $$;
                """,
                "UPDATE messages SET body_nonce = '' WHERE body_nonce IS NULL;",
                "ALTER TABLE messages ALTER COLUMN body_nonce SET NOT NULL;",
                "ALTER TABLE messages DROP COLUMN IF EXISTS is_e2ee;",
                "ALTER TABLE messages DROP COLUMN IF EXISTS wrapped_msg_key;",
                "ALTER TABLE messages DROP COLUMN IF EXISTS key_nonce;",
                "ALTER TABLE messages DROP COLUMN IF EXISTS franking_tag;",
                "ALTER TABLE messages DROP COLUMN IF EXISTS attachments;",
                "ALTER TABLE messages DROP COLUMN IF EXISTS deleted_at;",
                "ALTER TABLE messages DROP COLUMN IF EXISTS deleted_by;",
                """
                CREATE TABLE IF NOT EXISTS message_hidden_for (
                    message_id UUID NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
                    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    PRIMARY KEY (message_id, user_id)
                );
                """,
                """
                CREATE TABLE IF NOT EXISTS message_reactions (
                    message_id UUID NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
                    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    emoji VARCHAR(16) NOT NULL,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    PRIMARY KEY (message_id, user_id)
                );
                """,
                """
                CREATE TABLE IF NOT EXISTS user_push_tokens (
                    id UUID PRIMARY KEY,
                    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    expo_push_token TEXT UNIQUE NOT NULL,
                    platform VARCHAR NOT NULL,
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                );
                """,
                "CREATE INDEX IF NOT EXISTS ix_user_push_tokens_user_id ON user_push_tokens (user_id);",
                """
                CREATE TABLE IF NOT EXISTS message_reports (
                    id UUID PRIMARY KEY,
                    reporter_id UUID NOT NULL REFERENCES users(id),
                    reported_user_id UUID NOT NULL REFERENCES users(id),
                    conversation_id UUID NOT NULL REFERENCES conversations(id),
                    message_id UUID NOT NULL REFERENCES messages(id),
                    category VARCHAR(40) NOT NULL,
                    reason_text TEXT NOT NULL,
                    snapshot_ciphertext TEXT NOT NULL,
                    snapshot_nonce TEXT NOT NULL,
                    status VARCHAR(24) NOT NULL DEFAULT 'pending',
                    reviewed_by UUID NULL REFERENCES users(id),
                    reviewed_at TIMESTAMPTZ NULL,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    CONSTRAINT uq_message_reports_reporter_msg UNIQUE (reporter_id, message_id)
                );
                """,
                "ALTER TABLE message_reports ADD COLUMN IF NOT EXISTS conversation_id UUID NULL REFERENCES conversations(id);",
                "ALTER TABLE message_reports ADD COLUMN IF NOT EXISTS category VARCHAR(40) NOT NULL DEFAULT 'harassment_bullying';",
                "ALTER TABLE message_reports ADD COLUMN IF NOT EXISTS reason_text TEXT NOT NULL DEFAULT '';",
                "ALTER TABLE message_reports ADD COLUMN IF NOT EXISTS snapshot_ciphertext TEXT NOT NULL DEFAULT '';",
                "ALTER TABLE message_reports ADD COLUMN IF NOT EXISTS snapshot_nonce TEXT NOT NULL DEFAULT '';",
                "ALTER TABLE message_reports ADD COLUMN IF NOT EXISTS reviewed_by UUID NULL REFERENCES users(id);",
                "ALTER TABLE message_reports ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ NULL;",
                "ALTER TABLE message_reports DROP COLUMN IF EXISTS revealed_plaintext;",
                "ALTER TABLE message_reports DROP COLUMN IF EXISTS is_cryptographically_verified;",
                "ALTER TABLE message_reports DROP COLUMN IF EXISTS reason;",
                "CREATE INDEX IF NOT EXISTS idx_message_reports_reporter_created ON message_reports (reporter_id, created_at);",
                "CREATE UNIQUE INDEX IF NOT EXISTS uq_message_reports_reporter_msg ON message_reports (reporter_id, message_id);",
                """
                CREATE TABLE IF NOT EXISTS admin_audit_logs (
                    id UUID PRIMARY KEY,
                    admin_id UUID NOT NULL REFERENCES users(id),
                    action VARCHAR(64) NOT NULL,
                    target_id VARCHAR(128) NULL,
                    details TEXT NULL,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                );
                """,
                "CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_admin_created ON admin_audit_logs (admin_id, created_at);",
            ]
            for stmt in pg_statements:
                await conn.execute(text(stmt))
