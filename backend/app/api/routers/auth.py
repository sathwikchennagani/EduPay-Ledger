"""Authentication routes (HTTP layer only)."""

from typing import Any

from fastapi import APIRouter, Depends, Request, Response, status
from sqlalchemy.orm import Session

from app.api.dependencies import get_app_settings
from app.core.config import Settings
from app.core.database import get_db
from app.exceptions.handlers import get_request_id
from app.schemas.auth import LoginRequest, RegisterRequest, TokenResponse, UserResponse
from app.schemas.envelope import success_response
from app.services import auth_service

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/register", status_code=status.HTTP_201_CREATED)
def register(
    payload: RegisterRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    user = auth_service.register_user(db, email=payload.email, password=payload.password)
    request_id = get_request_id(request)
    response.status_code = status.HTTP_201_CREATED
    return success_response(UserResponse.model_validate(user).model_dump(mode="json"), request_id)


@router.post("/login")
def login(
    payload: LoginRequest,
    request: Request,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_app_settings),
) -> dict[str, Any]:
    client_ip = request.client.host if request.client else "unknown"
    token, expires_in, user = auth_service.authenticate_user(
        db,
        email=payload.email,
        password=payload.password,
        client_ip=client_ip,
        settings=settings,
    )
    data = TokenResponse(
        access_token=token,
        expires_in=expires_in,
        user=UserResponse.model_validate(user),
    )
    return success_response(data.model_dump(mode="json"), get_request_id(request))
