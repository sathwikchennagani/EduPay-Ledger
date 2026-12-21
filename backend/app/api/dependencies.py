"""Reusable FastAPI dependencies for authentication and role enforcement."""

import uuid

from fastapi import Depends, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.core.security import decode_access_token
from app.exceptions.codes import AppError, ErrorCode
from app.models.user import User


def get_app_settings(request: Request) -> Settings:
    settings = getattr(request.app.state, "settings", None)
    return settings if isinstance(settings, Settings) else get_settings()


def _extract_bearer_token(request: Request) -> str:
    auth_header = request.headers.get("Authorization")
    if not auth_header:
        raise AppError(ErrorCode.AUTH_001, "Missing Authorization header.", http_status=401)
    parts = auth_header.split(" ", 1)
    if len(parts) != 2 or parts[0].lower() != "bearer" or not parts[1].strip():
        raise AppError(ErrorCode.AUTH_001, "Malformed Authorization header.", http_status=401)
    return parts[1].strip()


def get_current_user(
    request: Request,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_app_settings),
) -> User:
    token = _extract_bearer_token(request)
    payload = decode_access_token(token, settings)
    user_id = uuid.UUID(str(payload["sub"]))

    user = db.execute(select(User).where(User.id == user_id)).scalar_one_or_none()
    if user is None:
        db.rollback()
        raise AppError(ErrorCode.AUTH_001, "Authentication user not found.", http_status=401)
    if not user.is_active:
        db.rollback()
        raise AppError(ErrorCode.AUTH_004, "Account is inactive.", http_status=403)
    # Detach and end the read-only auth transaction so we never sit idle-in-transaction
    # holding an AccessShareLock on `users` while the handler processes the request.
    db.expunge(user)
    db.rollback()
    return user


def require_admin(current_user: User = Depends(get_current_user)) -> User:
    if current_user.role != "ADMIN":
        raise AppError(ErrorCode.PERM_001, "Admin privileges are required.", http_status=403)
    return current_user
