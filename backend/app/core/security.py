"""Argon2id password hashing and fixed-algorithm JWT helpers."""

import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError
from jwt import ExpiredSignatureError, InvalidTokenError

from app.core.config import Settings
from app.exceptions.codes import AppError, ErrorCode

_password_hasher = PasswordHasher()  # Argon2id defaults recommended by argon2-cffi


def hash_password(plain_password: str) -> str:
    return _password_hasher.hash(plain_password)


def verify_password(password_hash: str, plain_password: str) -> bool:
    try:
        return _password_hasher.verify(password_hash, plain_password)
    except (VerifyMismatchError, VerificationError, InvalidHashError):
        return False


def create_access_token(
    *,
    user_id: uuid.UUID,
    role: str,
    settings: Settings,
    expires_delta: timedelta | None = None,
) -> tuple[str, int]:
    """Create a short-lived signed JWT using the configured pinned algorithm.

    Returns (encoded_token, expires_in_seconds).
    """
    now = datetime.now(timezone.utc)
    delta = expires_delta if expires_delta is not None else timedelta(minutes=settings.jwt_expire_minutes)
    exp = now + delta
    payload: dict[str, Any] = {
        "sub": str(user_id),
        "role": role,
        "iat": int(now.timestamp()),
        "exp": int(exp.timestamp()),
        "jti": str(uuid.uuid4()),
    }
    token = jwt.encode(payload, settings.jwt_secret_key, algorithm=settings.jwt_algorithm)
    return token, max(0, int(delta.total_seconds()))


def decode_access_token(token: str, settings: Settings) -> dict[str, Any]:
    """Verify JWT signature and expiration using the pinned algorithm only."""
    try:
        payload = jwt.decode(
            token,
            settings.jwt_secret_key,
            algorithms=[settings.jwt_algorithm],
            options={"require": ["sub", "role", "iat", "exp", "jti"]},
        )
    except ExpiredSignatureError as exc:
        raise AppError(ErrorCode.AUTH_002, "Authentication token has expired.", http_status=401) from exc
    except InvalidTokenError as exc:
        raise AppError(ErrorCode.AUTH_001, "Invalid authentication token.", http_status=401) from exc

    sub = payload.get("sub")
    try:
        uuid.UUID(str(sub))
    except (ValueError, TypeError) as exc:
        raise AppError(ErrorCode.AUTH_001, "Invalid token subject.", http_status=401) from exc
    return payload
