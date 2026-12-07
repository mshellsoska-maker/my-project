from __future__ import annotations

from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import Settings, load_catalog
from app.models import ORDER_STATUSES, Order, OrderEvent, OrderItem, Product
from app.pricing import PricingError, product_line, quote_custom_cake
from app.schemas import AdminOrderOut, OrderIn, OrderOut
from app.services import settings_store

# Разрешённые переходы статусов. Отмена возможна из любого незавершённого.
TRANSITIONS: dict[str, set[str]] = {
    "new": {"confirmed", "cancelled"},
    "confirmed": {"baking", "ready", "cancelled"},
    "baking": {"ready", "cancelled"},
    "ready": {"completed", "cancelled"},
    "completed": set(),
    "cancelled": set(),
}


def today(settings: Settings) -> date:
    return datetime.now(ZoneInfo(settings.timezone)).date()


def bad(msg: str) -> HTTPException:
    return HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, msg)


async def find_by_key(session: AsyncSession, user_id: int, key: str) -> Order | None:
    q = select(Order).where(Order.user_id == user_id, Order.idempotency_key == key)
    return (await session.execute(q)).scalar_one_or_none()


async def create_order(session: AsyncSession, user_id: int, data: OrderIn, settings: Settings) -> tuple[Order, bool]:
    """Создаёт заявку. Возвращает (заявка, создана_ли_новая). Повтор с тем же ключом — без дубля."""
    existing = await find_by_key(session, user_id, data.idempotency_key)
    if existing:
        return existing, False

    catalog = load_catalog(settings.catalog_path)
    cfg = catalog["constructor"]
    flags = await settings_store.get_all(session)
    if not flags["accepting_orders"]:
        raise bad("Приём заявок временно приостановлен")
    if data.fulfillment == "delivery" and not flags["delivery_enabled"]:
        raise bad("Доставка пока недоступна — выберите самовывоз")
    if data.time_slot not in catalog["time_slots"]:
        raise bad("Выберите интервал получения из списка")

    ids = {i.product_id for i in data.items if i.product_id is not None}
    products: dict[int, Product] = {}
    if ids:
        rows = (await session.execute(select(Product).where(Product.id.in_(ids)))).scalars().all()
        products = {p.id: p for p in rows}

    items: list[OrderItem] = []
    lead = 0
    try:
        for it in data.items:
            if it.custom is not None:
                q = quote_custom_cake(cfg, it.custom.model_dump())
                lead = max(lead, int(cfg["lead_days"]))
                items.append(OrderItem(kind="custom", title=q.title, details=q.details, unit_price=q.price,
                                       quantity=it.quantity, weight_kg=q.weight, line_total=q.price * it.quantity,
                                       options=q.options))
                continue
            p = products.get(it.product_id or -1)
            if p is None or p.is_deleted:
                raise bad("Один из товаров больше не продаётся — обновите корзину")
            if not p.is_available:
                raise bad(f"«{p.name}» сейчас нет в наличии")
            unit_price, line = product_line(p.unit, p.price, it.quantity, it.weight_kg, catalog["kg_options"])
            lead = max(lead, p.lead_days)
            items.append(OrderItem(kind="product", product_id=p.id, title=p.name, details=p.weight or "",
                                   unit_price=unit_price, quantity=it.quantity,
                                   weight_kg=it.weight_kg if p.unit == "kg" else None, line_total=line, options={}))
    except PricingError as e:
        raise bad(str(e)) from e

    t = today(settings)
    earliest = t + timedelta(days=lead)
    if data.ready_date < earliest:
        raise bad(f"Ближайшая доступная дата для этого заказа — {earliest.strftime('%d.%m.%Y')}")
    if data.ready_date > t + timedelta(days=int(catalog["booking_window_days"])):
        raise bad("Заказ можно оформить не более чем на 30 дней вперёд")

    order = Order(
        user_id=user_id, idempotency_key=data.idempotency_key, customer_name=data.customer_name,
        phone=data.phone, fulfillment=data.fulfillment, address=data.address, ready_date=data.ready_date,
        time_slot=data.time_slot, comment=data.comment, total=sum(i.line_total for i in items),
        status="new", is_demo=settings.is_demo, items=items, events=[OrderEvent(status="new")],
    )
    session.add(order)
    try:
        await session.commit()
    except IntegrityError:
        # Гонка двойного нажатия: параллельный запрос уже создал заявку с этим ключом.
        await session.rollback()
        existing = await find_by_key(session, user_id, data.idempotency_key)
        if existing:
            return existing, False
        raise
    await session.refresh(order)
    return order, True


async def change_status(session: AsyncSession, order: Order, new_status: str) -> Order:
    if new_status == order.status:
        return order
    if new_status not in TRANSITIONS.get(order.status, set()):
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            f"Нельзя перевести заявку из «{ORDER_STATUSES[order.status]}» в «{ORDER_STATUSES[new_status]}»",
        )
    order.status = new_status
    order.events.append(OrderEvent(status=new_status))
    await session.commit()
    await session.refresh(order)
    return order


def to_out(order: Order) -> OrderOut:
    return OrderOut.model_validate(
        {**_base(order), "items": order.items, "events": order.events}
    )


def to_admin_out(order: Order, username: str | None = None) -> AdminOrderOut:
    return AdminOrderOut.model_validate(
        {**_base(order), "items": order.items, "events": order.events, "user_id": order.user_id, "username": username}
    )


def _base(o: Order) -> dict:
    return {
        "id": o.id, "number": o.number, "status": o.status, "status_label": ORDER_STATUSES.get(o.status, o.status),
        "customer_name": o.customer_name, "phone": o.phone, "fulfillment": o.fulfillment, "address": o.address,
        "ready_date": o.ready_date, "time_slot": o.time_slot, "comment": o.comment, "total": o.total,
        "is_demo": o.is_demo, "created_at": o.created_at,
    }
