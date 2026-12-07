from __future__ import annotations

import re
from datetime import date, datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

_CTRL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")


def clean_text(v: str | None) -> str:
    if v is None:
        return ""
    return _CTRL.sub("", v).strip()


class CustomCakeIn(BaseModel):
    size: str = Field(max_length=16)
    sponge: str = Field(max_length=32)
    filling: str = Field(max_length=32)
    coating: str = Field(max_length=32)
    decor: list[str] = Field(default_factory=list, max_length=5)
    inscription: str = Field(default="", max_length=30)

    @field_validator("inscription")
    @classmethod
    def _clean(cls, v: str) -> str:
        return clean_text(v)


class OrderItemIn(BaseModel):
    product_id: int | None = None
    quantity: int = Field(default=1, ge=1, le=20)
    weight_kg: float | None = Field(default=None, gt=0, le=10)
    custom: CustomCakeIn | None = None

    @model_validator(mode="after")
    def _one_of(self) -> OrderItemIn:
        if (self.product_id is None) == (self.custom is None):
            raise ValueError("Позиция должна быть либо товаром, либо индивидуальным тортом")
        return self


PHONE_RE = re.compile(r"^\+?[0-9\s\-()]{10,20}$")


class OrderIn(BaseModel):
    idempotency_key: str = Field(min_length=8, max_length=64, pattern=r"^[A-Za-z0-9\-_]+$")
    customer_name: str = Field(min_length=2, max_length=60)
    phone: str = Field(max_length=20)
    fulfillment: Literal["pickup", "delivery"]
    address: str | None = Field(default=None, max_length=300)
    ready_date: date
    time_slot: str = Field(max_length=32)
    comment: str = Field(default="", max_length=500)
    items: list[OrderItemIn] = Field(min_length=1, max_length=30)

    @field_validator("customer_name", "comment", "address")
    @classmethod
    def _clean(cls, v: str | None) -> str | None:
        return clean_text(v) if v is not None else None

    @field_validator("phone")
    @classmethod
    def _phone(cls, v: str) -> str:
        v = v.strip()
        digits = re.sub(r"\D", "", v)
        if not PHONE_RE.match(v) or not 10 <= len(digits) <= 15:
            raise ValueError("Некорректный номер телефона")
        return v

    @model_validator(mode="after")
    def _address(self) -> OrderIn:
        if len(self.customer_name) < 2:
            raise ValueError("Укажите имя")
        if self.fulfillment == "delivery" and not (self.address and len(self.address) >= 5):
            raise ValueError("Укажите адрес доставки")
        if self.fulfillment == "pickup":
            self.address = None
        return self


def check_image_url(v: str | None) -> str | None:
    if v and not (v.startswith("https://") or v.startswith("/media/")):
        raise ValueError("Ссылка на фото должна начинаться с https:// или /media/")
    return v or None


class CategoryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    slug: str
    name: str
    sort: int


class ProductOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    slug: str
    category_id: int
    category_slug: str
    name: str
    description: str
    composition: str
    unit: str
    price: int
    weight: str | None
    lead_days: int
    tags: list[str]
    art: dict[str, Any]
    image_url: str | None
    is_available: bool
    is_demo: bool
    sort: int


class OrderItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    product_id: int | None
    kind: str
    title: str
    details: str
    unit_price: int
    quantity: int
    weight_kg: float | None
    line_total: int
    options: dict[str, Any]


class OrderEventOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    status: str
    created_at: datetime


class OrderOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    number: str
    status: str
    status_label: str
    customer_name: str
    phone: str
    fulfillment: str
    address: str | None
    ready_date: date
    time_slot: str
    comment: str
    total: int
    is_demo: bool
    created_at: datetime
    items: list[OrderItemOut]
    events: list[OrderEventOut]


class AdminOrderOut(OrderOut):
    user_id: int
    username: str | None = None


class StatusIn(BaseModel):
    status: Literal["new", "confirmed", "baking", "ready", "completed", "cancelled"]


class ProductIn(BaseModel):
    category_id: int
    name: str = Field(min_length=2, max_length=120)
    description: str = Field(default="", max_length=1000)
    composition: str = Field(default="", max_length=1000)
    unit: Literal["pcs", "kg"] = "pcs"
    price: int = Field(ge=1, le=1_000_000)
    weight: str | None = Field(default=None, max_length=32)
    lead_days: int = Field(default=0, ge=0, le=30)
    tags: list[str] = Field(default_factory=list, max_length=5)
    art: dict[str, Any] = Field(default_factory=dict)
    image_url: str | None = Field(default=None, max_length=500)
    is_available: bool = True

    @field_validator("name", "description", "composition")
    @classmethod
    def _clean(cls, v: str) -> str:
        return clean_text(v)

    @field_validator("tags")
    @classmethod
    def _tags(cls, v: list[str]) -> list[str]:
        return [clean_text(t)[:20] for t in v if clean_text(t)]

    @field_validator("image_url")
    @classmethod
    def _url(cls, v: str | None) -> str | None:
        return check_image_url(v)


class ProductPatch(BaseModel):
    category_id: int | None = None
    name: str | None = Field(default=None, min_length=2, max_length=120)
    description: str | None = Field(default=None, max_length=1000)
    composition: str | None = Field(default=None, max_length=1000)
    unit: Literal["pcs", "kg"] | None = None
    price: int | None = Field(default=None, ge=1, le=1_000_000)
    weight: str | None = Field(default=None, max_length=32)
    lead_days: int | None = Field(default=None, ge=0, le=30)
    tags: list[str] | None = Field(default=None, max_length=5)
    image_url: str | None = Field(default=None, max_length=500)
    is_available: bool | None = None

    @field_validator("image_url")
    @classmethod
    def _url(cls, v: str | None) -> str | None:
        return check_image_url(v)

    @field_validator("name", "description", "composition")
    @classmethod
    def _clean(cls, v: str | None) -> str | None:
        return clean_text(v) if v is not None else None


class SettingsPatch(BaseModel):
    delivery_enabled: bool | None = None
    accepting_orders: bool | None = None
