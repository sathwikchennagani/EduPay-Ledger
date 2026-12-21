"""Integration tests for state machine transitions, atomic rollbacks, and tamper detection."""

import os
import subprocess
import sys
import uuid
from decimal import Decimal
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, select, text
from sqlalchemy.orm import sessionmaker

from app.core.config import Settings
from app.exceptions.codes import AppError
from app.main import create_app
from app.models.ledger import LedgerEvent
from app.models.transaction import Transaction
from app.services.auth_service import register_user
from app.services.ledger_service import (
    create_received_transaction,
    transition_transaction,
    verify_ledger,
)
from scripts.create_admin import create_admin_user

BACKEND_DIR = Path(__file__).resolve().parent.parent.parent
pytestmark = pytest.mark.integration


def _session_factory(engine: Engine):
    return sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)


def _new_user_id(engine: Engine, email: str | None = None) -> uuid.UUID:
    with _session_factory(engine)() as db:
        u = register_user(db, email=email or f"u-{uuid.uuid4().hex[:8]}@example.com", password="Password123!")
        return u.id


def test_all_legal_transition_paths_write_chained_events(app_engine: Engine, clean_tables: None) -> None:
    uid = _new_user_id(app_engine)
    factory = _session_factory(app_engine)

    with factory() as db:
        # Path 1: RECEIVED -> VALIDATED -> PROCESSING -> COMMITTED (4 events)
        tx1, _ = create_received_transaction(
            db,
            user_id=uid,
            client_txn_id=f"TXN-20261221-{uuid.uuid4().hex[:8].upper()}",
            amount=Decimal("100.00"),
            currency="USD",
            description="happy path",
            simulation_mode="SUCCESS",
        )
        transition_transaction(db, tx1, new_state="VALIDATED", reason_code="VALID")
        transition_transaction(db, tx1, new_state="PROCESSING", reason_code="DISPATCHED")
        transition_transaction(db, tx1, new_state="COMMITTED", reason_code="COMMITTED")

        # Path 2: RECEIVED -> REJECTED (2 events)
        tx2, _ = create_received_transaction(
            db,
            user_id=uid,
            client_txn_id=f"TXN-20261221-{uuid.uuid4().hex[:8].upper()}",
            amount=Decimal("-10.00"),
            currency="USD",
            description="neg",
            simulation_mode="SUCCESS",
        )
        transition_transaction(
            db, tx2, new_state="REJECTED", reason_code="ERR_007", rejection_reason="Amount not positive."
        )

        # Path 3: RECEIVED -> VALIDATED -> REJECTED (3 events)
        tx3, _ = create_received_transaction(
            db,
            user_id=uid,
            client_txn_id=f"TXN-20261221-{uuid.uuid4().hex[:8].upper()}",
            amount=Decimal("50.00"),
            currency="USD",
            description="val reject",
            simulation_mode="SUCCESS",
        )
        transition_transaction(db, tx3, new_state="VALIDATED", reason_code="VALID")
        transition_transaction(
            db, tx3, new_state="REJECTED", reason_code="ERR_010", rejection_reason="Rejected after validation."
        )

        # Path 4: RECEIVED -> VALIDATED -> PROCESSING -> REJECTED (4 events)
        tx4, _ = create_received_transaction(
            db,
            user_id=uid,
            client_txn_id=f"TXN-20261221-{uuid.uuid4().hex[:8].upper()}",
            amount=Decimal("25.00"),
            currency="USD",
            description="proc fail",
            simulation_mode="PROCESSING_FAILURE",
        )
        transition_transaction(db, tx4, new_state="VALIDATED", reason_code="VALID")
        transition_transaction(db, tx4, new_state="PROCESSING", reason_code="DISPATCHED")
        transition_transaction(
            db, tx4, new_state="REJECTED", reason_code="ERR_011", rejection_reason="Simulated processing failure."
        )

        db.commit()

        report = verify_ledger(db)
        assert report["valid"] is True
        assert report["transactions_checked"] == 4
        assert report["events_checked"] == 4 + 2 + 3 + 4
        assert report["first_broken_event"] is None


