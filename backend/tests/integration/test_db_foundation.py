"""Integration tests proving migrations, constraints, triggers, and least-privilege role enforcement."""

import uuid
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import Engine, inspect, text
from sqlalchemy.exc import DBAPIError, IntegrityError, ProgrammingError

from app.core.config import Settings
from app.main import create_app

BACKEND_DIR = Path(__file__).resolve().parent.parent.parent
pytestmark = pytest.mark.integration


def _make_user(engine: Engine, email: str | None = None, role: str = "USER") -> uuid.UUID:
    uid = uuid.uuid4()
    addr = email or f"user-{uid.hex[:8]}@example.com"
    with engine.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO users (id, email, password_hash, role, is_active) "
                "VALUES (:id, :email, 'argon2_placeholder_hash', :role, true)"
            ),
            {"id": uid, "email": addr, "role": role},
        )
    return uid


def _make_transaction(
    engine: Engine,
    user_id: uuid.UUID,
    *,
    client_txn_id: str | None = None,
    amount: Decimal = Decimal("100.00"),
    currency: str = "USD",
    simulation_mode: str = "SUCCESS",
    status: str = "RECEIVED",
    event_count: int = 1,
    last_event_hash: str | None = None,
    rejection_code: str | None = None,
    rejection_reason: str | None = None,
) -> uuid.UUID:
    tid = uuid.uuid4()
    ctxn = client_txn_id or f"TXN-20261221-{tid.hex[:8].upper()}"
    ehash = last_event_hash or ("a" * 64)
    with engine.begin() as conn:
        conn.execute(
            text(
                """
                INSERT INTO transactions (
                    id, user_id, client_txn_id, amount, currency, description,
                    simulation_mode, status, rejection_code, rejection_reason,
                    last_event_hash, event_count
                ) VALUES (
                    :id, :user_id, :client_txn_id, :amount, :currency, 'test',
                    :simulation_mode, :status, :rejection_code, :rejection_reason,
                    :last_event_hash, :event_count
                )
                """
            ),
            {
                "id": tid,
                "user_id": user_id,
                "client_txn_id": ctxn,
                "amount": amount,
                "currency": currency,
                "simulation_mode": simulation_mode,
                "status": status,
                "rejection_code": rejection_code,
                "rejection_reason": rejection_reason,
                "last_event_hash": ehash,
                "event_count": event_count,
            },
        )
    return tid


def _transition(
    engine: Engine,
    tx_id: uuid.UUID,
    new_status: str,
    new_event_count: int,
    new_hash: str,
    rejection_code: str | None = None,
    rejection_reason: str | None = None,
) -> None:
    with engine.begin() as conn:
        conn.execute(
            text(
                """
                UPDATE transactions
                SET status = :status,
                    event_count = :event_count,
                    last_event_hash = :hash,
                    rejection_code = :rejection_code,
                    rejection_reason = :rejection_reason,
                    updated_at = now()
                WHERE id = :id
                """
            ),
            {
                "id": tx_id,
                "status": new_status,
                "event_count": new_event_count,
                "hash": new_hash,
                "rejection_code": rejection_code,
                "rejection_reason": rejection_reason,
            },
        )


def test_alembic_downgrade_and_upgrade_clean(test_db_urls: tuple[str, str]) -> None:
    _, owner_url = test_db_urls
    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    cfg.set_main_option("sqlalchemy.url", owner_url)

    command.downgrade(cfg, "base")
    owner = create_engine_local(owner_url)
    try:
        tables_after_down = inspect(owner).get_table_names()
        assert set(tables_after_down) - {"alembic_version"} == set()
    finally:
        owner.dispose()

    command.upgrade(cfg, "head")
    owner = create_engine_local(owner_url)
    try:
        tables_after_up = set(inspect(owner).get_table_names())
        assert {
            "users",
            "transactions",
            "idempotency_keys",
            "ledger_events",
            "duplicate_attempts",
            "anomaly_alerts",
        }.issubset(tables_after_up)
    finally:
        owner.dispose()


