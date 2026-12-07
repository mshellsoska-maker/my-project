"""Заполнение БД демонстрационными данными из shared/catalog.json."""
from __future__ import annotations

import asyncio
import random
from datetime import UTC, datetime, time, timedelta

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import Settings, get_settings, load_catalog
from app.db import create_all, sessionmaker
from app.models import Category, Order, OrderEvent, OrderItem, Product, User
from app.pricing import round10
from app.services.orders import today

DEMO_CUSTOMER_ID = 1


async def seed_catalog(session: AsyncSession, settings: Settings) -> bool:
    if (await session.execute(select(func.count(Category.id)))).scalar():
        return False
    cat = load_catalog(settings.catalog_path)
    cats: dict[str, Category] = {}
    for c in cat["categories"]:
        cats[c["slug"]] = Category(slug=c["slug"], name=c["name"], sort=c["sort"])
        session.add(cats[c["slug"]])
    await session.flush()
    for i, p in enumerate(cat["products"]):
        session.add(Product(
            slug=p["slug"], category_id=cats[p["category"]].id, name=p["name"], description=p["description"],
            composition=p.get("composition", ""), unit=p["unit"], price=p["price"], weight=p.get("weight"),
            lead_days=p["lead_days"], tags=p.get("tags", []), art=p.get("art", {}), is_demo=True, sort=i,
        ))
    await session.commit()
    return True


async def seed_demo_orders(session: AsyncSession, settings: Settings, count: int = 14) -> int:
    """Демо-заявки для наглядной статистики в админ-панели (только режим DEMO)."""
    if (await session.execute(select(func.count(Order.id)))).scalar():
        return 0
    if await session.get(User, DEMO_CUSTOMER_ID) is None:
        session.add(User(id=DEMO_CUSTOMER_ID, first_name="Гость"))
    products = list((await session.execute(select(Product))).scalars())
    rnd = random.Random(42)
    names = ["Анна (демо)", "Мария (демо)", "Игорь (демо)", "Ольга (демо)", "Дмитрий (демо)", "Екатерина (демо)"]
    statuses = ["completed"] * 5 + ["ready", "baking", "confirmed", "new", "new", "cancelled"]
    t = today(settings)
    for n in range(count):
        created_day = t - timedelta(days=rnd.randint(0, 12))
        created = datetime.combine(created_day, time(rnd.randint(7, 17), rnd.randint(0, 59)), tzinfo=UTC)
        st = statuses[n % len(statuses)]
        items = []
        for p in rnd.sample(products, rnd.randint(1, 3)):
            if p.unit == "kg":
                w = rnd.choice([1.5, 2, 2.5])
                up = round10(p.price * w)
                items.append(OrderItem(kind="product", product_id=p.id, title=p.name, unit_price=up,
                                       quantity=1, weight_kg=w, line_total=up, details=""))
            else:
                q = rnd.randint(1, 4)
                items.append(OrderItem(kind="product", product_id=p.id, title=p.name, unit_price=p.price,
                                       quantity=q, line_total=p.price * q, details=p.weight or ""))
        flow = ["new", "confirmed", "baking", "ready", "completed"]
        chain = ["new", "cancelled"] if st == "cancelled" else flow[: flow.index(st) + 1]
        session.add(Order(
            user_id=DEMO_CUSTOMER_ID, idempotency_key=f"seed-{n:04d}", customer_name=names[n % len(names)],
            phone=f"+7 900 000-00-{n:02d}", fulfillment="pickup", ready_date=created_day + timedelta(days=2),
            time_slot="12:00–14:00", comment="Демонстрационная заявка", total=sum(i.line_total for i in items),
            status=st, is_demo=True, created_at=created, items=items,
            events=[OrderEvent(status=s, created_at=created + timedelta(hours=k * 3)) for k, s in enumerate(chain)],
        ))
    await session.commit()
    return count


async def run(with_orders: bool | None = None) -> None:
    settings = get_settings()
    await create_all()
    async with sessionmaker()() as session:
        await seed_catalog(session, settings)
        if with_orders if with_orders is not None else settings.is_demo:
            await seed_demo_orders(session, settings)


if __name__ == "__main__":
    asyncio.run(run())
