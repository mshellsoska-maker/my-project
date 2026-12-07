from __future__ import annotations

import asyncio

from tests.conftest import tma
from tests.helpers import day, order_payload, product_id

CUSTOM = {"size": "s15", "sponge": "chocolate", "filling": "cherry", "coating": "chocolate",
          "decor": ["berries"], "inscription": "Маме"}


async def test_catalog(client) -> None:
    cats = (await client.get("/api/categories")).json()
    assert [c["slug"] for c in cats] == ["cakes", "pastry", "desserts", "bakery"]
    products = (await client.get("/api/products")).json()
    assert len(products) == 17 and all(p["is_demo"] for p in products)
    cakes = (await client.get("/api/products", params={"category": "cakes"})).json()
    assert {p["category_slug"] for p in cakes} == {"cakes"}


async def test_search_cyrillic_case_insensitive(client) -> None:
    r = (await client.get("/api/products", params={"q": "ЭКЛЕР"})).json()
    assert {p["slug"] for p in r} == {"eclair-vanilla", "eclair-chocolate"}
    assert (await client.get("/api/products", params={"q": "несуществующее"})).json() == []


async def test_config(client) -> None:
    cfg = (await client.get("/api/config")).json()
    assert cfg["mode"] == "demo" and cfg["delivery_enabled"] is False
    assert cfg["shop"]["address"].startswith("ул. Авиаконструктора Миля")
    assert "base_per_kg" in cfg["constructor"] and "_comment" not in cfg["constructor"]


async def test_create_order_recalculates_prices(client, user_headers) -> None:
    medovik = await product_id(client, "medovik")
    eclair = await product_id(client, "eclair-vanilla")
    payload = order_payload([
        {"product_id": medovik, "quantity": 1, "weight_kg": 1.5},
        {"product_id": eclair, "quantity": 3},
        {"custom": CUSTOM},
    ], total=1)  # лишнее поле «total» с клиента игнорируется
    r = await client.post("/api/orders", json=payload, headers=user_headers)
    assert r.status_code == 201, r.text
    o = r.json()
    assert o["total"] == 3150 + 190 * 3 + 4630
    assert o["status"] == "new" and o["number"].startswith("LD-") and o["is_demo"] is True
    assert o["items"][2]["kind"] == "custom" and "Маме" in o["items"][2]["details"]
    assert [e["status"] for e in o["events"]] == ["new"]


async def test_idempotency_no_duplicates(client, user_headers) -> None:
    eclair = await product_id(client, "eclair-vanilla")
    payload = order_payload([{"product_id": eclair, "quantity": 1}], ready_date=day(0))
    r1 = await client.post("/api/orders", json=payload, headers=user_headers)
    r2 = await client.post("/api/orders", json=payload, headers=user_headers)
    assert r1.status_code == 201 and r2.status_code == 200
    assert r1.json()["id"] == r2.json()["id"]
    assert len((await client.get("/api/orders", headers=user_headers)).json()) == 1


async def test_parallel_double_submit(client, user_headers) -> None:
    eclair = await product_id(client, "eclair-vanilla")
    payload = order_payload([{"product_id": eclair, "quantity": 1}], ready_date=day(1))
    rs = await asyncio.gather(*[client.post("/api/orders", json=payload, headers=user_headers) for _ in range(3)])
    assert {r.json()["id"] for r in rs} == {rs[0].json()["id"]}
    assert len((await client.get("/api/orders", headers=user_headers)).json()) == 1


async def test_lead_time(client, user_headers) -> None:
    medovik = await product_id(client, "medovik")
    r = await client.post("/api/orders", headers=user_headers,
                          json=order_payload([{"product_id": medovik, "weight_kg": 2}], ready_date=day(1)))
    assert r.status_code == 422 and "Ближайшая доступная дата" in r.json()["detail"]
    r = await client.post("/api/orders", headers=user_headers,
                          json=order_payload([{"custom": CUSTOM}], ready_date=day(2)))
    assert r.status_code == 422
    r = await client.post("/api/orders", headers=user_headers,
                          json=order_payload([{"custom": CUSTOM}], ready_date=day(31)))
    assert r.status_code == 422