def create_engine_local(url: str) -> Engine:
    from sqlalchemy import create_engine

    return create_engine(url, pool_pre_ping=True, connect_args={"options": "-c timezone=UTC"})


def test_health_endpoint_connects_as_app_role(test_db_urls: tuple[str, str]) -> None:
    app_url, _ = test_db_urls
    settings = Settings(
        _env_file=None,
        database_url=app_url,
        jwt_secret_key="z" * 48,
    )
    app = create_app(settings)
    with TestClient(app) as client:
        res = client.get("/api/v1/health")
    assert res.status_code == 200
    body = res.json()
    assert body["success"] is True
    assert body["data"] == {"status": "ok", "database": "connected", "simulation_only": True}
    assert body["error"] is None
    assert body["request_id"]


def test_user_email_unique_and_lowercase_check(app_engine: Engine, clean_tables: None) -> None:
    with pytest.raises(IntegrityError):
        _make_user(app_engine, email="Upper@Example.com")

    _make_user(app_engine, email="dup@example.com")
    with pytest.raises(IntegrityError):
        _make_user(app_engine, email="dup@example.com")


def test_transaction_insert_must_be_received(app_engine: Engine, clean_tables: None) -> None:
    uid = _make_user(app_engine)
    with pytest.raises(DBAPIError):
        _make_transaction(app_engine, uid, status="COMMITTED")


def test_transaction_unique_client_txn_per_user(app_engine: Engine, clean_tables: None) -> None:
    u1 = _make_user(app_engine)
    u2 = _make_user(app_engine)
    _make_transaction(app_engine, u1, client_txn_id="TXN-20261221-SAME0001")
    # Same client_txn_id for another user is allowed.
    _make_transaction(app_engine, u2, client_txn_id="TXN-20261221-SAME0001")
    # Duplicate for same user is rejected.
    with pytest.raises(IntegrityError):
        _make_transaction(app_engine, u1, client_txn_id="TXN-20261221-SAME0001")


def test_invalid_amount_storable_on_rejected_but_blocked_on_committed(
    app_engine: Engine, clean_tables: None
) -> None:
    uid = _make_user(app_engine)
    tx_neg = _make_transaction(app_engine, uid, amount=Decimal("-5.00"))
    # Rejecting with negative amount succeeds when rejection_code & rejection_reason are supplied.
    _transition(app_engine, tx_neg, "REJECTED", 2, "b" * 64, "ERR_007", "Amount must be positive.")

    # Trying to reject without reason fails CHECK constraint.
    tx_bad_rej = _make_transaction(app_engine, uid, amount=Decimal("0.00"))
    with pytest.raises(IntegrityError):
        _transition(app_engine, tx_bad_rej, "REJECTED", 2, "c" * 64, None, None)

    # Trying to commit non-positive amount fails CHECK constraint.
    tx_zero = _make_transaction(app_engine, uid, amount=Decimal("0.00"))
    _transition(app_engine, tx_zero, "VALIDATED", 2, "d" * 64)
    _transition(app_engine, tx_zero, "PROCESSING", 3, "e" * 64)
    with pytest.raises(IntegrityError):
        _transition(app_engine, tx_zero, "COMMITTED", 4, "f" * 64)


def test_immutable_columns_and_illegal_transitions_blocked(
    app_engine: Engine, clean_tables: None
) -> None:
    uid = _make_user(app_engine)
    tx_id = _make_transaction(app_engine, uid, amount=Decimal("50.00"))

    with pytest.raises(DBAPIError):
        with app_engine.begin() as conn:
            conn.execute(text("UPDATE transactions SET amount = 999.00 WHERE id = :id"), {"id": tx_id})

    with pytest.raises(DBAPIError):
        _transition(app_engine, tx_id, "COMMITTED", 2, "b" * 64)

    with pytest.raises(DBAPIError):
        _transition(app_engine, tx_id, "PROCESSING", 2, "b" * 64)

    _transition(app_engine, tx_id, "VALIDATED", 2, "b" * 64)
    with pytest.raises(DBAPIError):
        _transition(app_engine, tx_id, "RECEIVED", 3, "c" * 64)


