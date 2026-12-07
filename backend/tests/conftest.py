from __future__ import annotations

import json
import os
import time
from collections.abc import AsyncIterator
from pathlib import Path

import pytest

BOT_TOKEN = "123456:TEST-token"
ADMIN_ID = 777


@pytest.fixture(autouse=True)
def env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    # TEST_DATABASE_URL позволяет прогнать тесты на PostgreSQL (таблицы пересоздаются).
    monkeypatch.setenv("DATABASE_URL", os.environ.get("TEST_DATABASE_URL") or f"sqlite+aiosqlite:///{tmp_path}/test.db")
    monkeypatch.setenv("BOT_TOKEN", BOT_TOKEN)
    monkeypatch.setenv("ADMIN_IDS", str(ADMIN_ID))
    monkeypatch.setenv("APP_MODE", "demo")
    monkeypatch.setenv("DEMO_ALLOW_BROWSER", "true")
    monkeypatch.setenv("DEMO_BROWSER_IS_ADMIN", "false")
    monkeypatch.setenv("MEDIA_DIR", str(tmp_path / "media"))
    monkeypatch.setenv("WEBAPP_URL", "")
    monkeypatch.setenv("ADMIN_CHAT_ID", "")
    from app.config import get_settings

    get_settings.cache_clear()
    return tmp_path


@pytest.fixture
async def client(env: Path) -> AsyncIterator:
    import httpx

    from app.config import get_settings
    from app.db import sessionmaker
    from app.main import create_app
    from app.routers.orders import order_limiter
    from app.seed import seed_catalog

    settings = get_settings()
    engine = await fresh_db()
    async with sessionmaker()() as s:
        await seed_catalog(s, settings)
    order_limiter.reset()
    app = create_app()
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
        yield c
    await engine.dispose()


async def fresh_db():
    """Новая пустая схема: SQLite — новый файл, PostgreSQL — пересоздание таблиц."""
    from app.config import get_settings
    from app.db import Base, create_all, init_engine

    url = get_settings().database_url
    engine = init_engine(url)
    if not url.startswith("sqlite"):
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.drop_all)
    await create_all()
    return engine


def tma(user_id: int, first_name: str = "Тест", username: str | None = "tester", auth_date: int | None = None) -> dict:
    from app.telegram_auth import sign_init_data

    user = {"id": user_id, "first_name": first_name}
    if username:
        user["username"] = username
    fields = {"auth_date": str(auth_date or int(time.time())), "query_id": "AAE", "user": json.dumps(user)}
    return {"Authorization": "tma " + sign_init_data(fields, BOT_TOKEN)}


@pytest.fixture
def admin_headers() -> dict:
    return tma(ADMIN_ID, "Админ", "admin")


@pytest.fixture
def user_headers() -> dict:
    return tma(1001, "Покупатель", "buyer")


os.environ.setdefault("TZ", "UTC")
