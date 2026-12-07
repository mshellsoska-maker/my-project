"""Расчёт стоимости. Сервер всегда пересчитывает цены сам — цене с клиента не доверяем.

Та же формула реализована на фронтенде (frontend/src/lib/pricing.ts) для предпросмотра;
совпадение проверяется общими тест-кейсами shared/pricing_cases.json.
"""
from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Any


class PricingError(ValueError):
    pass


def round10(value: float) -> int:
    return int(math.floor(value / 10 + 0.5) * 10)


def _pick(options: list[dict[str, Any]], option_id: str, what: str) -> dict[str, Any]:
    for o in options:
        if o["id"] == option_id:
            return o
    raise PricingError(f"Неизвестный вариант: {what}")


@dataclass
class CustomCakeQuote:
    price: int
    weight: float
    title: str
    details: str
    options: dict[str, Any] = field(default_factory=dict)


def quote_custom_cake(cfg: dict[str, Any], c: dict[str, Any]) -> CustomCakeQuote:
    size = _pick(cfg["sizes"], c.get("size", ""), "размер")
    sponge = _pick(cfg["sponges"], c.get("sponge", ""), "бисквит")
    filling = _pick(cfg["fillings"], c.get("filling", ""), "начинка")
    coating = _pick(cfg["coatings"], c.get("coating", ""), "покрытие")
    decor_ids: list[str] = list(dict.fromkeys(c.get("decor") or []))
    decor = [_pick(cfg["decor"], d, "декор") for d in decor_ids]
    inscription = (c.get("inscription") or "").strip()
    if len(inscription) > int(cfg["inscription_max"]):
        raise PricingError("Слишком длинная надпись")

    weight = float(size["weight"])
    per_kg = cfg["base_per_kg"] + sponge["extra_per_kg"] + filling["extra_per_kg"] + coating["extra_per_kg"]
    total = per_kg * weight + sum(d["price"] for d in decor)
    if inscription:
        total += cfg["inscription_price"]

    parts = [size["label"], f"бисквит: {sponge['label'].lower()}", f"начинка: {filling['label'].lower()}",
             f"покрытие: {coating['label'].lower()}"]
    if decor:
        parts.append("декор: " + ", ".join(d["label"].lower() for d in decor))
    if inscription:
        parts.append(f"надпись: «{inscription}»")
    return CustomCakeQuote(
        price=round10(total),
        weight=weight,
        title="Торт по вашему дизайну",
        details="; ".join(parts),
        options={"size": size["id"], "sponge": sponge["id"], "filling": filling["id"],
                 "coating": coating["id"], "decor": decor_ids, "inscription": inscription},
    )


def product_line(
    unit: str, price: int, quantity: int, weight_kg: float | None, kg_options: list[float]
) -> tuple[int, int]:
    """Возвращает (цена за позицию, сумма строки)."""
    if quantity < 1:
        raise PricingError("Количество должно быть больше нуля")
    if unit == "kg":
        if weight_kg is None or float(weight_kg) not in [float(x) for x in kg_options]:
            raise PricingError("Выберите вес торта из предложенных")
        unit_price = round10(price * float(weight_kg))
    else:
        if weight_kg is not None:
            raise PricingError("Для штучного товара вес не указывается")
        unit_price = price
    return unit_price, unit_price * quantity