def test_terminal_rows_cannot_be_updated_or_deleted(app_engine: Engine, clean_tables: None) -> None:
    uid = _make_user(app_engine)
    tx_id = _make_transaction(app_engine, uid, amount=Decimal("25.00"))
    _transition(app_engine, tx_id, "VALIDATED", 2, "b" * 64)
    _transition(app_engine, tx_id, "PROCESSING", 3, "c" * 64)
    _transition(app_engine, tx_id, "COMMITTED", 4, "d" * 64)

    with pytest.raises(DBAPIError):
        _transition(app_engine, tx_id, "REJECTED", 5, "e" * 64, "ERR_011", "Cannot mutate")

    with pytest.raises((DBAPIError, ProgrammingError)):
        with app_engine.begin() as conn:
            conn.execute(text("DELETE FROM transactions WHERE id = :id"), {"id": tx_id})


def test_ledger_events_append_only_under_app_role_and_owner_role(
    app_engine: Engine, owner_engine: Engine, clean_tables: None
) -> None:
    uid = _make_user(app_engine)
    tx_id = _make_transaction(app_engine, uid)
    eid = uuid.uuid4()
    with app_engine.begin() as conn:
        conn.execute(
            text(
                """
                INSERT INTO ledger_events (
                    event_id, transaction_id, sequence_no, previous_state, new_state,
                    reason_code, metadata, previous_hash, event_hash
                ) VALUES (
                    :eid, :tid, 1, NULL, 'RECEIVED', NULL, '{}'::jsonb, NULL, :ehash
                )
                """
            ),
            {"eid": eid, "tid": tx_id, "ehash": "a" * 64},
        )

    # Duplicate sequence_no blocked.
    with pytest.raises(IntegrityError):
        with app_engine.begin() as conn:
            conn.execute(
                text(
                    """
                    INSERT INTO ledger_events (
                        event_id, transaction_id, sequence_no, previous_state, new_state,
                        reason_code, metadata, previous_hash, event_hash
                    ) VALUES (
                        :eid, :tid, 1, NULL, 'RECEIVED', NULL, '{}'::jsonb, NULL, :ehash
                    )
                    """
                ),
                {"eid": uuid.uuid4(), "tid": tx_id, "ehash": "b" * 64},
            )

    # App role cannot UPDATE, DELETE, or TRUNCATE ledger_events (role grant + triggers).
    for stmt in [
        "UPDATE ledger_events SET reason_code = 'TAMPER'",
        "DELETE FROM ledger_events",
        "TRUNCATE TABLE ledger_events",
    ]:
        with pytest.raises((DBAPIError, ProgrammingError)):
            with app_engine.begin() as conn:
                conn.execute(text(stmt))

    # Even owner role is blocked by triggers unless explicitly altered.
    for stmt in [
        "UPDATE ledger_events SET reason_code = 'TAMPER'",
        "DELETE FROM ledger_events",
        "TRUNCATE TABLE ledger_events",
    ]:
        with pytest.raises(DBAPIError):
            with owner_engine.begin() as conn:
                conn.execute(text(stmt))


