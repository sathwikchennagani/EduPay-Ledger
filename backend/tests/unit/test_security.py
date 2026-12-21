"""Unit tests for Argon2id password hashing and fixed-algorithm JWT validation."""

import base64
import json
import uuid
from datetime import timedelta

import jwt
import pytest

from app.core.config import Settings
from app.core.security import create_access_token, decode_access_token, hash_password, verify_password
from app.exceptions.codes import AppError, ErrorCode


def _settings(secret: str = "a" * 48) -> Settings:
    return Settings(
        _env_file=None,
        database_url="postgresql+psycopg://ledger_app:pass@localhost:5432/ledger_db",
        jwt_secret_key=secret,
        jwt_algorithm="HS256",
        jwt_expire_minutes=30,
    )


def test_argon2id_hashing_and_verification() -> None:
    hashed = hash_password("StrongPass!123")
    assert hashed.startswith("$argon2id$")
    assert "StrongPass!123" not in hashed
    assert verify_password(hashed, "StrongPass!123") is True
    assert verify_password(hashed, "WrongPass!123") is False
    assert verify_password("not-a-valid-hash", "StrongPass!123") is False


def test_jwt_round_trip() -> None:
    cfg = _settings()
    uid = uuid.uuid4()
    token, expires_in = create_access_token(user_id=uid, role="USER", settings=cfg)
    assert expires_in == 1800
    payload = decode_access_token(token, cfg)
    assert payload["sub"] == str(uid)
    assert payload["role"] == "USER"


def test_expired_jwt_raises_auth_002() -> None:
    cfg = _settings()
    token, _ = create_access_token(
        user_id=uuid.uuid4(),
        role="USER",
        settings=cfg,
        expires_delta=timedelta(seconds=-10),
    )
    with pytest.raises(AppError) as exc_info:
        decode_access_token(token, cfg)
    assert exc_info.value.code == ErrorCode.AUTH_002
    assert exc_info.value.http_status == 401


def test_tampered_and_wrong_secret_jwt_rejected() -> None:
    cfg = _settings("a" * 48)
    other = _settings("b" * 48)
    token, _ = create_access_token(user_id=uuid.uuid4(), role="USER", settings=cfg)

    with pytest.raises(AppError) as exc_info:
        decode_access_token(token, other)
    assert exc_info.value.code == ErrorCode.AUTH_001

    parts = token.split(".")
    payload_bytes = base64.urlsafe_b64decode(parts[1] + "==")
    data = json.loads(payload_bytes)
    data["role"] = "ADMIN"
    forged_payload = base64.urlsafe_b64encode(json.dumps(data).encode()).rstrip(b"=").decode()
    forged = f"{parts[0]}.{forged_payload}.{parts[2]}"

    with pytest.raises(AppError) as exc_info:
        decode_access_token(forged, cfg)
    assert exc_info.value.code == ErrorCode.AUTH_001


def test_alg_none_jwt_rejected() -> None:
    cfg = _settings()
    header = base64.urlsafe_b64encode(b'{"alg":"none","typ":"JWT"}').rstrip(b"=").decode()
    payload = base64.urlsafe_b64encode(
        json.dumps({"sub": str(uuid.uuid4()), "role": "ADMIN", "iat": 1, "exp": 9999999999, "jti": "x"}).encode()
    ).rstrip(b"=").decode()
    unsigned = f"{header}.{payload}."

    with pytest.raises(AppError) as exc_info:
        decode_access_token(unsigned, cfg)
    assert exc_info.value.code == ErrorCode.AUTH_001

    # Also reject token signed with a different HS algorithm than configured HS256.
    hs512_token = jwt.encode(
        {"sub": str(uuid.uuid4()), "role": "ADMIN", "iat": 1, "exp": 9999999999, "jti": "y"},
        cfg.jwt_secret_key,
        algorithm="HS512",
    )
    with pytest.raises(AppError) as exc_info:
        decode_access_token(hs512_token, cfg)
    assert exc_info.value.code == ErrorCode.AUTH_001
