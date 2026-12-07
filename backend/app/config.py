"""Настройки приложения. Все секреты — только из переменных окружения."""
from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path
from typing import Any

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT_DIR = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    # Режим: demo — без реальных заказов; production — рабочая система.
    app_mode: str = Field(default="demo", pattern="^(demo|production)$")

    database_url: str = "sqlite+aiosqlite:///./ladushkoff.db"

    bot_token: str = ""
    # Публичный HTTPS-адрес Mini App (нужен боту для кнопки WebApp).
    webapp_url: str = ""
    # Telegram ID администраторов через запятую.
    admin_ids: str = ""
    # Чат (или ID администратора), куда бот присылает новые заявки и вопросы.
    admin_chat_id: int | None = None

    # Срок жизни initData, секунды.
    init_data_ttl: int = 86400

    # DEMO: разрешить вход без Telegram (браузер) под демо-пользователем.
    demo_allow_browser: bool = True
    # DEMO: демо-пользователь в браузере получает права администратора (только для показа заказчику!).
    demo_browser_is_admin: bool = True

    cors_origins: str = ""
    media_dir: str = "./media"
    max_upload_mb: int = 3

    rate_limit_per_minute: int = 120
    order_rate_limit_per_minute: int = 5

    catalog_path: str = str(ROOT_DIR / "shared" / "catalog.json")
    timezone: str = "Europe/Moscow"

    @field_validator("admin_chat_id", mode="before")
    @classmethod
    def _empty_chat(cls, v: Any) -> Any:
        return None if v in ("", None) else v

    @property
    def is_demo(self) -> bool:
        return self.app_mode == "demo"

    @property
    def admin_id_set(self) -> set[int]:
        return {int(x) for x in self.admin_ids.replace(" ", "").split(",") if x.strip().lstrip("-").isdigit()}

    @property
    def cors_list(self) -> list[str]:
        return [x.strip() for x in self.cors_origins.split(",") if x.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()


@lru_cache
def load_catalog(path: str | None = None) -> dict[str, Any]:
    p = Path(path or get_settings().catalog_path)
    return json.loads(p.read_text(encoding="utf-8"))
