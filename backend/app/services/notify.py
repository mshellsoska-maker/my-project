"""Уведомления через Telegram Bot API. Без BOT_TOKEN — тихо ничего не делает."""
from __future__ import annotations

import html
import logging

import httpx

from app.config import get_settings
from app.models import ORDER_STATUSES, Order

log = logging.getLogger(__name__)


def money(v: int) -> str:
    return f"{v:,}".replace(",", " ") + " ₽"


async def send_message(chat_id: int, text: str, reply_markup: dict | None = None) -> None:
    token = get_settings().bot_token
    if not token or not chat_id:
        return
    payload: dict = {"chat_id": chat_id, "text": text, "parse_mode": "HTML", "disable_web_page_preview": True}
    if reply_markup:
        payload["reply_markup"] = reply_markup
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            r = await client.post(f"https://api.telegram.org/bot{token}/sendMessage", json=payload)
            if r.status_code != 200:
                log.warning("Telegram sendMessage %s: %s", r.status_code, r.text[:200])
    except httpx.HTTPError as e:
        log.warning("Telegram sendMessage failed: %s", e)


def order_summary(order: Order, for_admin: bool) -> str:
    e = html.escape
    demo = "🧪 <b>ДЕМО-заявка</b> — не является реальным заказом\n\n" if order.is_demo else ""
    lines = [f"{demo}<b>Заявка {order.number}</b> · {e(ORDER_STATUSES.get(order.status, order.status))}"]
    for it in order.items:
        qty = f"{it.weight_kg:g} кг" if it.weight_kg and it.kind == "product" else f"{it.quantity} шт."
        lines.append(f"• {e(it.title)} — {qty}, {money(it.line_total)}")
        if it.details and it.kind == "custom":
            lines.append(f"  <i>{e(it.details)}</i>")
    way = "Самовывоз" if order.fulfillment == "pickup" else f"Доставка: {e(order.address or '')}"
    lines += ["", f"<b>Итого:</b> {money(order.total)}",
              f"<b>Получение:</b> {order.ready_date.strftime('%d.%m.%Y')}, {e(order.time_slot)}", way]
    if for_admin:
        lines.append(f"<b>Клиент:</b> {e(order.customer_name)}, {e(order.phone)}")
    if order.comment:
        lines.append(f"<b>Комментарий:</b> {e(order.comment)}")
    return "\n".join(lines)


async def notify_new_order(order: Order) -> None:
    s = get_settings()
    if s.admin_chat_id:
        await send_message(s.admin_chat_id, "🆕 Новая заявка\n\n" + order_summary(order, for_admin=True))
    await send_message(order.user_id, "Спасибо! Мы получили вашу заявку.\n\n" + order_summary(order, for_admin=False))


async def notify_status(order: Order) -> None:
    label = ORDER_STATUSES.get(order.status, order.status)
    await send_message(order.user_id, f"Статус заявки <b>{order.number}</b>: <b>{html.escape(label)}</b>")
