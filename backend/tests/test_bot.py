from __future__ import annotations

from datetime import date
from types import SimpleNamespace

from bot import texts
from bot.main import faq_keyboard, main_keyboard


def test_welcome_contains_demo_disclaimer() -> None:
    t = texts.welcome("<Аня>", is_demo=True)
    assert "&lt;Аня&gt;" in t and "не является официальным сервисом" in t
    assert "не является официальным" not in texts.welcome("Аня", is_demo=False)


def test_faq_keyboard() -> None:
    kb = faq_keyboard()
    assert len(kb.inline_keyboard) == len(texts.faq()) + 1
    assert kb.inline_keyboard[0][0].callback_data == "faq:0"


def test_main_keyboard_without_https(monkeypatch) -> None:
    from app.config import get_settings

    monkeypatch.setenv("WEBAPP_URL", "http://insecure.example")
    get_settings.cache_clear()
    kb = main_keyboard(is_admin=True)
    assert all(b.web_app is None for row in kb.inline_keyboard for b in row)


def test_main_keyboard_with_webapp(monkeypatch) -> None:
    from app.config import get_settings

    monkeypatch.setenv("WEBAPP_URL", "https://app.example/")
    get_settings.cache_clear()
    kb = main_keyboard(is_admin=True)
    urls = [b.web_app.url for row in kb.inline_keyboard for b in row if b.web_app]
    assert urls == ["https://app.example", "https://app.example/#/admin"]
    assert len([b.web_app for row in main_keyboard(False).inline_keyboard for b in row if b.web_app]) == 1


def test_format_orders() -> None:
    assert "нет заявок" in texts.format_orders([])
    o = SimpleNamespace(number="LD-1001", status="baking", is_demo=True, total=12500,
                        ready_date=date(2026, 12, 10), time_slot="12:00–14:00")
    out = texts.format_orders([o])  # type: ignore[list-item]
    assert "LD-1001" in out and "Готовится" in out and "12 500 ₽" in out and "10.12.2026" in out
