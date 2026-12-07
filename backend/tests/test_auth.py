from __future__ import annotations

import json
import time

import pytest

from app.telegram_auth import InitDataError, sign_init_data, validate_init_data
from tests.conftest import ADMIN_ID, BOT_TOKEN, tma


def _fields(**kw: str) -> dict[str, str]:
    base = {"auth_date": str(int(time.time())), "user": json.dumps({"id": 42, "first_name": "Ира"})}
    base.update(kw)
    return base


def test_valid_init_data() -> None:
    u = validate_init_data(sign_init_data(_fields(), BOT_TOKEN), BOT_TOKEN)
    assert u.id == 42 and u.first_name == "Ира"


def test_tampered_init_data() -> None:
    data = sign_init_data(_fields(), BOT_TOKEN).replace("42", "43")
    with pytest.raises(InitDataError):
        validate_init_data(data, BOT_TOKEN)


def test_wrong_token() -> None:
    with pytest.raises(InitDataError):
        validate_init_data(sign_init_data(_fields(), BOT_TOKEN), "999:other")


def test_expired() -> None:
    data = sign_init_data(_fields(auth_date=str(int(time.time()) - 90000)), BOT_TOKEN)
    with pytest.raises(InitDataError, match="expired"):
        validate_init_data(data, BOT_TOKEN, ttl=86400)


@pytest.mark.parametrize("raw", ["", "hash=abc", "user=%7B%7D&auth_date=1", "garbage"])
def test_malformed(raw: str) -> None:
    with pytest.raises(InitDataError):
        validate_init_data(raw, BOT_TOKEN)


async def test_me_with_telegram(client) -> None:
    r = await client.get("/api/me", headers=tma(1001))
    assert r.status_code == 200
    assert r.json() == {"id": 1001, "first_name": "Тест", "username": "tester", "is_admin": False,
                        "via_telegram": True}


async def test_admin_flag(client) -> None:
    r = await client.get("/api/me", headers=tma(ADMIN_ID))
    assert r.json()["is_admin"] is True


async def test_bad_signature_rejected(client) -> None:
    r = await client.get("/api/me", headers={"Authorization": "tma auth_date=1&user=%7B%7D&hash=deadbeef"})
    assert r.status_code == 401


async def test_demo_browser_guest(client) -> None:
    r = await client.get("/api/me")
    assert r.status_code == 200
    assert r.json()["id"] == 1 and r.json()["via_telegram"] is False and r.json()["is_admin"] is False


async def test_production_requires_telegram(client, monkeypatch) -> None:
    from app.config import get_settings

    monkeypatch.setenv("APP_MODE", "production")
    get_settings.cache_clear()
    r = await client.get("/api/me")
    assert r.status_code == 401
