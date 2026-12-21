"""Read/query endpoints for admin ledger views, student notifications, and dashboard summary."""

import uuid
from typing import Any

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy.orm import Session

from app.api.dependencies import get_current_user, require_admin
from app.core.database import get_db
from app.exceptions.handlers import get_request_id
from app.models.user import User
from app.schemas.envelope import success_response
from app.services import query_service

router = APIRouter(tags=["queries"])


@router.get("/ledger")
def list_ledger(
    request: Request,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    transaction_id: uuid.UUID | None = Query(default=None),
    new_state: str | None = Query(default=None),
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
) -> dict[str, Any]:
    data = query_service.list_ledger_events(
        db,
        viewer=admin_user,
        page=page,
        page_size=page_size,
        transaction_id=transaction_id,
        new_state=new_state,
    )
    return success_response(data, get_request_id(request))


@router.get("/duplicates")
def list_duplicates(
    request: Request,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    attempt_type: str | None = Query(default=None),
    idempotency_key: str | None = Query(default=None),
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
) -> dict[str, Any]:
    data = query_service.list_duplicate_attempts(
        db,
        viewer=admin_user,
        page=page,
        page_size=page_size,
        attempt_type=attempt_type,
        idempotency_key=idempotency_key,
    )
    return success_response(data, get_request_id(request))


@router.get("/anomalies")
def list_anomalies(
    request: Request,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    status: str | None = Query(default=None),
    rule_code: str | None = Query(default=None),
    severity: str | None = Query(default=None),
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
) -> dict[str, Any]:
    data = query_service.list_anomalies(
        db,
        viewer=admin_user,
        page=page,
        page_size=page_size,
        status=status,
        rule_code=rule_code,
        severity=severity,
    )
    return success_response(data, get_request_id(request))


@router.get("/notifications")
def list_notifications(
    request: Request,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=50),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> dict[str, Any]:
    """Return persistent activity notifications derived solely from the signed-in user's own rows."""
    data = query_service.list_user_notifications(
        db,
        user=current_user,
        page=page,
        page_size=page_size,
    )
    return success_response(data, get_request_id(request))


@router.get("/dashboard/summary")
def dashboard_summary(
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> dict[str, Any]:
    data = query_service.get_dashboard_summary(db, viewer=current_user)
    return success_response(data, get_request_id(request))
