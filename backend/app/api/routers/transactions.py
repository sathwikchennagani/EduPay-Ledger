"""Transaction submission route (HTTP layer only — raw JSON parsed before Pydantic)."""

from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session

from app.api.dependencies import get_app_settings, get_current_user
from app.core.config import Settings
from app.core.database import get_db
from app.exceptions.handlers import get_request_id
from app.models.user import User
from app.services.transaction_service import submit_transaction
from app.services.validation_service import parse_raw_json_object, validate_structural_request

router = APIRouter(prefix="/transactions", tags=["transactions"])


async def _read_raw_body(request: Request) -> bytes:
    return await request.body()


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
    status_code, body, is_replayed = submit_transaction(
        db,
        parsed=parsed,
        settings=settings,
        request_id=request_id,
    )
    headers = {"X-Request-ID": str(body.get("request_id", request_id))}
    if is_replayed:
        headers["Idempotent-Replayed"] = "true"
    return JSONResponse(status_code=status_code, content=body, headers=headers)
