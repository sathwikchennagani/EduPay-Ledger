"""Unit tests for structural/business validation, Decimal formatting, and canonical request hashing."""

import uuid
from decimal import Decimal

import pytest

from app.core.config import Settings
from app.exceptions.codes import AppError, ErrorCode
from app.services.idempotency_service import compute_request_hash
from app.services.validation_service import (
    format_money,
    parse_raw_json_object,
    validate_business_rules,
    validate_structural_request,
)


def _settings() -> Settings:
    return Settings(
        _env_file=None,
        database_url="postgresql+psycopg://ledger_app:pass@localhost:5432/ledger_db",
        jwt_secret_key="q" * 48,
    )


def _valid_payload(uid: uuid.UUID, **overrides) -> dict:
    base = {
        "client_txn_id": "TXN-20261221-ABCD1234",
        "user_id": str(uid),
        "amount": "100.00",
        "currency": "USD",
        "simulation_mode": "SUCCESS",
    }
    base.update(overrides)
    return base


def test_parse_raw_json_rejects_nan_and_infinity() -> None:
    for raw in [b'{"amount": NaN}', b'{"amount": Infinity}', b'{"amount": -Infinity}', b"[1,2,3]"]:
        with pytest.raises(AppError) as exc:
            parse_raw_json_object(raw)
        assert exc.value.code == ErrorCode.ERR_002

    with pytest.raises(AppError) as exc:
        parse_raw_json_object(b"   ")
    assert exc.value.code == ErrorCode.ERR_001


def test_structural_validation_codes() -> None:
    uid = uuid.uuid4()
    other = uuid.uuid4()

    # Missing/invalid Idempotency-Key
    with pytest.raises(AppError) as exc:
        validate_structural_request(
            idempotency_key_header=None, payload=_valid_payload(uid), authenticated_user_id=uid
        )
    assert exc.value.code == ErrorCode.ERR_001

    for bad_key in ["short", "bad key spaces", "x" * 129, "bad@key!"]:
        with pytest.raises(AppError) as exc:
            validate_structural_request(
                idempotency_key_header=bad_key, payload=_valid_payload(uid), authenticated_user_id=uid
            )
        assert exc.value.code == ErrorCode.ERR_002

    # Unknown field
    with pytest.raises(AppError) as exc:
        validate_structural_request(
            idempotency_key_header="valid-key-001",
            payload=_valid_payload(uid, extra_field="nope"),
            authenticated_user_id=uid,
        )
    assert exc.value.code == ErrorCode.ERR_002

    # Missing required field
    p = _valid_payload(uid)
    del p["currency"]
    with pytest.raises(AppError) as exc:
        validate_structural_request(
            idempotency_key_header="valid-key-001", payload=p, authenticated_user_id=uid
        )
    assert exc.value.code == ErrorCode.ERR_001

    # Invalid client_txn_id (lowercase & impossible date)
    for bad_tid in ["TXN-20261221-abcd1234", "BAD-20261221-ABCD1234", "TXN-20260230-ABCD1234"]:
        with pytest.raises(AppError) as exc:
            validate_structural_request(
                idempotency_key_header="valid-key-001",
                payload=_valid_payload(uid, client_txn_id=bad_tid),
                authenticated_user_id=uid,
            )
        assert exc.value.code == ErrorCode.ERR_003

    # user_id mismatch -> ERR_004 (403)
    with pytest.raises(AppError) as exc:
        validate_structural_request(
            idempotency_key_header="valid-key-001",
            payload=_valid_payload(other),
            authenticated_user_id=uid,
        )
    assert exc.value.code == ErrorCode.ERR_004
    assert exc.value.http_status == 403

    # Non-string amount, scientific notation, commas, excess NUMERIC(20,6) digits -> ERR_002
    for bad_amt in [100, 10.5, "1e5", "1,000.00", " 10.00", "10.1234567", "123456789012345.00"]:
        with pytest.raises(AppError) as exc:
            validate_structural_request(
                idempotency_key_header="valid-key-001",
                payload=_valid_payload(uid, amount=bad_amt),
                authenticated_user_id=uid,
            )
        assert exc.value.code == ErrorCode.ERR_002


def test_request_hash_normalization_and_distinction() -> None:
    uid = uuid.uuid4()
    r1 = validate_structural_request(
        idempotency_key_header="valid-key-001",
        payload=_valid_payload(uid, amount="10", currency="usd"),
        authenticated_user_id=uid,
    )
    r2 = validate_structural_request(
        idempotency_key_header="valid-key-001",
        payload=_valid_payload(uid, amount="10.00", currency="USD", description=None),
        authenticated_user_id=uid,
    )
    r3 = validate_structural_request(
        idempotency_key_header="valid-key-001",
        payload=_valid_payload(uid, amount="10.0", currency="Usd"),
        authenticated_user_id=uid,
    )
    assert compute_request_hash(r1) == compute_request_hash(r2) == compute_request_hash(r3)

    r_diff = validate_structural_request(
        idempotency_key_header="valid-key-001",
        payload=_valid_payload(uid, amount="10.01", currency="USD"),
        authenticated_user_id=uid,
    )
    assert compute_request_hash(r1) != compute_request_hash(r_diff)


def test_business_validation_codes_and_money_formatting() -> None:
    cfg = _settings()
    assert validate_business_rules(amount=Decimal("0"), raw_amount="0", currency="USD", settings=cfg)[0] == ErrorCode.ERR_007
    assert validate_business_rules(amount=Decimal("-1"), raw_amount="-1", currency="USD", settings=cfg)[0] == ErrorCode.ERR_007
    assert validate_business_rules(amount=Decimal("10.123"), raw_amount="10.123", currency="USD", settings=cfg)[0] == ErrorCode.ERR_008
    assert validate_business_rules(amount=Decimal("10.000"), raw_amount="10.000", currency="USD", settings=cfg)[0] == ErrorCode.ERR_008
    assert validate_business_rules(amount=Decimal("10"), raw_amount="10", currency="JPY", settings=cfg)[0] == ErrorCode.ERR_009
    assert validate_business_rules(amount=Decimal("10000.01"), raw_amount="10000.01", currency="USD", settings=cfg)[0] == ErrorCode.ERR_010
    assert validate_business_rules(amount=Decimal("10000.00"), raw_amount="10000.00", currency="USD", settings=cfg) is None

    assert format_money(Decimal("100.000000")) == "100.00"
    assert format_money(Decimal("10.500000")) == "10.50"
    assert format_money(Decimal("10.123000")) == "10.123"
    assert format_money(Decimal("0.000000")) == "0.00"
