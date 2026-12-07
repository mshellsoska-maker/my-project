"""Хендлеры бота: апдейты подаются в Dispatcher, запросы к Bot API перехватываются фейковой сессией."""
from __future__ import annotations

from datetime import UTC, date, datetime
from typing import Any

import pytest
from aiogram import Bot, Dispatcher
from aiogram.client.session.base import BaseSession
from aiogram.fsm.storage.memory import MemoryStorage
from aiogram.methods import AnswerCallbackQuery, CopyMessage, EditMessageText, SendMessage, TelegramMethod
from aiogram.types import CallbackQuery, Chat, Message, MessageId, Update, User

from bot.main import router

USER = User(id=1001, is_bot=False, first_name="Аня", username="anya")
ADMIN_CHAT = 555


class FakeSession(BaseSession):
    def __init__(self) -> None:
        super().__init__()
        self.calls: list[TelegramMethod[Any]] = []
        self._mid = 500

    async def make_request(self, bot: Bot, method: TelegramMethod[Any], timeout: int | None = None) -> Any:  # noqa: ASYNC109 — сигнатура aiogram
        self.calls.append(method)
        self._mid += 1
        if isinstance(method, SendMessage):
            return Message(message_id=self._mid, date=datetime.now(UTC), text=method.text,
                           chat=Chat(id=int(method.chat_id), type="private"))
        if isinstance(method, CopyMessage):
            return MessageId(message_id=self._mid)
        return True

    async def close(self) -> None:
        pass

    async def stream_content(self, *a: Any, **kw: Any):  # type: ignore[override]
        raise NotImplementedError
        yield b""


_dp: Dispatcher | None = None


def dispatcher() -> Dispatcher:
    global _dp
    if _dp is None:
        _dp = Dispatcher(storage=MemoryStorage())
        _dp.include_router(router)
    return _dp


def msg(text: str, chat_id: int = USER.id, user: User = USER, reply_to: int | None = None, mid: int = 1) -> Update:
    reply = (Message(message_id=reply_to, date=datetime.now(UTC), chat=Chat(id=chat_id, type="private"))
             if reply_to else None)
    return Update(update_id=mid, message=Message(message_id=mid, date=datetime.now(UTC), text=text, from_user=user,
                                                 chat=Chat(id=chat_id, type="private"), reply_to_message=reply))


def cb(data: str, uid: int = 9) -> Update:
    m = Message(message_id=50, date=datetime.now(UTC), chat=Chat(id=USER.id, type="private"), text="меню")
    return Update(update_id=uid, callback_query=CallbackQuery(id=str(uid), from_user=USER, chat_instance="x",
                                                              data=data, message=m))


@pytest.fixture
async def bot(env, monkeypatch):
    from app.config import get_settings
    from tests.conftest import fresh_db

    monkeypatch.setenv("ADMIN_CHAT_ID", str(ADMIN_CHAT))
    monkeypatch.setenv("WEBAPP_URL", "https://app.example")
    get_settings.cache_clear()
    engine = await fresh_db()
    session = FakeSession()
    b = Bot("42:TEST-token", session=session)
    yield b, session
    await engine.dispose()


async def test_start_shows_menu(bot) -> None:
    b, s = bot
    await dispatcher().feed_update(b, msg("/start"))
    sent = [c for c in s.calls if isinstance(c, SendMessage)]
    assert len(sent) == 1 and "Ладушкоff" in sent[0].text and "демонстрационный концепт" in sent[0].text
    buttons = [btn for row in sent[0].reply_markup.inline_keyboard for btn in row]
    assert buttons[0].web_app.url == "https://app.example"
    assert {btn.callback_data for btn in buttons} >= {"orders", "faq", "support"}


async def test_faq_flow(bot) -> None:
    b, s = bot
    await dispatcher().feed_update(b, cb("faq", 10))
    await dispatcher().feed_update(b, cb("faq:1", 11))
    edits = [c for c in s.calls if isinstance(c, EditMessageText)]
    assert "Частые вопросы" in edits[0].text and "За сколько дней" in edits[1].text
    assert any(isinstance(c, AnswerCallbackQuery) for c in s.calls)


async def test_status_lists_orders(bot) -> None:
    from app.db import sessionmaker
    from app.models import Order
    from app.models import User as DbUser

    async with sessionmaker()() as sess:
        sess.add(DbUser(id=USER.id, first_name="Аня"))
        await sess.flush()
        sess.add(Order(user_id=USER.id, idempotency_key="k-1", customer_name="Аня", phone="+79990000000",
                       fulfillment="pickup", ready_date=date(2026, 12, 10), time_slot="12:00–14:00", total=1500,
                       status="baking", is_demo=True))
        await sess.commit()
    b, s = bot
    await dispatcher().feed_update(b, msg("/status", mid=20))
    text = [c for c in s.calls if isinstance(c, SendMessage)][-1].text
    assert "LD-1001" in text and "Готовится" in text


async def test_support_relay_both_ways(bot) -> None:
    from sqlalchemy import select

    from app.db import sessionmaker
    from app.models import SupportMessage

    b, s = bot
    await dispatcher().feed_update(b, cb("support", 30))
    await dispatcher().feed_update(b, msg("Можно торт без сахара?", mid=31))
    to_admin = [c for c in s.calls if getattr(c, "chat_id", None) == ADMIN_CHAT]
    assert isinstance(to_admin[0], SendMessage) and "id <code>1001</code>" in to_admin[0].text
    assert isinstance(to_admin[1], CopyMessage) and to_admin[1].from_chat_id == USER.id
    async with sessionmaker()() as sess:
        links = list((await sess.execute(select(SupportMessage))).scalars())
    assert len(links) == 2 and all(lnk.user_id == USER.id for lnk in links)

    s.calls.clear()
    admin = User(id=777, is_bot=False, first_name="Админ")
    await dispatcher().feed_update(b, msg("Да, можно", chat_id=ADMIN_CHAT, user=admin,
                                          reply_to=links[0].admin_message_id, mid=32))
    to_user = [c for c in s.calls if getattr(c, "chat_id", None) == USER.id]
    assert isinstance(to_user[0], SendMessage) and "Ответ администратора" in to_user[0].text
    assert isinstance(to_user[1], CopyMessage) and to_user[1].from_chat_id == ADMIN_CHAT


async def test_unknown_text_shows_menu(bot) -> None:
    b, s = bot
    await dispatcher().feed_update(b, msg("привет", mid=40))
    assert "Выберите действие" in [c for c in s.calls if isinstance(c, SendMessage)][-1].text
