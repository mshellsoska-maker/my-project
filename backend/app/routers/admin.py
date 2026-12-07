from __future__ import annotations

import re
import uuid
from collections import Counter
from datetime import UTC, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

from fastapi import APIRouter, BackgroundTasks, File, HTTPException, Query, Response, UploadFile
from sqlalchemy import func, select

from app.deps import AdminDep, SessionDep, SettingsDep
from app.models import ORDER_STATUSES, Category, Order, Product, User
from app.routers.public import product_out
from app.schemas import AdminOrderOut, ProductIn, ProductOut, ProductPatch, SettingsPatch, StatusIn
from app.services import notify, settings_store
from app.services.orders import change_status, to_admin_out, today

router = APIRouter(prefix="/api/admin", tags=["admin"])


# ---------- Заявки ----------

@router.get("/orders", response_model=list[AdminOrderOut])
async def list_orders(_: AdminDep, session: SessionDep, status: str | None = None,
                      q: str | None = Query(default=None, max_length=60),
                      limit: int = Query(default=100, ge=1, le=500)) -> list[AdminOrderOut]:
    stmt = select(Order, User.username).join(User, User.id == Order.user_id).order_by(Order.id.desc())
    if status:
        if status not in ORDER_STATUSES:
            raise HTTPException(422, "Неизвестный статус")
        stmt = stmt.where(Order.status == status)
    rows = (await session.execute(stmt.limit(limit if not q else 500))).all()
    out = [to_admin_out(o, u) for o, u in rows]
    if q:
        needle = q.strip().casefold().replace("ld-", "")
        digits = re.sub(r"\D", "", needle)
        out = [o for o in out if needle in o.customer_name.casefold() or needle in o.number.casefold()
               or (digits and digits in re.sub(r"\D", "", o.phone))][:limit]
    return out


@router.get("/orders/{order_id}", response_model=AdminOrderOut)
async def get_order(order_id: int, _: AdminDep, session: SessionDep) -> AdminOrderOut:
    order = await session.get(Order, order_id)
    if order is None:
        raise HTTPException(404, "Заявка не найдена")
    user = await session.get(User, order.user_id)
    return to_admin_out(order, user.username if user else None)


@router.patch("/orders/{order_id}/status", response_model=AdminOrderOut)
async def set_status(order_id: int, data: StatusIn, _: AdminDep, session: SessionDep,
                     background: BackgroundTasks) -> AdminOrderOut:
    order = await session.get(Order, order_id)
    if order is None:
        raise HTTPException(404, "Заявка не найдена")
    before = order.status
    order = await change_status(session, order, data.status)
    if order.status != before:
        background.add_task(notify.notify_status, order)
    user = await session.get(User, order.user_id)
    return to_admin_out(order, user.username if user else None)


# ---------- Товары ----------

@router.get("/products", response_model=list[ProductOut])
async def list_products(_: AdminDep, session: SessionDep) -> list[ProductOut]:
    stmt = select(Product).where(Product.is_deleted.is_(False)).order_by(Product.sort, Product.id)
    return [product_out(p) for p in (await session.execute(stmt)).scalars()]


async def _check_category(session: SessionDep, category_id: int) -> None:
    if await session.get(Category, category_id) is None:
        raise HTTPException(422, "Категория не найдена")


@router.post("/products", response_model=ProductOut, status_code=201)
async def create_product(data: ProductIn, _: AdminDep, session: SessionDep, settings: SettingsDep) -> ProductOut:
    await _check_category(session, data.category_id)
    max_sort = (await session.execute(select(func.max(Product.sort)))).scalar() or 0
    p = Product(**data.model_dump(), slug=f"p-{uuid.uuid4().hex[:10]}", sort=max_sort + 1,
                is_demo=settings.is_demo)
    if not p.art:
        p.art = {"kind": "cake" if data.unit == "kg" else "tart", "bg": "#F1E4D3"}
    session.add(p)
    await session.commit()
    await session.refresh(p)
    return product_out(p)


