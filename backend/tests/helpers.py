from __future__ import annotations

import uuid
from datetime import timedelta

from app.config import get_settings
from app.services.orders import today


def day(offset: int) -> str:
    return (today(get_settings()) + timedelta(days=offset)).isoformat()


async def product_id(client, slug: str) -> int:
    r = await client.get(f"/api/products/{slug}")
    assert r.status_code == 200, r.text
    return r.json()["id"]


def order_payload(items: list[dict], **kw) -> dict:
    data = {
        "idempotency_key": uuid.uuid4().hex,
        "customer_name": "Ирина",
        "phone": "+7 999 123-45-67",
        "fulfillment": "pickup",
        "ready_date": day(3),
        "time_slot": "12:00–14:00",
        "comment": "Без орехов, пожалуйста",
        "items": items,
    }
    data.update(kw)
    return data
