from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query
from sqlalchemy import select

from app.config import load_catalog
from app.deps import SessionDep, SettingsDep, UserDep
from app.models import ORDER_STATUSES, Category, Product
from app.schemas import CategoryOut, ProductOut
from app.services import settings_store
from app.services.orders import today

router = APIRouter(prefix="/api", tags=["public"])


def product_out(p: Product) -> ProductOut:
    return ProductOut.model_validate({**{c: getattr(p, c) for c in ProductOut.model_fields if hasattr(p, c)},
                                      "category_slug": p.category.slug})


@router.get("/health")
async def health() -> dict:
    return {"ok": True}


@router.get("/config")
async def config(session: SessionDep, settings: SettingsDep) -> dict:
    cat = load_catalog(settings.catalog_path)
    flags = await settings_store.get_all(session)
    return {
        "mode": settings.app_mode,
        "shop": cat["shop"],
        "time_slots": cat["time_slots"],
        "kg_options": cat["kg_options"],
        "booking_window_days": cat["booking_window_days"],
        "constructor": {k: v for k, v in cat["constructor"].items() if not k.startswith("_")},
        "statuses": ORDER_STATUSES,
        "today": today(settings).isoformat(),
        **flags,
    }


@router.get("/me")
async def me(user: UserDep) -> dict:
    return {"id": user.id, "first_name": user.first_name, "username": user.username,
            "is_admin": user.is_admin, "via_telegram": user.via_telegram}


@router.get("/categories", response_model=list[CategoryOut])
async def categories(session: SessionDep) -> list[Category]:
    return list((await session.execute(select(Category).order_by(Category.sort))).scalars())


@router.get("/products", response_model=list[ProductOut])
async def products(session: SessionDep, category: str | None = None,
                   q: str | None = Query(default=None, max_length=60)) -> list[ProductOut]:
    stmt = select(Product).where(Product.is_deleted.is_(False)).order_by(Product.sort, Product.id)
    items = list((await session.execute(stmt)).scalars())
    if category:
        items = [p for p in items if p.category.slug == category]
    if q:
        # Поиск в Python: регистронезависимо для кириллицы на любой СУБД; каталог небольшой.
        needle = q.strip().casefold()
        items = [p for p in items if needle in f"{p.name} {p.description} {' '.join(p.tags)}".casefold()]
    return [product_out(p) for p in items]


@router.get("/products/{ident}", response_model=ProductOut)
async def product(ident: str, session: SessionDep) -> ProductOut:
    stmt = select(Product).where(Product.is_deleted.is_(False))
    stmt = stmt.where(Product.id == int(ident)) if ident.isdigit() else stmt.where(Product.slug == ident)
    p = (await session.execute(stmt)).scalar_one_or_none()
    if p is None:
        raise HTTPException(404, "Товар не найден")
    return product_out(p)
