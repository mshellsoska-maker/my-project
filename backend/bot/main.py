"""Telegram-бот «Ладушкоff». Запуск: python -m bot.main"""
from __future__ import annotations

import asyncio
import logging

from aiogram import Bot, Dispatcher, F, Router
from aiogram.client.default import DefaultBotProperties
from aiogram.enums import ParseMode
from aiogram.filters import Command, CommandStart, StateFilter
from aiogram.fsm.context import FSMContext
from aiogram.fsm.state import State, StatesGroup
from aiogram.fsm.storage.memory import MemoryStorage
from aiogram.types import (
    BotCommand,
    CallbackQuery,
    InlineKeyboardButton,
    InlineKeyboardMarkup,
    MenuButtonWebApp,
    Message,
    WebAppInfo,
)
from sqlalchemy import select

from app.config import get_settings
from app.db import create_all, init_engine, sessionmaker
from app.models import Order, SupportMessage
from app.ratelimit import RateLimiter
from bot import texts

log = logging.getLogger("bot")
router = Router()
support_limiter = RateLimiter(limit=3, window=60)


class Support(StatesGroup):
    waiting = State()


def webapp_url(path: str = "") -> str | None:
    url = get_settings().webapp_url.rstrip("/")
    if not url.startswith("https://"):
        return None  # Telegram принимает Mini App только по HTTPS
    return f"{url}/{path}" if path else url


def main_keyboard(is_admin: bool = False) -> InlineKeyboardMarkup:
    rows: list[list[InlineKeyboardButton]] = []
    url = webapp_url()
    if url:
        rows.append([InlineKeyboardButton(text="🎂 Открыть приложение", web_app=WebAppInfo(url=url))])
    rows += [
        [InlineKeyboardButton(text="📦 Мои заявки", callback_data="orders"),
         InlineKeyboardButton(text="❓ Вопросы", callback_data="faq")],
        [InlineKeyboardButton(text="💬 Связаться с администратором", callback_data="support")],
    ]
    admin_url = webapp_url("#/admin")
    if is_admin and admin_url:
        rows.append([InlineKeyboardButton(text="⚙️ Админ-панель", web_app=WebAppInfo(url=admin_url))])
    return InlineKeyboardMarkup(inline_keyboard=rows)


def faq_keyboard() -> InlineKeyboardMarkup:
    rows = [[InlineKeyboardButton(text=q, callback_data=f"faq:{i}")] for i, (q, _) in enumerate(texts.faq())]
    rows.append([InlineKeyboardButton(text="← В меню", callback_data="menu")])
    return InlineKeyboardMarkup(inline_keyboard=rows)


def back_keyboard(to: str = "menu") -> InlineKeyboardMarkup:
    label = "← Все вопросы" if to == "faq" else "← В меню"
    return InlineKeyboardMarkup(inline_keyboard=[[InlineKeyboardButton(text=label, callback_data=to)]])


def is_admin(user_id: int) -> bool:
    return user_id in get_settings().admin_id_set


@router.message(CommandStart())
@router.message(Command("menu"))
async def start(message: Message, state: FSMContext) -> None:
    await state.clear()
    user = message.from_user
    assert user is not None
    await message.answer(texts.welcome(user.first_name, get_settings().is_demo),
                         reply_markup=main_keyboard(is_admin(user.id)))


@router.callback_query(F.data == "menu")
async def menu_cb(cb: CallbackQuery, state: FSMContext) -> None:
    await state.clear()
    if isinstance(cb.message, Message):
        await cb.message.edit_text(texts.welcome(cb.from_user.first_name, get_settings().is_demo),
                                   reply_markup=main_keyboard(is_admin(cb.from_user.id)))
    await cb.answer()


async def load_orders(user_id: int) -> list[Order]:
    async with sessionmaker()() as s:
        q = select(Order).where(Order.user_id == user_id).order_by(Order.id.desc()).limit(5)
        return list((await s.execute(q)).scalars())


@router.message(Command("status"))
async def status_cmd(message: Message) -> None:
    assert message.from_user is not None
    await message.answer(texts.format_orders(await load_orders(message.from_user.id)), reply_markup=back_keyboard())


@router.callback_query(F.data == "orders")
async def orders_cb(cb: CallbackQuery) -> None:
    text = texts.format_orders(await load_orders(cb.from_user.id))
    rows = []
    url = webapp_url("#/orders")
    if url:
        rows.append([InlineKeyboardButton(text="Открыть в приложении", web_app=WebAppInfo(url=url))])
    rows.append([InlineKeyboardButton(text="← В меню", callback_data="menu")])
    if isinstance(cb.message, Message):
        await cb.message.edit_text(text, reply_markup=InlineKeyboardMarkup(inline_keyboard=rows))
    await cb.answer()


@router.message(Command("faq"))
async def faq_cmd(message: Message) -> None:
    await message.answer("<b>Частые вопросы</b>", reply_markup=faq_keyboard())


@router.callback_query(F.data == "faq")
async def faq_cb(cb: CallbackQuery) -> None:
    if isinstance(cb.message, Message):
        await cb.message.edit_text("<b>Частые вопросы</b>", reply_markup=faq_keyboard())
    await cb.answer()


