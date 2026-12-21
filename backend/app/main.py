"""FastAPI application entrypoint — Simulation only."""

import logging
import uuid
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from starlette.responses import Response

from app.api.routers import (
    admin_activity,
    admin_anomalies,
    admin_ledger,
    admin_transactions,
    admin_users,
    auth,
    health,
    queries,
    transactions,
    users,
)
from app.core.config import Settings, get_settings
from app.core.database import init_db, reset_db_state
from app.exceptions.handlers import register_exception_handlers


def create_app(settings: Settings | None = None) -> FastAPI:
    cfg = settings or get_settings()

    logging.basicConfig(
        level=getattr(logging, cfg.log_level.upper(), logging.INFO),
        format="%(asctime)s %(levelname)s %(name)s %(message)s",
    )

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        init_db(cfg)
        yield
        reset_db_state()

    app = FastAPI(
        title="Idempotent Digital Transaction Validation & State-Integrity Ledger",
        description="Simulation only — educational transaction simulator. No real money or card data.",
        version="0.2.0",
        lifespan=lifespan,
    )
    app.state.settings = cfg

    app.add_middleware(
        CORSMiddleware,
        allow_origins=[cfg.frontend_origin],
        allow_credentials=False,
        allow_methods=["GET", "POST", "PATCH", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "Idempotency-Key", "X-Request-ID"],
        expose_headers=["Idempotent-Replayed", "X-Request-ID"],
    )

    @app.middleware("http")
    async def request_id_middleware(request: Request, call_next) -> Response:
        incoming = request.headers.get("X-Request-ID")
        request_id = incoming.strip() if incoming and len(incoming.strip()) <= 64 else str(uuid.uuid4())
        request.state.request_id = request_id
        response = await call_next(request)
        response.headers.setdefault("X-Request-ID", request_id)
        return response

    register_exception_handlers(app)
    app.include_router(health.router, prefix="/api/v1")
    app.include_router(auth.router, prefix="/api/v1")
    app.include_router(users.router, prefix="/api/v1")
    app.include_router(transactions.router, prefix="/api/v1")
    app.include_router(queries.router, prefix="/api/v1")
    app.include_router(admin_users.router, prefix="/api/v1")
    app.include_router(admin_activity.router, prefix="/api/v1")
    app.include_router(admin_ledger.router, prefix="/api/v1")
    app.include_router(admin_transactions.router, prefix="/api/v1")
    app.include_router(admin_anomalies.router, prefix="/api/v1")
    return app


# Module-level ASGI app used by Uvicorn (`uvicorn app.main:app`).
app = create_app()