async def test_validation_errors(client, user_headers) -> None:
    eclair = await product_id(client, "eclair-vanilla")
    item = [{"product_id": eclair}]
    cases = [
        order_payload(item, phone="12"),
        order_payload(item, customer_name=" "),
        order_payload(item, time_slot="03:00–04:00"),
        order_payload(item, fulfillment="delivery", address="ул. Пример, 1"),  # доставка выключена
        order_payload([]),
        order_payload([{"product_id": eclair, "custom": CUSTOM}]),
        order_payload([{"product_id": eclair, "quantity": 0}]),
        order_payload([{"product_id": 99999}]),
        order_payload([{"product_id": eclair, "weight_kg": 1}]),
        order_payload([{"custom": {**CUSTOM, "inscription": "я" * 31}}]),
        order_payload(item, idempotency_key="bad key!"),
    ]
    for payload in cases:
        r = await client.post("/api/orders", json=payload, headers=user_headers)
        assert r.status_code == 422, (payload, r.text)
        assert isinstance(r.json()["detail"], str)


async def test_orders_are_private(client, user_headers) -> None:
    eclair = await product_id(client, "eclair-vanilla")
    o = (await client.post("/api/orders", json=order_payload([{"product_id": eclair}]), headers=user_headers)).json()
    other = tma(2002)
    assert (await client.get(f"/api/orders/{o['id']}", headers=other)).status_code == 404
    assert (await client.get("/api/orders", headers=other)).json() == []
    assert (await client.post(f"/api/orders/{o['id']}/cancel", headers=other)).status_code == 404


async def test_customer_cancel(client, user_headers, admin_headers) -> None:
    eclair = await product_id(client, "eclair-vanilla")
    o = (await client.post("/api/orders", json=order_payload([{"product_id": eclair}]), headers=user_headers)).json()
    r = await client.post(f"/api/orders/{o['id']}/cancel", headers=user_headers)
    assert r.status_code == 200 and r.json()["status"] == "cancelled"
    o2 = (await client.post("/api/orders", json=order_payload([{"product_id": eclair}]), headers=user_headers)).json()
    await client.patch(f"/api/admin/orders/{o2['id']}/status", json={"status": "confirmed"}, headers=admin_headers)
    r = await client.post(f"/api/orders/{o2['id']}/cancel", headers=user_headers)
    assert r.status_code == 409


async def test_unavailable_product(client, user_headers, admin_headers) -> None:
    eclair = await product_id(client, "eclair-vanilla")
    await client.patch(f"/api/admin/products/{eclair}", json={"is_available": False}, headers=admin_headers)
    r = await client.post("/api/orders", json=order_payload([{"product_id": eclair}]), headers=user_headers)
    assert r.status_code == 422 and "нет в наличии" in r.json()["detail"]


async def test_order_rate_limit(client, user_headers) -> None:
    eclair = await product_id(client, "eclair-vanilla")
    codes = [(await client.post("/api/orders", json=order_payload([{"product_id": eclair}]),
                                headers=user_headers)).status_code for _ in range(6)]
    assert codes[:5] == [201] * 5 and codes[5] == 429


async def test_delivery_when_enabled(client, user_headers, admin_headers) -> None:
    await client.patch("/api/admin/settings", json={"delivery_enabled": True}, headers=admin_headers)
    eclair = await product_id(client, "eclair-vanilla")
    r = await client.post("/api/orders", headers=user_headers, json=order_payload(
        [{"product_id": eclair}], fulfillment="delivery", address="Москва, ул. Примерная, 1"))
    assert r.status_code == 201 and r.json()["address"] == "Москва, ул. Примерная, 1"
    r = await client.post("/api/orders", headers=user_headers, json=order_payload(
        [{"product_id": eclair}], fulfillment="delivery", address=""))
    assert r.status_code == 422


async def test_accepting_orders_off(client, user_headers, admin_headers) -> None:
    await client.patch("/api/admin/settings", json={"accepting_orders": False}, headers=admin_headers)
    eclair = await product_id(client, "eclair-vanilla")
    r = await client.post("/api/orders", json=order_payload([{"product_id": eclair}]), headers=user_headers)
    assert r.status_code == 422
