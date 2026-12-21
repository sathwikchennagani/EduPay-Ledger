"""Admin ledger integrity verification endpoint (HTTP layer only)."""

from typing import Any

from fastapi import APIRouter, Depends, Request
from sqlalchemy.orm import Session

from app.api.dependencies import require_admin
from app.core.database import get_db
from app.exceptions.handlers import get_request_id
from app.models.user import User
from app.schemas.envelope import success_response
from app.services.ledger_service import verify_ledger

router = APIRouter(prefix="/admin/ledger", tags=["admin"])


@router.get("/verify")
def verify_ledger_endpoint(
    request: Request,
    db: Session = Depends(get_db),
    _admin: User = Depends(require_admin),
) -> dict[str, Any]:
    report = verify_ledger(db)
    return success_response(report, get_request_id(request))
