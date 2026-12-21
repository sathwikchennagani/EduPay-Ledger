"""Admin anomaly alert status management route (HTTP layer only)."""

import uuid
from typing import Any

from fastapi import APIRouter, Depends, Request
from sqlalchemy.orm import Session

from app.api.dependencies import require_admin
from app.core.database import get_db
from app.exceptions.handlers import get_request_id
from app.models.user import User
from app.schemas.envelope import success_response
from app.schemas.queries import UpdateAnomalyStatusRequest
from app.services import query_service

router = APIRouter(prefix="/admin/anomalies", tags=["admin"])


@router.patch("/{alert_id}")
def patch_anomaly(
    alert_id: uuid.UUID,
    payload: UpdateAnomalyStatusRequest,
    request: Request,
    db: Session = Depends(get_db),
    _admin: User = Depends(require_admin),
) -> dict[str, Any]:
    updated = query_service.update_anomaly_status(db, alert_id=alert_id, new_status=payload.status)
    return success_response(updated, get_request_id(request))
