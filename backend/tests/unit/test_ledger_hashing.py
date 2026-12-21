"""Unit tests for canonical ledger event hashing and state-machine rules."""

import uuid
from datetime import datetime, timezone
from decimal import Decimal

import pytest

from app.services.ledger_service import (
    ALLOWED_TRANSITIONS,
    compute_event_hash,
    format_utc_timestamp,
    sanitize_metadata,
)


def test_event_hash_is_deterministic_and_sensitive_to_every_field() -> None:
    base_kwargs = {
        "event_id": uuid.UUID("11111111-1111-1111-1111-111111111111"),
        "transaction_id": uuid.UUID("22222222-2222-2222-2222-222222222222"),
        "sequence_no": 2,
        "previous_state": "RECEIVED",
        "new_state": "VALIDATED",
        "reason_code": "OK",
        "event_metadata": {"amount": "10.00", "currency": "USD"},
        "created_at": datetime(2026, 12, 21, 6, 30, 0, 123456, tzinfo=timezone.utc),
        "previous_hash": "a" * 64,
    }
    base_hash = compute_event_hash(**base_kwargs)
    assert len(base_hash) == 64
    assert base_hash == compute_event_hash(**base_kwargs)

    mutations = [
        ("event_id", uuid.UUID("33333333-3333-3333-3333-333333333333")),
        ("transaction_id", uuid.UUID("44444444-4444-4444-4444-444444444444")),
        ("sequence_no", 3),
        ("previous_state", "VALIDATED"),
        ("new_state", "PROCESSING"),
        ("reason_code", "OTHER"),
        ("event_metadata", {"amount": "10.01", "currency": "USD"}),
        ("created_at", datetime(2026, 12, 21, 6, 30, 0, 123457, tzinfo=timezone.utc)),
        ("previous_hash", "b" * 64),
    ]
    for key, val in mutations:
        altered = dict(base_kwargs)
        altered[key] = val
        assert compute_event_hash(**altered) != base_hash, f"Hash did not change when {key} mutated"


def test_sanitize_metadata_forbids_float_and_stringifies_decimal() -> None:
    assert sanitize_metadata({"amt": Decimal("12.50")}) == {"amt": "12.50"}
    with pytest.raises(ValueError):
        sanitize_metadata({"amt": 12.5})
    with pytest.raises(ValueError):
        sanitize_metadata({"nested": [1.23]})


def test_format_utc_timestamp_microseconds() -> None:
    dt = datetime(2026, 12, 21, 12, 0, 0, 5, tzinfo=timezone.utc)
    assert format_utc_timestamp(dt) == "2026-12-21T12:00:00.000005Z"


def test_allowed_transitions_matrix() -> None:
    assert ALLOWED_TRANSITIONS["RECEIVED"] == {"VALIDATED", "REJECTED"}
    assert ALLOWED_TRANSITIONS["VALIDATED"] == {"PROCESSING", "REJECTED"}
    assert ALLOWED_TRANSITIONS["PROCESSING"] == {"COMMITTED", "REJECTED"}
    assert ALLOWED_TRANSITIONS["COMMITTED"] == set()
    assert ALLOWED_TRANSITIONS["REJECTED"] == set()
