from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.database import init_db
from app.routers.auth import router as auth_router
from app.routers.users import router as users_router
from chat_crypto import validate_chat_encryption_key
from chat_realtime import chat_realtime_manager, router as chat_realtime_router
from chat_routes import router as chat_router


@asynccontextmanager
async def lifespan(app: FastAPI):
    validate_chat_encryption_key()
    await init_db()
    await chat_realtime_manager.startup()
    try:
        yield
    finally:
        await chat_realtime_manager.shutdown()


app = FastAPI(
    title="College App API",
    lifespan=lifespan,
)

# CORS middleware
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_router, prefix="/auth", tags=["auth"])
app.include_router(users_router, prefix="/users", tags=["users"])
app.include_router(chat_router, prefix="/chat", tags=["chat"])
app.include_router(chat_realtime_router, tags=["chat-ws"])


@app.api_route("/", methods=["GET", "HEAD"])
def root_status():
    return {"service": "despu-connect", "status": "ok"}


@app.get("/health")
def health_check():
    return {
        "status": "ok",
        "realtime_mode": chat_realtime_manager.realtime_mode,
    }
