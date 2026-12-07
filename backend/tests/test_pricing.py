from __future__ import annotations

import json
from pathlib import Path

import pytest

from app.config import ROOT_DIR, load_catalog
from app.pricing import PricingError, product_line, quote_custom_cake, round10

CASES = json.loads((Path(ROOT_DIR) / "shared" / "pricing_cases.json").read_text(encoding="utf-8"))


@pytest.mark.parametrize("case", CASES["custom"])
def test_custom_cake_shared_cases(case: dict) -> None:
    cfg = load_catalog()["constructor"]
    assert quote_custom_cake(cfg, case["input"]).price == case["price"]


@pytest.mark.parametrize("case", CASES["kg"])
def test_kg_shared_cases(case: dict) -> None:
    unit, line = product_line("kg", case["price"], 2, case["weight"], [1, 1.5, 2, 2.5, 3])
    assert unit == case["unit_price"] and line == case["unit_price"] * 2


def test_round10() -> None:
    assert [round10(x) for x in (4, 5, 14.9, 4625, 0)] == [0, 10, 10, 4630, 0]


def test_unknown_option() -> None:
    cfg = load_catalog()["constructor"]
    with pytest.raises(PricingError):
        quote_custom_cake(cfg, {"size": "s99", "sponge": "vanilla", "filling": "cherry", "coating": "cream"})


def test_inscription_too_long() -> None:
    cfg = load_catalog()["constructor"]
    with pytest.raises(PricingError):
        quote_custom_cake(cfg, {"size": "s1", "sponge": "vanilla", "filling": "cherry", "coating": "cream",
                                "inscription": "x" * 31})


def test_kg_requires_valid_weight() -> None:
    with pytest.raises(PricingError):
        product_line("kg", 2000, 1, 1.25, [1, 1.5])
    with pytest.raises(PricingError):
        product_line("pcs", 200, 1, 1.0, [1])


def test_custom_details_text() -> None:
    cfg = load_catalog()["constructor"]
    q = quote_custom_cake(cfg, CASES["custom"][1]["input"])
    assert "надпись: «Маме»" in q.details and q.weight == 1.5
