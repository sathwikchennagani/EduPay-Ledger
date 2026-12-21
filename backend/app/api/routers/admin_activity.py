"""Admin unified recent activity feed endpoint (HTTP layer only)."""

from typing import Any

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy.orm import Session

from app.api.dependencies import require_admin
from app.core.database import get_db
from app.exceptions.handlers import get_request_id
from app.models.user import User
from app.schemas.envelope import success_response
from app.services import query_service

router = APIRouter(prefix="/admin/activity", tags=["admin"])


@router.get("")
def get_admin_activity(
    request: Request,
    limit: int = Query(default=30, ge=1, le=100),
    db: Session = Depends(get_db),
    _admin: User = Depends(require_admin),
) -> dict[str, Any]:
    data = query_service.list_admin_activity(db, limit=limit)
    return success_response(data, get_request_id(request))
