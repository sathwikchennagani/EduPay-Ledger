"""Authenticated user profile routes (HTTP layer only)."""

from typing import Any

from fastapi import APIRouter, Depends, Request
from sqlalchemy.orm import Session

from app.api.dependencies import get_current_user
from app.core.database import get_db
from app.exceptions.handlers import get_request_id
from app.models.user import User
from app.schemas.auth import UpdateProfileRequest, UserResponse
from app.schemas.envelope import success_response
from app.services import auth_service

router = APIRouter(prefix="/users", tags=["users"])


@router.get("/me")
def get_me(
    request: Request,
    current_user: User = Depends(get_current_user),
) -> dict[str, Any]:
    return success_response(
        UserResponse.model_validate(current_user).model_dump(mode="json"),
        get_request_id(request),
    )


@router.patch("/me")
def patch_me(
    payload: UpdateProfileRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> dict[str, Any]:
    updated = auth_service.change_own_password(
        db,
        user=current_user,
        current_password=payload.current_password,
        new_password=payload.new_password,
    )
    return success_response(
        UserResponse.model_validate(updated).model_dump(mode="json"),
        get_request_id(request),
    )
