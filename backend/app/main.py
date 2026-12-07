from __future__ import annotations

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from app.config import get_settings
from app.db import init_engine
from app.ratelimit import RateLimiter
from app.routers import admin, orders, public
from app.seed import run as seed_run

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    settings = get_settings()
    init_engine(settings.database_url)
    await seed_run()
    yield


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(title="Ладушкоff Mini App API", version="0.1.0", lifespan=lifespan,
                  docs_url="/api/docs" if settings.is_demo else None, openapi_url="/api/openapi.json"
                  if settings.is_demo else None)

    if settings.cors_list:
        app.add_middleware(CORSMiddleware, allow_origins=settings.cors_list, allow_methods=["*"],
                           allow_headers=["Authorization", "Content-Type"])

    limiter = RateLimiter(settings.rate_limit_per_minute)
    app.state.limiter = limiter

    @app.middleware("http")
    async def guard(request: Request, call_next):  # type: ignore[no-untyped-def]
        if request.url.path.startswith("/api/") and request.url.path != "/api/health":
            ip = request.client.host if request.client else "unknown"
            if not limiter.hit(ip):
                return JSONResponse({"detail": "Слишком много запросов, попробуйте позже"}, status_code=429)
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        return response

    @app.exception_handler(RequestValidationError)
    async def validation_handler(_: Request, exc: RequestValidationError) -> JSONResponse:
        first = exc.errors()[0] if exc.errors() else {}
        msg = str(first.get("msg", "Проверьте введённые данные")).removeprefix("Value error, ")
        errors = [{"loc": list(e.get("loc", ())), "msg": str(e.get("msg", ""))} for e in exc.errors()[:5]]
        return JSONResponse({"detail": msg, "errors": errors}, status_code=422)

    app.include_router(public.router)
    app.include_router(orders.router)
    app.include_router(admin.router)

    media = Path(settings.media_dir)
    media.mkdir(parents=True, exist_ok=True)
    app.mount("/media", StaticFiles(directory=media), name="media")
    return app


app = create_app()