@router.callback_query(F.data.startswith("faq:"))
async def faq_item(cb: CallbackQuery) -> None:
    items = texts.faq()
    try:
        q, a = items[int((cb.data or "").split(":", 1)[1])]
    except (ValueError, IndexError):
        await cb.answer("Вопрос не найден")
        return
    if isinstance(cb.message, Message):
        await cb.message.edit_text(f"<b>{q}</b>\n\n{a}", reply_markup=back_keyboard("faq"),
                                   disable_web_page_preview=True)
    await cb.answer()


@router.callback_query(F.data == "support")
@router.message(Command("support"))
async def support_start(event: CallbackQuery | Message, state: FSMContext) -> None:
    await state.set_state(Support.waiting)
    text = "Напишите ваш вопрос одним сообщением — мы передадим его администратору."
    kb = InlineKeyboardMarkup(inline_keyboard=[[InlineKeyboardButton(text="Отмена", callback_data="menu")]])
    if isinstance(event, CallbackQuery):
        if isinstance(event.message, Message):
            await event.message.answer(text, reply_markup=kb)
        await event.answer()
    else:
        await event.answer(text, reply_markup=kb)


@router.message(StateFilter(Support.waiting), F.chat.type == "private")
async def support_message(message: Message, state: FSMContext, bot: Bot) -> None:
    user = message.from_user
    assert user is not None
    settings = get_settings()
    if not support_limiter.hit(str(user.id)):
        await message.answer("Слишком много сообщений подряд. Подождите минуту, пожалуйста.")
        return
    await state.clear()
    if not settings.admin_chat_id:
        await message.answer("В демо-режиме администратор не подключён — сообщение не отправлено.",
                             reply_markup=back_keyboard())
        return
    header = await bot.send_message(settings.admin_chat_id, texts.support_header(user.id, user.first_name,
                                                                                 user.username))
    copied = await message.copy_to(settings.admin_chat_id)
    async with sessionmaker()() as s:
        for mid in (header.message_id, copied.message_id):
            s.add(SupportMessage(admin_chat_id=settings.admin_chat_id, admin_message_id=mid, user_id=user.id))
        await s.commit()
    await message.answer("Спасибо! Передали администратору — ответ придёт в этот чат.", reply_markup=back_keyboard())


def _from_admin_chat(message: Message) -> bool:
    chat_id = get_settings().admin_chat_id
    return bool(chat_id) and message.chat.id == chat_id and message.reply_to_message is not None


@router.message(_from_admin_chat)
async def admin_reply(message: Message, bot: Bot) -> None:
    assert message.reply_to_message is not None
    async with sessionmaker()() as s:
        q = select(SupportMessage).where(SupportMessage.admin_chat_id == message.chat.id,
                                         SupportMessage.admin_message_id == message.reply_to_message.message_id)
        link = (await s.execute(q)).scalars().first()
    if link is None:
        return
    await bot.send_message(link.user_id, "💬 <b>Ответ администратора:</b>")
    await message.copy_to(link.user_id)
    await message.reply("Ответ отправлен клиенту ✅")


@router.message(Command("admin"))
async def admin_cmd(message: Message) -> None:
    assert message.from_user is not None
    url = webapp_url("#/admin")
    if not is_admin(message.from_user.id):
        await message.answer("Команда доступна только администраторам.")
    elif not url:
        await message.answer("WEBAPP_URL не настроен (нужен HTTPS-адрес).")
    else:
        kb = InlineKeyboardMarkup(inline_keyboard=[[InlineKeyboardButton(text="⚙️ Открыть админ-панель",
                                                                         web_app=WebAppInfo(url=url))]])
        await message.answer("Админ-панель:", reply_markup=kb)


@router.message(F.chat.type == "private")
async def fallback(message: Message) -> None:
    assert message.from_user is not None
    await message.answer("Выберите действие в меню 👇", reply_markup=main_keyboard(is_admin(message.from_user.id)))


async def on_startup(bot: Bot) -> None:
    await bot.set_my_commands([
        BotCommand(command="start", description="Главное меню"),
        BotCommand(command="status", description="Статус моих заявок"),
        BotCommand(command="faq", description="Частые вопросы"),
        BotCommand(command="support", description="Связаться с администратором"),
    ])
    url = webapp_url()
    if url:
        await bot.set_chat_menu_button(menu_button=MenuButtonWebApp(text="Заказать", web_app=WebAppInfo(url=url)))


async def main() -> None:
    logging.basicConfig(level=logging.INFO)
    settings = get_settings()
    if not settings.bot_token:
        raise SystemExit("BOT_TOKEN не задан — бот не может быть запущен")
    init_engine(settings.database_url)
    await create_all()
    bot = Bot(settings.bot_token, default=DefaultBotProperties(parse_mode=ParseMode.HTML))
    dp = Dispatcher(storage=MemoryStorage())
    dp.include_router(router)
    dp.startup.register(on_startup)
    await dp.start_polling(bot, allowed_updates=dp.resolve_used_update_types())


if __name__ == "__main__":
    asyncio.run(main())
