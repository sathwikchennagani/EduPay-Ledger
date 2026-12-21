"""Health check endpoint verifying PostgreSQL connectivity."""

from typing import Any

from fastapi import APIRouter, Depends, Request
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.exceptions.codes import AppError, ErrorCode
from app.exceptions.handlers import get_request_id
from app.schemas.envelope import success_response

router = APIRouter(tags=["health"])


@router.get("/health")
def health_check(request: Request, db: Session = Depends(get_db)) -> dict[str, Any]:
    request_id = get_request_id(request)
    try:
        db.execute(text("SELECT 1"))
    except Exception as exc:
        raise AppError(
            code=ErrorCode.SYS_002,
            message="Database health check failed.",
            http_status=503,
        ) from exc

    return success_response(
        {
            "status": "ok",
            "database": "connected",
            "simulation_only": True,
        },
        request_id,
    )
