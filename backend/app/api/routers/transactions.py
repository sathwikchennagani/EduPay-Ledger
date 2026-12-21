"""Transaction submission and query routes (HTTP layer only — raw JSON parsed before Pydantic)."""

import logging
import uuid
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
from typing import Any

from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session

from app.api.dependencies import get_app_settings, get_current_user
from app.core.config import Settings
from app.core.database import get_db, get_session_factory
from app.exceptions.codes import AppError, ErrorCode
from app.exceptions.handlers import get_request_id
from app.models.user import User
from app.schemas.envelope import success_response
from app.services import anomaly_service, query_service
from app.services.transaction_service import submit_transaction
from app.services.validation_service import parse_raw_json_object, validate_structural_request

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/transactions", tags=["transactions"])


async def _read_raw_body(request: Request) -> bytes:
    return await request.body()


def _parse_decimal_param(value: str | None, name: str) -> Decimal | None:
    if value is None or not value.strip():
        return None
    try:
        dec = Decimal(value.strip())
    except InvalidOperation as exc:
        raise AppError(ErrorCode.ERR_002, f"Query parameter '{name}' must be a valid decimal.", http_status=400) from exc
    if not dec.is_finite():
        raise AppError(ErrorCode.ERR_002, f"Query parameter '{name}' must be finite.", http_status=400)
    return dec


def _parse_datetime_param(value: str | None, name: str) -> datetime | None:
    if value is None or not value.strip():
        return None
    raw = value.strip()
    if raw.endswith("Z"):
        raw = raw[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(raw)
    except ValueError as exc:
        raise AppError(
            ErrorCode.ERR_002,
            f"Query parameter '{name}' must be an ISO-8601 date or timestamp.",
            http_status=400,
        ) from exc
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt


def _extract_tx_id_from_body(body: dict[str, Any]) -> uuid.UUID | None:
    raw_id: Any = None
    if isinstance(body.get("data"), dict):
        raw_id = body["data"].get("id")
    elif isinstance(body.get("error"), dict) and isinstance(body["error"].get("details"), dict):
        tx_obj = body["error"]["details"].get("transaction")
        if isinstance(tx_obj, dict):
            raw_id = tx_obj.get("id")
    if not raw_id:
        return None
    try:
        return uuid.UUID(str(raw_id))
    except ValueError:
        return None


def _safe_run_anomalies(
    *,
    user_id: uuid.UUID,
    settings: Settings,
    transaction_id: uuid.UUID | None,
    idempotency_key: str | None,
) -> None:
    try:
        anomaly_service.run_anomaly_detection(
            get_session_factory(),
            user_id=user_id,
            settings=settings,
            transaction_id=transaction_id,
            idempotency_key=idempotency_key,
        )
    except Exception:
        logger.exception("Post-commit anomaly hook failed safely for user_id=%s", user_id)


@router.post("")
def create_transaction(
    request: Request,
    raw_body: bytes = Depends(_read_raw_body),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    settings: Settings = Depends(get_app_settings),
) -> JSONResponse:
    request_id = get_request_id(request)
    payload = parse_raw_json_object(raw_body)
    parsed = validate_structural_request(
        idempotency_key_header=request.headers.get("Idempotency-Key"),
        payload=payload,
        authenticated_user_id=current_user.id,
    )
    try:
        status_code, body, is_replayed = submit_transaction(
            db,
            parsed=parsed,
            settings=settings,
            request_id=request_id,
        )
    except AppError as exc:
        if exc.code == ErrorCode.ERR_005:
            _safe_run_anomalies(
                user_id=parsed.user_id,
                settings=settings,
                transaction_id=None,
                idempotency_key=parsed.idempotency_key,
            )
        raise

    # Close/release any request transaction before running post-commit anomaly detection in a separate session.
    _safe_run_anomalies(
        user_id=parsed.user_id,
        settings=settings,
        transaction_id=_extract_tx_id_from_body(body),
        idempotency_key=parsed.idempotency_key,
    )

    headers = {"X-Request-ID": str(body.get("request_id", request_id))}
    if is_replayed:
        headers["Idempotent-Replayed"] = "true"
    return JSONResponse(status_code=status_code, content=body, headers=headers)


@router.get("")
def list_transactions(
    request: Request,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    user_id: uuid.UUID | None = Query(default=None),
    search: str | None = Query(default=None),
    status: str | None = Query(default=None),
    currency: str | None = Query(default=None),
    date_from: str | None = Query(default=None),
    date_to: str | None = Query(default=None),
    min_amount: str | None = Query(default=None),
    max_amount: str | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> dict[str, Any]:
    data = query_service.list_transactions(
        db,
        viewer=current_user,
        page=page,
        page_size=page_size,
        user_id=user_id,
        search=search,
        status=status,
        currency=currency,
        date_from=_parse_datetime_param(date_from, "date_from"),
        date_to=_parse_datetime_param(date_to, "date_to"),
        min_amount=_parse_decimal_param(min_amount, "min_amount"),
        max_amount=_parse_decimal_param(max_amount, "max_amount"),
    )
    return success_response(data, get_request_id(request))


@router.get("/{transaction_id}")
def get_transaction(
    transaction_id: uuid.UUID,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> dict[str, Any]:
    data = query_service.get_transaction_for_viewer(
        db, viewer=current_user, transaction_id=transaction_id
    )
    return success_response(data, get_request_id(request))


@router.get("/{transaction_id}/ledger")
def get_transaction_ledger(
    transaction_id: uuid.UUID,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> dict[str, Any]:
    data = query_service.get_transaction_ledger_for_viewer(
        db, viewer=current_user, transaction_id=transaction_id
    )
    return success_response(data, get_request_id(request))
