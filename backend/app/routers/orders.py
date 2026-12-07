from __future__ import annotations

from fastapi import APIRouter, BackgroundTasks, HTTPException, Response, status
from sqlalchemy import select

from app.deps import SessionDep, SettingsDep, UserDep
from app.models import Order
from app.ratelimit import RateLimiter
from app.schemas import OrderIn, OrderOut
from app.services import notify
from app.services.orders import change_status, create_order, to_out

router = APIRouter(prefix="/api/orders", tags=["orders"])
order_limiter = RateLimiter(limit=5)


@router.post("", response_model=OrderOut)
async def create(data: OrderIn, user: UserDep, session: SessionDep, settings: SettingsDep,
                 background: BackgroundTasks, response: Response) -> OrderOut:
    order_limiter.limit = settings.order_rate_limit_per_minute
    if not order_limiter.hit(f"u:{user.id}"):
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Слишком много заявок. Попробуйте через минуту.")
    order, created = await create_order(session, user.id, data, settings)
    response.status_code = status.HTTP_201_CREATED if created else status.HTTP_200_OK
    if created:
        background.add_task(notify.notify_new_order, order)
    return to_out(order)


@router.get("", response_model=list[OrderOut])
async def my_orders(user: UserDep, session: SessionDep) -> list[OrderOut]:
    q = select(Order).where(Order.user_id == user.id).order_by(Order.id.desc()).limit(50)
    return [to_out(o) for o in (await session.execute(q)).scalars()]


async def _own(session: SessionDep, user_id: int, order_id: int) -> Order:
    order = await session.get(Order, order_id)
    if order is None or order.user_id != user_id:
        raise HTTPException(404, "Заявка не найдена")
    return order


@router.get("/{order_id}", response_model=OrderOut)
async def get_order(order_id: int, user: UserDep, session: SessionDep) -> OrderOut:
    return to_out(await _own(session, user.id, order_id))


@router.post("/{order_id}/cancel", response_model=OrderOut)
async def cancel(order_id: int, user: UserDep, session: SessionDep) -> OrderOut:
    order = await _own(session, user.id, order_id)
    if order.status != "new":
        raise HTTPException(409, "Заявку уже взяли в работу — для отмены свяжитесь с кондитерской")
    return to_out(await change_status(session, order, "cancelled"))
