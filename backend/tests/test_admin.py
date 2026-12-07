from __future__ import annotations

from tests.helpers import order_payload, product_id

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64


async def test_admin_requires_rights(client, user_headers) -> None:
    for method, url in [("get", "/api/admin/orders"), ("get", "/api/admin/stats"), ("get", "/api/admin/products"),
                        ("patch", "/api/admin/settings"), ("delete", "/api/admin/products/1")]:
        r = await client.request(method.upper(), url, headers=user_headers, json={} if method == "patch" else None)
        assert r.status_code == 403, url
    assert (await client.get("/api/admin/orders")).status_code == 403  # браузерный гость без прав


async def test_demo_browser_admin_flag(client, monkeypatch) -> None:
    from app.config import get_settings

    monkeypatch.setenv("DEMO_BROWSER_IS_ADMIN", "true")
    get_settings.cache_clear()
    assert (await client.get("/api/admin/orders")).status_code == 200


async def test_status_flow(client, user_headers, admin_headers) -> None:
    eclair = await product_id(client, "eclair-vanilla")
    o = (await client.post("/api/orders", json=order_payload([{"product_id": eclair}]), headers=user_headers)).json()
    url = f"/api/admin/orders/{o['id']}/status"
    assert (await client.patch(url, json={"status": "completed"}, headers=admin_headers)).status_code == 409
    for st in ["confirmed", "baking", "ready", "completed"]:
        r = await client.patch(url, json={"status": st}, headers=admin_headers)
        assert r.status_code == 200 and r.json()["status"] == st
    assert (await client.patch(url, json={"status": "cancelled"}, headers=admin_headers)).status_code == 409
    assert (await client.patch(url, json={"status": "bogus"}, headers=admin_headers)).status_code == 422
    mine = (await client.get(f"/api/orders/{o['id']}", headers=user_headers)).json()
    assert [e["status"] for e in mine["events"]] == ["new", "confirmed", "baking", "ready", "completed"]


async def test_order_list_filters(client, user_headers, admin_headers) -> None:
    eclair = await product_id(client, "eclair-vanilla")
    o = (await client.post("/api/orders", json=order_payload([{"product_id": eclair}]), headers=user_headers)).json()
    lst = (await client.get("/api/admin/orders", headers=admin_headers)).json()
    assert lst[0]["id"] == o["id"] and lst[0]["username"] == "buyer" and lst[0]["phone"]
    assert (await client.get("/api/admin/orders", params={"status": "ready"}, headers=admin_headers)).json() == []
    assert len((await client.get("/api/admin/orders", params={"q": "ирина"}, headers=admin_headers)).json()) == 1
    assert len((await client.get("/api/admin/orders", params={"q": o["number"]}, headers=admin_headers)).json()) == 1
    assert len((await client.get("/api/admin/orders", params={"q": "1234567"}, headers=admin_headers)).json()) == 1


async def test_product_crud(client, admin_headers) -> None:
    cats = (await client.get("/api/categories")).json()
    new = {"category_id": cats[1]["id"], "name": "Профитроли (демо)", "price": 210, "unit": "pcs", "weight": "80 г"}
    r = await client.post("/api/admin/products", json=new, headers=admin_headers)
    assert r.status_code == 201, r.text
    pid = r.json()["id"]
    assert r.json()["art"]["kind"] == "tart"

    r = await client.patch(f"/api/admin/products/{pid}", json={"price": 250}, headers=admin_headers)
    assert r.json()["price"] == 250
    assert (await client.get(f"/api/products/{pid}")).json()["price"] == 250

    r = await client.patch(f"/api/admin/products/{pid}", json={"image_url": "javascript:alert(1)"},
                           headers=admin_headers)
    assert r.status_code == 422
    assert (await client.patch(f"/api/admin/products/{pid}", json={"price": 0},
                               headers=admin_headers)).status_code == 422
    assert (await client.post("/api/admin/products", json={**new, "category_id": 999},
                              headers=admin_headers)).status_code == 422

    assert (await client.delete(f"/api/admin/products/{pid}", headers=admin_headers)).status_code == 204
    assert (await client.get(f"/api/products/{pid}")).status_code == 404
    assert pid not in [p["id"] for p in (await client.get("/api/products")).json()]
    assert (await client.delete(f"/api/admin/products/{pid}", headers=admin_headers)).status_code == 404


async def test_deleted_product_keeps_order_history(client, user_headers, admin_headers) -> None:
    eclair = await product_id(client, "eclair-vanilla")
    o = (await client.post("/api/orders", json=order_payload([{"product_id": eclair}]), headers=user_headers)).json()
    await client.delete(f"/api/admin/products/{eclair}", headers=admin_headers)
    r = await client.get(f"/api/admin/orders/{o['id']}", headers=admin_headers)
    assert r.json()["items"][0]["title"] == "Эклер ванильный"


async def test_stats(client, user_headers, admin_headers) -> None:
    eclair = await product_id(client, "eclair-vanilla")
    await client.post("/api/orders", json=order_payload([{"product_id": eclair, "quantity": 2}]),
                      headers=user_headers)
    s = (await client.get("/api/admin/stats", headers=admin_headers)).json()
    assert s["orders_total"] == 1 and s["new"] == 1 and s["revenue"] == 380 and s["avg_check"] == 380
    assert len(s["per_day"]) == 14 and s["top_products"][0] == {"title": "Эклер ванильный", "qty": 2}
    assert s["products_total"] == 17


async def test_upload(client, admin_headers) -> None:
    r = await client.post("/api/admin/upload", files={"file": ("a.png", PNG, "image/png")}, headers=admin_headers)
    assert r.status_code == 200 and r.json()["url"].startswith("/media/products/")
    served = await client.get(r.json()["url"])
    assert served.status_code == 200
    r = await client.post("/api/admin/upload", files={"file": ("a.png", b"<svg onload=x>", "image/png")},
                          headers=admin_headers)
    assert r.status_code == 415
    big = b"\xff\xd8\xff" + b"0" * (3 * 1024 * 1024 + 10)
    r = await client.post("/api/admin/upload", files={"file": ("a.jpg", big, "image/jpeg")}, headers=admin_headers)
    assert r.status_code == 413


async def test_seed_demo_orders(client) -> None:
    from app.config import get_settings
    from app.db import sessionmaker
    from app.seed import seed_demo_orders

    async with sessionmaker()() as s:
        assert await seed_demo_orders(s, get_settings()) == 14
        assert await seed_demo_orders(s, get_settings()) == 0


async def test_global_rate_limit(client) -> None:
    client._transport.app.state.limiter.limit = 3  # type: ignore[attr-defined]
    codes = [(await client.get("/api/categories")).status_code for _ in range(4)]
    assert codes == [200, 200, 200, 429]
