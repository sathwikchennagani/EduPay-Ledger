"""Authentication, user profile, and multi-worker rate-limiting service."""

import uuid
from datetime import datetime, timedelta, timezone

from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.security import create_access_token, hash_password, verify_password
from app.exceptions.codes import AppError, ErrorCode
from app.models.login_attempt import LoginAttempt
from app.models.user import User


def register_user(db: Session, *, email: str, password: str) -> User:
    """Public registration always creates a USER account."""
    user = User(
        id=uuid.uuid4(),
        email=email.strip().lower(),
        password_hash=hash_password(password),
        role="USER",
        is_active=True,
    )
    db.add(user)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise AppError(
            code=ErrorCode.RES_002,
            message="An account with this email already exists.",
            http_status=409,
        ) from exc
    db.refresh(user)
    return user


def _check_login_rate_limit(
    db: Session,
    *,
    email: str,
    client_ip: str,
    settings: Settings,
) -> None:
    window_start = datetime.now(timezone.utc) - timedelta(seconds=settings.login_rate_limit_window_seconds)
    stmt = select(func.count(LoginAttempt.id)).where(
        LoginAttempt.succeeded.is_(False),
        LoginAttempt.created_at >= window_start,
        or_(LoginAttempt.email == email, LoginAttempt.client_ip == client_ip),
    )
    recent_failures = int(db.execute(stmt).scalar_one())
    if recent_failures >= settings.login_rate_limit_max_attempts:
        raise AppError(
            code=ErrorCode.AUTH_005,
            message="Too many failed login attempts. Please try again later.",
            http_status=429,
        )


def _record_login_attempt(db: Session, *, email: str, client_ip: str, succeeded: bool) -> None:
    attempt = LoginAttempt(
        id=uuid.uuid4(),
        email=email,
        client_ip=client_ip[:64],
        succeeded=succeeded,
    )
    db.add(attempt)
    db.commit()


def authenticate_user(
    db: Session,
    *,
    email: str,
    password: str,
    client_ip: str,
    settings: Settings,
) -> tuple[str, int, User]:
    """Authenticate a user with DB-backed rate limiting and Argon2id verification."""
    norm_email = email.strip().lower()
    _check_login_rate_limit(db, email=norm_email, client_ip=client_ip, settings=settings)

    user = db.execute(select(User).where(User.email == norm_email)).scalar_one_or_none()
    if user is None or not verify_password(user.password_hash, password):
        _record_login_attempt(db, email=norm_email, client_ip=client_ip, succeeded=False)
        raise AppError(
            code=ErrorCode.AUTH_003,
            message="Invalid email or password.",
            http_status=401,
        )

    if not user.is_active:
        _record_login_attempt(db, email=norm_email, client_ip=client_ip, succeeded=False)
        raise AppError(
            code=ErrorCode.AUTH_004,
            message="Account is inactive.",
            http_status=403,
        )

    _record_login_attempt(db, email=norm_email, client_ip=client_ip, succeeded=True)
    token, expires_in = create_access_token(user_id=user.id, role=user.role, settings=settings)
    return token, expires_in, user


def change_own_password(
    db: Session,
    *,
    user: User,
    current_password: str,
    new_password: str,
) -> User:
    managed = db.execute(select(User).where(User.id == user.id)).scalar_one()
    if not verify_password(managed.password_hash, current_password):
        db.rollback()
        raise AppError(
            code=ErrorCode.AUTH_003,
            message="Current password is incorrect.",
            http_status=401,
        )
    managed.password_hash = hash_password(new_password)
    db.commit()
    db.refresh(managed)
    return managed


def list_users(db: Session, *, page: int, page_size: int) -> tuple[list[User], int]:
    total = int(db.execute(select(func.count(User.id))).scalar_one())
    offset = (page - 1) * page_size
    rows = (
        db.execute(select(User).order_by(User.created_at.desc()).offset(offset).limit(page_size))
        .scalars()
        .all()
    )
    return list(rows), total


def admin_update_user_active(
    db: Session,
    *,
    actor: User,
    target_user_id: uuid.UUID,
    is_active: bool,
) -> User:
    if actor.id == target_user_id and not is_active:
        raise AppError(
            code=ErrorCode.ERR_002,
            message="Admins cannot deactivate their own account.",
            http_status=400,
        )
    target = db.execute(select(User).where(User.id == target_user_id)).scalar_one_or_none()
    if target is None:
        raise AppError(
            code=ErrorCode.RES_001,
            message="User not found.",
            http_status=404,
        )
    target.is_active = is_active
    db.commit()
    db.refresh(target)
    return target