def test_illegal_transitions_fail_via_service(app_engine: Engine, clean_tables: None) -> None:
    uid = _new_user_id(app_engine)
    factory = _session_factory(app_engine)

    illegal_pairs = [
        ("RECEIVED", "PROCESSING"),
        ("RECEIVED", "COMMITTED"),
        ("RECEIVED", "RECEIVED"),
        ("VALIDATED", "RECEIVED"),
        ("VALIDATED", "VALIDATED"),
        ("VALIDATED", "COMMITTED"),
        ("PROCESSING", "RECEIVED"),
        ("PROCESSING", "VALIDATED"),
        ("PROCESSING", "PROCESSING"),
        ("COMMITTED", "REJECTED"),
        ("REJECTED", "COMMITTED"),
    ]

    with factory() as db:
        for start_state, target_state in illegal_pairs:
            tx, _ = create_received_transaction(
                db,
                user_id=uid,
                client_txn_id=f"TXN-20261221-{uuid.uuid4().hex[:8].upper()}",
                amount=Decimal("10.00"),
                currency="USD",
                description="illegal",
                simulation_mode="SUCCESS",
            )
            if start_state in {"VALIDATED", "PROCESSING", "COMMITTED"}:
                transition_transaction(db, tx, new_state="VALIDATED", reason_code="VALID")
            if start_state in {"PROCESSING", "COMMITTED"}:
                transition_transaction(db, tx, new_state="PROCESSING", reason_code="DISPATCHED")
            if start_state == "COMMITTED":
                transition_transaction(db, tx, new_state="COMMITTED", reason_code="COMMITTED")
            if start_state == "REJECTED":
                transition_transaction(
                    db, tx, new_state="REJECTED", reason_code="ERR_007", rejection_reason="Bad"
                )

            with pytest.raises(AppError):
                transition_transaction(
                    db,
                    tx,
                    new_state=target_state,
                    reason_code="ERR_011" if target_state == "REJECTED" else "TEST",
                    rejection_reason="reason" if target_state == "REJECTED" else None,
                )
        db.rollback()


def test_forced_mid_transition_error_rolls_back_atomically(app_engine: Engine, clean_tables: None) -> None:
    uid = _new_user_id(app_engine)
    factory = _session_factory(app_engine)
    ctxn = f"TXN-20261221-{uuid.uuid4().hex[:8].upper()}"

    with pytest.raises(RuntimeError, match="Simulated crash"):
        with factory() as db:
            tx, _ = create_received_transaction(
                db,
                user_id=uid,
                client_txn_id=ctxn,
                amount=Decimal("42.00"),
                currency="USD",
                description="rollback test",
                simulation_mode="SUCCESS",
            )
            transition_transaction(db, tx, new_state="VALIDATED", reason_code="VALID")
            raise RuntimeError("Simulated crash before commit")

    with factory() as db:
        assert db.execute(select(Transaction).where(Transaction.client_txn_id == ctxn)).scalar_one_or_none() is None
        assert db.execute(select(LedgerEvent)).scalars().all() == []


