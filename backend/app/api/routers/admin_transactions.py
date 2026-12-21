"""Admin transaction release endpoint (HTTP layer only)."""

import uuid

from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session

from app.api.dependencies import get_app_settings, require_admin
from app.core.config import Settings
from app.core.database import get_db
from app.exceptions.handlers import get_request_id
from app.models.user import User
from app.services.transaction_service import process_transaction

router = APIRouter(prefix="/admin/transactions", tags=["admin"])


@router.post("/{transaction_id}/process")
def release_held_transaction(
    transaction_id: uuid.UUID,
    request: Request,
    db: Session = Depends(get_db),
    _admin: User = Depends(require_admin),
    settings: Settings = Depends(get_app_settings),
) -> JSONResponse:
    request_id = get_request_id(request)
    status_code, body, was_already_terminal = process_transaction(
        db,
        transaction_id,
        settings=settings,
        is_admin_release=True,
        request_id=request_id,
    )
    headers = {"X-Request-ID": request_id}
    if was_already_terminal:
        headers["Idempotent-Replayed"] = "true"
    return JSONResponse(status_code=status_code, content=body, headers=headers)
