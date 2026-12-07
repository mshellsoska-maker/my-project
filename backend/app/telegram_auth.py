"""Проверка Telegram WebApp initData на сервере.

https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
"""
from __future__ import annotations

import hashlib
import hmac
import json
import time
from dataclasses import dataclass
from urllib.parse import parse_qsl


class InitDataError(ValueError):
    pass


@dataclass(frozen=True)
class TelegramUser:
    id: int
    first_name: str = ""
    username: str | None = None


def validate_init_data(init_data: str, bot_token: str, ttl: int = 86400, now: float | None = None) -> TelegramUser:
    if not init_data or not bot_token:
        raise InitDataError("empty init data or token")
    try:
        pairs = parse_qsl(init_data, keep_blank_values=True, strict_parsing=True)
    except ValueError as e:
        raise InitDataError("malformed init data") from e
    data = dict(pairs)
    received_hash = data.pop("hash", None)
    if not received_hash:
        raise InitDataError("hash missing")
    # Поле signature (если есть) участвует в data-check-string наравне с остальными.
    check_string = "\n".join(f"{k}={v}" for k, v in sorted(data.items()))
    secret = hmac.new(b"WebAppData", bot_token.encode(), hashlib.sha256).digest()
    calculated = hmac.new(secret, check_string.encode(), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(calculated, received_hash):
        raise InitDataError("bad hash")
    try:
        auth_date = int(data.get("auth_date", "0"))
    except ValueError as e:
        raise InitDataError("bad auth_date") from e
    current = now if now is not None else time.time()
    if ttl and current - auth_date > ttl:
        raise InitDataError("init data expired")
    try:
        user = json.loads(data.get("user", "{}"))
        uid = int(user["id"])
    except (ValueError, KeyError, TypeError) as e:
        raise InitDataError("user missing") from e
    return TelegramUser(id=uid, first_name=str(user.get("first_name", ""))[:128], username=user.get("username"))


def sign_init_data(fields: dict[str, str], bot_token: str) -> str:
    """Формирует корректную initData (для тестов и локальной отладки)."""
    from urllib.parse import urlencode

    check_string = "\n".join(f"{k}={v}" for k, v in sorted(fields.items()))
    secret = hmac.new(b"WebAppData", bot_token.encode(), hashlib.sha256).digest()
    h = hmac.new(secret, check_string.encode(), hashlib.sha256).hexdigest()
    return urlencode({**fields, "hash": h})