@router.patch("/products/{product_id}", response_model=ProductOut)
async def update_product(product_id: int, data: ProductPatch, _: AdminDep, session: SessionDep) -> ProductOut:
    p = await session.get(Product, product_id)
    if p is None or p.is_deleted:
        raise HTTPException(404, "Товар не найден")
    values = data.model_dump(exclude_unset=True)
    if "category_id" in values and values["category_id"] is not None:
        await _check_category(session, values["category_id"])
    for k, v in values.items():
        if v is None and k not in ("image_url", "weight"):
            continue
        setattr(p, k, v)
    await session.commit()
    await session.refresh(p)
    return product_out(p)


@router.delete("/products/{product_id}", status_code=204, response_class=Response, response_model=None)
async def delete_product(product_id: int, _: AdminDep, session: SessionDep) -> Response:
    p = await session.get(Product, product_id)
    if p is None or p.is_deleted:
        raise HTTPException(404, "Товар не найден")
    # Мягкое удаление: история заявок со ссылкой на товар сохраняется.
    p.is_deleted = True
    p.is_available = False
    await session.commit()
    return Response(status_code=204)


_MAGIC = {b"\xff\xd8\xff": ".jpg", b"\x89PNG\r\n\x1a\n": ".png", b"RIFF": ".webp"}


@router.post("/upload")
async def upload(_: AdminDep, settings: SettingsDep, file: UploadFile = File(...)) -> dict:
    data = await file.read(settings.max_upload_mb * 1024 * 1024 + 1)
    if len(data) > settings.max_upload_mb * 1024 * 1024:
        raise HTTPException(413, f"Файл больше {settings.max_upload_mb} МБ")
    ext = next((e for m, e in _MAGIC.items() if data.startswith(m)), None)
    if ext == ".webp" and data[8:12] != b"WEBP":
        ext = None
    if not ext:
        raise HTTPException(415, "Поддерживаются только JPG, PNG и WebP")
    folder = Path(settings.media_dir) / "products"
    folder.mkdir(parents=True, exist_ok=True)
    name = f"{uuid.uuid4().hex}{ext}"
    (folder / name).write_bytes(data)
    return {"url": f"/media/products/{name}"}


# ---------- Статистика и настройки ----------

def _as_utc(dt: datetime) -> datetime:
    # SQLite возвращает naive datetime — трактуем как UTC.
    return dt if dt.tzinfo else dt.replace(tzinfo=UTC)


@router.get("/stats")
async def stats(_: AdminDep, session: SessionDep, settings: SettingsDep) -> dict:
    orders = list((await session.execute(select(Order))).scalars())
    by_status = Counter(o.status for o in orders)
    paid = [o for o in orders if o.status != "cancelled"]
    revenue = sum(o.total for o in paid)
    t = today(settings)
    tz = ZoneInfo(settings.timezone)
    local_day = {o.id: _as_utc(o.created_at).astimezone(tz).date() for o in orders}
    days = [t - timedelta(days=i) for i in range(13, -1, -1)]
    per_day = Counter(local_day.values())
    top: Counter[str] = Counter()
    for o in paid:
        for it in o.items:
            top[it.title] += it.quantity
    products = list((await session.execute(select(Product).where(Product.is_deleted.is_(False)))).scalars())
    return {
        "orders_total": len(orders),
        "orders_today": per_day.get(t, 0),
        "active": sum(by_status[s] for s in ("new", "confirmed", "baking", "ready")),
        "new": by_status["new"],
        "revenue": revenue,
        "avg_check": round(revenue / len(paid)) if paid else 0,
        "by_status": {s: by_status.get(s, 0) for s in ORDER_STATUSES},
        "per_day": [{"date": d.isoformat(), "count": per_day.get(d, 0)} for d in days],
        "top_products": [{"title": k, "qty": v} for k, v in top.most_common(5)],
        "products_total": len(products),
        "products_unavailable": sum(1 for p in products if not p.is_available),
        "users_total": (await session.execute(select(func.count(User.id)))).scalar() or 0,
    }


@router.get("/settings")
async def get_settings_(_: AdminDep, session: SessionDep) -> dict:
    return await settings_store.get_all(session)


@router.patch("/settings")
async def patch_settings(data: SettingsPatch, _: AdminDep, session: SessionDep) -> dict:
    return await settings_store.set_values(session, data.model_dump(exclude_none=True))
