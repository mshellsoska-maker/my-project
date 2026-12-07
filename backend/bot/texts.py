"""Тексты и форматирование бота. Отделены от хендлеров для тестируемости."""
from __future__ import annotations

import html
from collections.abc import Sequence

from app.config import load_catalog
from app.models import ORDER_STATUSES, Order

STATUS_ICONS = {"new": "🕐", "confirmed": "✅", "baking": "👩‍🍳", "ready": "🎂", "completed": "🤍", "cancelled": "✖️"}

DEMO_NOTE = (
    "<i>Это демонстрационный концепт приложения. Он не является официальным сервисом кондитерской "
    "«Ладушкоff»: ассортимент и цены демонстрационные, реальные заказы не принимаются.</i>"
)


def welcome(first_name: str, is_demo: bool) -> str:
    name = html.escape(first_name) if first_name else "друзья"
    shop = load_catalog()["shop"]
    text = (
        f"Здравствуйте, {name}! 🤎\n\n"
        f"<b>{html.escape(shop['name'])}</b> — {html.escape(shop['tagline'].lower())}.\n"
        "Торты, десерты и свежая выпечка.\n\n"
        "В приложении можно посмотреть каталог, собрать торт в конструкторе, выбрать дату получения "
        "и следить за статусом заявки."
    )
    return f"{text}\n\n{DEMO_NOTE}" if is_demo else text


def faq() -> list[tuple[str, str]]:
    shop = load_catalog()["shop"]
    cfg = load_catalog()["constructor"]
    address = f"{shop['city']}, {shop['address']} ({shop['district']})"
    return [
        ("Как оформить заказ?",
         "Откройте приложение кнопкой «Открыть приложение», добавьте товары в корзину или соберите торт "
         "в конструкторе, выберите дату и время получения и отправьте заявку. Статус придёт сюда, в чат."),
        ("За сколько дней заказывать торт?",
         f"В демо-версии: торты из каталога — минимум за 2 дня, торт по индивидуальному дизайну — "
         f"за {cfg['lead_days']} дня. Пирожные, десерты и выпечку можно забрать в день заказа. "
         "<i>Реальные сроки уточняются у кондитерской.</i>"),
        ("Есть ли доставка?",
         "Сейчас доступен самовывоз. Условия доставки уточняются — после согласования её можно "
         "включить в приложении."),
        ("Как оплатить заказ?",
         "В демо-версии оплата не принимается. Способ оплаты (при получении или онлайн) настраивается "
         "по согласованию с кондитерской."),
        ("Где находится кондитерская?",
         f"📍 {html.escape(address)}\n<a href=\"{shop['map_url']}\">Открыть на карте</a>"),
        ("Можно ли изменить или отменить заявку?",
         "Пока заявка в статусе «Новая», её можно отменить в разделе «Заказы» приложения. "
         "Если заявку уже взяли в работу — напишите администратору через кнопку «Связаться с администратором»."),
    ]


def format_orders(orders: Sequence[Order]) -> str:
    if not orders:
        return "У вас пока нет заявок. Откройте приложение, чтобы оформить первую 🤎"
    lines = ["<b>Ваши заявки</b>\n"]
    for o in orders:
        icon = STATUS_ICONS.get(o.status, "•")
        total = f"{o.total:,}".replace(",", " ")
        demo = " · демо" if o.is_demo else ""
        lines.append(
            f"{icon} <b>{o.number}</b> — {html.escape(ORDER_STATUSES.get(o.status, o.status))}{demo}\n"
            f"    Получение: {o.ready_date.strftime('%d.%m.%Y')}, {html.escape(o.time_slot)} · {total} ₽"
        )
    return "\n".join(lines)


def support_header(user_id: int, first_name: str, username: str | None) -> str:
    who = html.escape(first_name or "Без имени")
    if username:
        who += f" (@{html.escape(username)})"
    return (
        f"✉️ <b>Сообщение от клиента</b>\n{who}, id <code>{user_id}</code>\n\n"
        "Ответьте реплаем на это сообщение — бот перешлёт ответ клиенту."
    )