def test_verify_ledger_detects_content_tamper_and_missing_tail_event(
    app_engine: Engine, owner_engine: Engine, clean_tables: None
) -> None:
    uid = _new_user_id(app_engine)
    factory = _session_factory(app_engine)

    with factory() as db:
        tx, _ = create_received_transaction(
            db,
            user_id=uid,
            client_txn_id=f"TXN-20261221-{uuid.uuid4().hex[:8].upper()}",
            amount=Decimal("100.00"),
            currency="USD",
            description="tamper target",
            simulation_mode="SUCCESS",
        )
        transition_transaction(db, tx, new_state="VALIDATED", reason_code="VALID")
        transition_transaction(db, tx, new_state="PROCESSING", reason_code="DISPATCHED")
        transition_transaction(db, tx, new_state="COMMITTED", reason_code="COMMITTED")
        db.commit()
        tx_id = tx.id

    # 1. Tamper metadata on event #2 using the owner role in the disposable test DB.
    with owner_engine.begin() as conn:
        conn.execute(text("ALTER TABLE ledger_events DISABLE TRIGGER trg_ledger_events_no_update_delete"))
        try:
            conn.execute(
                text(
                    "UPDATE ledger_events SET metadata = '{\"tampered\": true}'::jsonb "
                    "WHERE transaction_id = :tid AND sequence_no = 2"
                ),
                {"tid": tx_id},
            )
        finally:
            conn.execute(text("ALTER TABLE ledger_events ENABLE TRIGGER trg_ledger_events_no_update_delete"))

    with factory() as db:
        report = verify_ledger(db)
        assert report["valid"] is False
        assert report["first_broken_event"]["transaction_id"] == str(tx_id)
        assert report["first_broken_event"]["sequence_no"] == 2
        assert "tampered" in report["first_broken_event"]["reason"]

    # Restore event #2, then delete the final event (#4) to verify tail-truncation detection.
    with owner_engine.begin() as conn:
        conn.execute(text("ALTER TABLE ledger_events DISABLE TRIGGER trg_ledger_events_no_update_delete"))
        try:
            conn.execute(
                text(
                    "UPDATE ledger_events SET metadata = '{}'::jsonb "
                    "WHERE transaction_id = :tid AND sequence_no = 2"
                ),
                {"tid": tx_id},
            )
            conn.execute(
                text("DELETE FROM ledger_events WHERE transaction_id = :tid AND sequence_no = 4"),
                {"tid": tx_id},
            )
        finally:
            conn.execute(text("ALTER TABLE ledger_events ENABLE TRIGGER trg_ledger_events_no_update_delete"))

    with factory() as db:
        report2 = verify_ledger(db)
        assert report2["valid"] is False
        assert report2["first_broken_event"]["transaction_id"] == str(tx_id)
        assert "count" in report2["first_broken_event"]["reason"].lower()


def test_admin_verify_endpoint_and_cli_script(
    test_db_urls: tuple[str, str], app_engine: Engine, clean_tables: None
) -> None:
    app_url, _ = test_db_urls
    factory = _session_factory(app_engine)
    with factory() as db:
        admin = create_admin_user(db, email="ledger-admin@example.com", password="AdminPassword1!")
        user = register_user(db, email="ledger-user@example.com", password="UserPassword1!")
        tx, _ = create_received_transaction(
            db,
            user_id=user.id,
            client_txn_id=f"TXN-20261221-{uuid.uuid4().hex[:8].upper()}",
            amount=Decimal("75.00"),
            currency="EUR",
            description="cli verify",
            simulation_mode="SUCCESS",
        )
        transition_transaction(db, tx, new_state="VALIDATED", reason_code="VALID")
        db.commit()

    settings = Settings(_env_file=None, database_url=app_url, jwt_secret_key="v" * 48)
    app = create_app(settings)
    with TestClient(app) as client:
        user_tok = client.post(
            "/api/v1/auth/login", json={"email": "ledger-user@example.com", "password": "UserPassword1!"}
        ).json()["data"]["access_token"]
        admin_tok = client.post(
            "/api/v1/auth/login", json={"email": admin.email, "password": "AdminPassword1!"}
        ).json()["data"]["access_token"]

        assert (
            client.get(
                "/api/v1/admin/ledger/verify", headers={"Authorization": f"Bearer {user_tok}"}
            ).status_code
            == 403
        )
        res = client.get("/api/v1/admin/ledger/verify", headers={"Authorization": f"Bearer {admin_tok}"})
        assert res.status_code == 200
        data = res.json()["data"]
        assert data["valid"] is True
        assert data["transactions_checked"] == 1
        assert data["events_checked"] == 2

    env = os.environ.copy()
    env["DATABASE_URL"] = app_url
    env["JWT_SECRET_KEY"] = "v" * 48
    proc = subprocess.run(
        [sys.executable, "-m", "scripts.verify_ledger"],
        cwd=str(BACKEND_DIR),
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )
    assert proc.returncode == 0, proc.stderr
    assert '"valid": true' in proc.stdout
