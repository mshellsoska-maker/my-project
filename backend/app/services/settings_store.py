from __future__ import annotations

from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Setting

DEFAULTS: dict[str, Any] = {
    # Доставка выключена, пока заказчик не подтвердит её условия.
    "delivery_enabled": False,
    "accepting_orders": True,
}


async def get_all(session: AsyncSession) -> dict[str, Any]:
    rows = (await session.execute(select(Setting))).scalars().all()
    data = dict(DEFAULTS)
    data.update({r.key: r.value for r in rows if r.key in DEFAULTS})
    return data


async def set_values(session: AsyncSession, values: dict[str, Any]) -> dict[str, Any]:
    for k, v in values.items():
        if k not in DEFAULTS or v is None:
            continue
        row = await session.get(Setting, k)
        if row is None:
            session.add(Setting(key=k, value=v))
        else:
            row.value = v
    await session.commit()
    return await get_all(session)