def test_idempotency_key_constraints_and_deferred_txn_check(
    app_engine: Engine, clean_tables: None
) -> None:
    uid = _make_user(app_engine)
    tx_id = _make_transaction(app_engine, uid)

    # Committing an idempotency key without transaction_id fails deferred trigger.
    with pytest.raises(DBAPIError):
        with app_engine.begin() as conn:
            conn.execute(
                text(
                    """
                    INSERT INTO idempotency_keys (id, user_id, idempotency_key, request_hash, transaction_id)
                    VALUES (:id, :uid, 'key-missing-txn', :rhash, NULL)
                    """
                ),
                {"id": uuid.uuid4(), "uid": uid, "rhash": "1" * 64},
            )

    # Inserting NULL then updating before commit succeeds!
    kid = uuid.uuid4()
    with app_engine.begin() as conn:
        conn.execute(
            text(
                """
                INSERT INTO idempotency_keys (id, user_id, idempotency_key, request_hash, transaction_id)
                VALUES (:id, :uid, 'key-valid-001', :rhash, NULL)
                """
            ),
            {"id": kid, "uid": uid, "rhash": "1" * 64},
        )
        conn.execute(
            text("UPDATE idempotency_keys SET transaction_id = :tid WHERE id = :id"),
            {"tid": tx_id, "id": kid},
        )

    # Reusing (user_id, idempotency_key) blocked.
    tx2 = _make_transaction(app_engine, uid)
    with pytest.raises(IntegrityError):
        with app_engine.begin() as conn:
            conn.execute(
                text(
                    """
                    INSERT INTO idempotency_keys (id, user_id, idempotency_key, request_hash, transaction_id)
                    VALUES (:id, :uid, 'key-valid-001', :rhash, :tid)
                    """
                ),
                {"id": uuid.uuid4(), "uid": uid, "rhash": "2" * 64, "tid": tx2},
            )


def test_anomaly_alert_partial_unique_indexes(app_engine: Engine, clean_tables: None) -> None:
    uid = _make_user(app_engine)
    tx1 = _make_transaction(app_engine, uid)
    tx2 = _make_transaction(app_engine, uid)
    w = datetime(2026, 12, 21, 6, 0, 0, tzinfo=timezone.utc)

    # Two distinct LARGE_AMOUNT transactions in same window allowed.
    with app_engine.begin() as conn:
        for tx in (tx1, tx2):
            conn.execute(
                text(
                    """
                    INSERT INTO anomaly_alerts (id, user_id, transaction_id, rule_code, severity, details, window_start)
                    VALUES (:id, :uid, :tid, 'LARGE_AMOUNT', 'MEDIUM', '{}'::jsonb, :w)
                    """
                ),
                {"id": uuid.uuid4(), "uid": uid, "tid": tx, "w": w},
            )

    # Duplicate LARGE_AMOUNT for same transaction blocked.
    with pytest.raises(IntegrityError):
        with app_engine.begin() as conn:
            conn.execute(
                text(
                    """
                    INSERT INTO anomaly_alerts (id, user_id, transaction_id, rule_code, severity, details, window_start)
                    VALUES (:id, :uid, :tid, 'LARGE_AMOUNT', 'MEDIUM', '{}'::jsonb, :w)
                    """
                ),
                {"id": uuid.uuid4(), "uid": uid, "tid": tx1, "w": w},
            )

    # Window rule duplicate blocked.
    with app_engine.begin() as conn:
        conn.execute(
            text(
                """
                INSERT INTO anomaly_alerts (id, user_id, transaction_id, rule_code, severity, details, window_start)
                VALUES (:id, :uid, NULL, 'EXCESSIVE_FAILURES', 'HIGH', '{}'::jsonb, :w)
                """
            ),
            {"id": uuid.uuid4(), "uid": uid, "w": w},
        )
    with pytest.raises(IntegrityError):
        with app_engine.begin() as conn:
            conn.execute(
                text(
                    """
                    INSERT INTO anomaly_alerts (id, user_id, transaction_id, rule_code, severity, details, window_start)
                    VALUES (:id, :uid, NULL, 'EXCESSIVE_FAILURES', 'HIGH', '{}'::jsonb, :w)
                    """
                ),
                {"id": uuid.uuid4(), "uid": uid, "w": w},
            )
