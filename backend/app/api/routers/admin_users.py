"""Admin user management routes (HTTP layer only)."""

import uuid
from typing import Any

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy.orm import Session

from app.api.dependencies import require_admin
from app.core.database import get_db
from app.exceptions.handlers import get_request_id
from app.models.user import User
from app.schemas.auth import AdminUpdateUserRequest, UserResponse
from app.schemas.envelope import success_response
from app.services import auth_service

router = APIRouter(prefix="/admin/users", tags=["admin"])


@router.get("")
def admin_list_users(
    request: Request,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    db: Session = Depends(get_db),
    _admin: User = Depends(require_admin),
) -> dict[str, Any]:
    users, total = auth_service.list_users(db, page=page, page_size=page_size)
    return success_response(
        {
            "items": [UserResponse.model_validate(u).model_dump(mode="json") for u in users],
            "total": total,
            "page": page,
            "page_size": page_size,
        },
        get_request_id(request),
    )


@router.patch("/{user_id}")
def admin_patch_user(
    user_id: uuid.UUID,
    payload: AdminUpdateUserRequest,
    request: Request,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
) -> dict[str, Any]:
    updated = auth_service.admin_update_user_active(
        db,
        actor=admin,
        target_user_id=user_id,
        is_active=payload.is_active,
    )
    return success_response(
        UserResponse.model_validate(updated).model_dump(mode="json"),
        get_request_id(request),
    )
