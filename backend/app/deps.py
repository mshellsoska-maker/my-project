from __future__ import annotations

from dataclasses import dataclass
from datetime import timedelta
from typing import Annotated

from fastapi import Depends, Header, HTTPException, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import Settings, get_settings
from app.db import get_session
from app.models import User, utcnow
from app.telegram_auth import InitDataError, TelegramUser, validate_init_data

DEMO_USER = TelegramUser(id=1, first_name="Гость", username=None)

SessionDep = Annotated[AsyncSession, Depends(get_session)]
SettingsDep = Annotated[Settings, Depends(get_settings)]


@dataclass(frozen=True)
class CurrentUser:
    id: int
    first_name: str
    username: str | None
    is_admin: bool
    via_telegram: bool


def _resolve(authorization: str | None, settings: Settings) -> tuple[TelegramUser, bool]:
    init_data = ""
    if authorization and authorization.lower().startswith("tma "):
        init_data = authorization[4:].strip()

    if init_data and settings.bot_token:
        try:
            return validate_init_data(init_data, settings.bot_token, settings.init_data_ttl), True
        except InitDataError as e:
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Недействительные данные Telegram") from e

    if settings.is_demo and settings.demo_allow_browser:
        return DEMO_USER, False
    raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Откройте приложение через Telegram")


async def get_current_user(
    session: SessionDep,
    settings: SettingsDep,
    authorization: Annotated[str | None, Header()] = None,
) -> CurrentUser:
    tg, via_tg = _resolve(authorization, settings)
    user = await session.get(User, tg.id)
    now = utcnow()
    if user is None:
        session.add(User(id=tg.id, first_name=tg.first_name, username=tg.username, created_at=now, last_seen_at=now))
        try:
            await session.commit()
        except IntegrityError:
            # Параллельный первый запрос того же пользователя уже создал запись.
            await session.rollback()
    else:
        last = user.last_seen_at if user.last_seen_at.tzinfo else user.last_seen_at.replace(tzinfo=now.tzinfo)
        if now - last > timedelta(minutes=10) or user.username != tg.username or user.first_name != tg.first_name:
            user.last_seen_at, user.username, user.first_name = now, tg.username, tg.first_name
            await session.commit()

    is_admin = tg.id in settings.admin_id_set or (
        not via_tg and settings.is_demo and settings.demo_browser_is_admin
    )
    return CurrentUser(tg.id, tg.first_name, tg.username, is_admin, via_tg)


UserDep = Annotated[CurrentUser, Depends(get_current_user)]


async def require_admin(user: UserDep) -> CurrentUser:
    if not user.is_admin:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Недостаточно прав")
    return user


AdminDep = Annotated[CurrentUser, Depends(require_admin)]
