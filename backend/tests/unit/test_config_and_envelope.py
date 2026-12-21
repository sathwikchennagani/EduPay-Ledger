"""Unit tests for fail-fast configuration and the standard error envelope."""

from decimal import Decimal

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import BaseModel, ValidationError

from app.core.config import Settings
from app.exceptions.codes import AppError, ErrorCode
from app.exceptions.handlers import register_exception_handlers


def test_settings_fails_when_jwt_secret_missing(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("JWT_SECRET_KEY", raising=False)
    monkeypatch.setenv("DATABASE_URL", "postgresql+psycopg://ledger_app:pass@localhost:5432/ledger_db")
    with pytest.raises(ValidationError):
        Settings(_env_file=None)


def test_settings_fails_when_jwt_secret_too_short(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("JWT_SECRET_KEY", "short-secret")
    monkeypatch.setenv("DATABASE_URL", "postgresql+psycopg://ledger_app:pass@localhost:5432/ledger_db")
    with pytest.raises(ValidationError):
        Settings(_env_file=None)


def test_settings_rejects_sqlite_url(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("JWT_SECRET_KEY", "x" * 48)
    monkeypatch.setenv("DATABASE_URL", "sqlite:///./forbidden.db")
    with pytest.raises(ValidationError):
        Settings(_env_file=None)


def test_settings_currency_limits_are_decimal(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("JWT_SECRET_KEY", "x" * 48)
    monkeypatch.setenv("DATABASE_URL", "postgresql+psycopg://ledger_app:pass@localhost:5432/ledger_db")
    settings = Settings(_env_file=None)
    assert all(isinstance(v, Decimal) for v in settings.currency_limits.values())
    assert set(settings.currency_limits.keys()) == {"INR", "USD", "EUR", "GBP"}


def test_validation_error_envelope_overrides_fastapi_default() -> None:
    app = FastAPI()
    register_exception_handlers(app)

    class Payload(BaseModel):
        amount: str

    @app.post("/echo")
    def echo(payload: Payload) -> dict:
        return {"amount": payload.amount}

    client = TestClient(app)
    res_missing = client.post("/echo", json={})
    assert res_missing.status_code == 400
    body = res_missing.json()
    assert body["success"] is False
    assert body["data"] is None
    assert body["error"]["code"] == "ERR_001"
    assert isinstance(body["request_id"], str) and body["request_id"]

    res_bad = client.post("/echo", json={"amount": 123})
    assert res_bad.status_code == 400
    assert res_bad.json()["error"]["code"] == "ERR_002"


def test_app_error_envelope_format() -> None:
    app = FastAPI()
    register_exception_handlers(app)

    @app.get("/boom")
    def boom() -> None:
        raise AppError(ErrorCode.ERR_005, "Conflict", http_status=409, details={"key": "abc"})

    client = TestClient(app)
    res = client.get("/boom")
    assert res.status_code == 409
    assert res.headers.get("X-Request-ID") == res.json()["request_id"]
    assert res.json() == {
        "success": False,
        "data": None,
        "error": {"code": "ERR_005", "message": "Conflict", "details": {"key": "abc"}},
        "request_id": res.json()["request_id"],
    }
