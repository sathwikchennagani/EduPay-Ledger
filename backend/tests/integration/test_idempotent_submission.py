"""Integration tests for ERR_001..ERR_011, replay semantics, conflicts, HOLD release, and crash recovery."""

import uuid
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, func, select
from sqlalchemy.orm import sessionmaker

from app.core.config import Settings
from app.main import create_app
from app.models.duplicate import DuplicateAttempt
from app.models.idempotency import IdempotencyKey
from app.models.ledger import LedgerEvent
from app.models.transaction import Transaction
from app.services.ledger_service import verify_ledger
from app.services.transaction_service import accept_transaction
from app.services.validation_service import validate_structural_request
from scripts.create_admin import create_admin_user

pytestmark = pytest.mark.integration


def _session_factory(engine: Engine):
    return sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)


def _setup_app_and_users(app_url: str, app_engine: Engine) -> tuple[TestClient, dict]:
    settings = Settings(
        _env_file=None,
        database_url=app_url,
        jwt_secret_key="t" * 48,
        currency_limit_usd=Decimal("10000.00"),
    )
    app = create_app(settings)
    client = TestClient(app)
    client.__enter__()

    reg = client.post("/api/v1/auth/register", json={"email": "alice@example.com", "password": "Password123!"})
    alice_id = reg.json()["data"]["id"]
    alice_tok = client.post(
        "/api/v1/auth/login", json={"email": "alice@example.com", "password": "Password123!"}
    ).json()["data"]["access_token"]

    reg_b = client.post("/api/v1/auth/register", json={"email": "bob@example.com", "password": "Password123!"})
    bob_id = reg_b.json()["data"]["id"]

    with _session_factory(app_engine)() as db:
        admin = create_admin_user(db, email="admin@example.com", password="AdminPassword1!")
        admin_id = str(admin.id)
    admin_tok = client.post(
        "/api/v1/auth/login", json={"email": "admin@example.com", "password": "AdminPassword1!"}
    ).json()["data"]["access_token"]

    return client, {
        "alice_id": alice_id,
        "alice_headers": {"Authorization": f"Bearer {alice_tok}"},
        "bob_id": bob_id,
        "admin_id": admin_id,
        "admin_headers": {"Authorization": f"Bearer {admin_tok}"},
    }


def _tx_body(user_id: str, **overrides) -> dict:
    body = {
        "client_txn_id": f"TXN-20261221-{uuid.uuid4().hex[:8].upper()}",
        "user_id": user_id,
        "amount": "250.00",
        "currency": "USD",
        "description": "sim transfer",
        "simulation_mode": "SUCCESS",
    }
    body.update(overrides)
    return body


def test_structural_errors_do_not_consume_key_or_create_tx(
    test_db_urls: tuple[str, str], app_engine: Engine, clean_tables: None
) -> None:
    app_url, _ = test_db_urls
    client, ctx = _setup_app_and_users(app_url, app_engine)
    try:
        key = "struct-reuse-key-01"
        headers = {**ctx["alice_headers"], "Idempotency-Key": key}

        # ERR_001 (missing header)
        r001 = client.post("/api/v1/transactions", json=_tx_body(ctx["alice_id"]), headers=ctx["alice_headers"])
        assert r001.status_code == 400 and r001.json()["error"]["code"] == "ERR_001"

        # ERR_002 (NaN in raw JSON)
        r002 = client.post(
            "/api/v1/transactions",
            content=b'{"amount": NaN}',
            headers={**headers, "Content-Type": "application/json"},
        )
        assert r002.status_code == 400 and r002.json()["error"]["code"] == "ERR_002"

        # ERR_003 (bad client_txn_id)
        r003 = client.post(
            "/api/v1/transactions",
            json=_tx_body(ctx["alice_id"], client_txn_id="BAD-ID"),
            headers=headers,
        )
        assert r003.status_code == 400 and r003.json()["error"]["code"] == "ERR_003"

        # ERR_004 (user_id mismatch)
        r004 = client.post(
            "/api/v1/transactions",
            json=_tx_body(ctx["bob_id"]),
            headers=headers,
        )
        assert r004.status_code == 403 and r004.json()["error"]["code"] == "ERR_004"

        # Same key is STILL unused and succeeds!
        ok = client.post("/api/v1/transactions", json=_tx_body(ctx["alice_id"]), headers=headers)
        assert ok.status_code == 201
        assert ok.json()["data"]["status"] == "COMMITTED"
        assert ok.json()["data"]["amount"] == "250.00"
        assert "Idempotent-Replayed" not in ok.headers
    finally:
        client.__exit__(None, None, None)


@pytest.mark.parametrize(
    "overrides,expected_code,expected_events",
    [
        ({"amount": "0.00"}, "ERR_007", 2),
        ({"amount": "-15.00"}, "ERR_007", 2),
        ({"amount": "10.123"}, "ERR_008", 2),
        ({"amount": "10.000"}, "ERR_008", 2),
        ({"currency": "JPY"}, "ERR_009", 2),
        ({"amount": "10000.01", "currency": "USD"}, "ERR_010", 2),
        ({"simulation_mode": "PROCESSING_FAILURE"}, "ERR_011", 4),
    ],
)
def test_business_rejections_persist_and_replay_422(
    test_db_urls: tuple[str, str],
    app_engine: Engine,
    clean_tables: None,
    overrides: dict,
    expected_code: str,
    expected_events: int,
) -> None:
    app_url, _ = test_db_urls
    client, ctx = _setup_app_and_users(app_url, app_engine)
    try:
        key = f"biz-{expected_code}-{uuid.uuid4().hex[:8]}"
        headers = {**ctx["alice_headers"], "Idempotency-Key": key}
        body = _tx_body(ctx["alice_id"], **overrides)

        first = client.post("/api/v1/transactions", json=body, headers=headers)
        assert first.status_code == 422
        first_json = first.json()
        assert first_json["success"] is False
        assert first_json["error"]["code"] == expected_code
        assert first_json["error"]["details"]["transaction"]["status"] == "REJECTED"
        assert first_json["error"]["details"]["transaction"]["event_count"] == expected_events
        assert "Idempotent-Replayed" not in first.headers

        replay = client.post("/api/v1/transactions", json=body, headers=headers)
        assert replay.status_code == 422
        assert replay.headers.get("Idempotent-Replayed") == "true"
        assert replay.json() == first_json  # includes original request_id verbatim!

        with _session_factory(app_engine)() as db:
            assert db.execute(select(func.count(Transaction.id))).scalar_one() == 1
            assert verify_ledger(db)["valid"] is True
    finally:
        client.__exit__(None, None, None)


def test_replay_equivalence_conflict_err_005_and_client_txn_err_006(
    test_db_urls: tuple[str, str], app_engine: Engine, clean_tables: None
) -> None:
    app_url, _ = test_db_urls
    client, ctx = _setup_app_and_users(app_url, app_engine)
    try:
        key1 = "idem-equiv-key-01"
        body1 = _tx_body(ctx["alice_id"], amount="10", currency="usd")
        del body1["description"]

        r1 = client.post(
            "/api/v1/transactions",
            json=body1,
            headers={**ctx["alice_headers"], "Idempotency-Key": key1},
        )
        assert r1.status_code == 201
        orig_json = r1.json()
        orig_tx_id = orig_json["data"]["id"]

        # Equivalent payload (10.00, USD, description=null) replays verbatim!
        body_equiv = dict(body1, amount="10.00", currency="USD", description=None)
        r_rep = client.post(
            "/api/v1/transactions",
            json=body_equiv,
            headers={**ctx["alice_headers"], "Idempotency-Key": key1},
        )
        assert r_rep.status_code == 201
        assert r_rep.headers.get("Idempotent-Replayed") == "true"
        assert r_rep.json() == orig_json

        # Same key with different payload -> ERR_005 (409), original untouched!
        body_conflict = dict(body1, amount="99.99", currency="USD")
        r_conf = client.post(
            "/api/v1/transactions",
            json=body_conflict,
            headers={**ctx["alice_headers"], "Idempotency-Key": key1},
        )
        assert r_conf.status_code == 409
        assert r_conf.json()["error"]["code"] == "ERR_005"

        # Same client_txn_id under a DIFFERENT key -> ERR_006 (409), new key rolled back!
        key2 = "idem-second-key-02"
        r_dup_tid = client.post(
            "/api/v1/transactions",
            json=body1,
            headers={**ctx["alice_headers"], "Idempotency-Key": key2},
        )
        assert r_dup_tid.status_code == 409
        assert r_dup_tid.json()["error"]["code"] == "ERR_006"

        # key2 was rolled back and can still be used with a brand new client_txn_id!
        r_key2_ok = client.post(
            "/api/v1/transactions",
            json=_tx_body(ctx["alice_id"], amount="20.00"),
            headers={**ctx["alice_headers"], "Idempotency-Key": key2},
        )
        assert r_key2_ok.status_code == 201

        with _session_factory(app_engine)() as db:
            orig_tx = db.execute(select(Transaction).where(Transaction.id == uuid.UUID(orig_tx_id))).scalar_one()
            assert orig_tx.amount == Decimal("10.00")
            assert orig_tx.status == "COMMITTED"
            attempts = db.execute(select(DuplicateAttempt.attempt_type)).scalars().all()
            assert sorted(attempts) == ["PAYLOAD_CONFLICT", "REPLAY"]
            assert db.execute(select(func.count(IdempotencyKey.id))).scalar_one() == 2
            assert verify_ledger(db)["valid"] is True
    finally:
        client.__exit__(None, None, None)


def test_hold_release_and_crash_recovery(
    test_db_urls: tuple[str, str], app_engine: Engine, clean_tables: None
) -> None:
    app_url, _ = test_db_urls
    client, ctx = _setup_app_and_users(app_url, app_engine)
    try:
        # 1. HOLD lifecycle
        hold_key = "hold-txn-key-001"
        hold_body = _tx_body(ctx["alice_id"], amount="500.00", simulation_mode="HOLD")
        h1 = client.post(
            "/api/v1/transactions",
            json=hold_body,
            headers={**ctx["alice_headers"], "Idempotency-Key": hold_key},
        )
        assert h1.status_code == 202
        assert h1.json()["data"]["status"] == "RECEIVED"
        hold_tx_id = h1.json()["data"]["id"]

        # Retry before release stays 202 and marks replayed.
        h2 = client.post(
            "/api/v1/transactions",
            json=hold_body,
            headers={**ctx["alice_headers"], "Idempotency-Key": hold_key},
        )
        assert h2.status_code == 202
        assert h2.headers.get("Idempotent-Replayed") == "true"

        # Non-admin cannot release.
        assert (
            client.post(f"/api/v1/admin/transactions/{hold_tx_id}/process", headers=ctx["alice_headers"]).status_code
            == 403
        )

        # Admin release commits once; second admin release replays stored 201!
        rel1 = client.post(f"/api/v1/admin/transactions/{hold_tx_id}/process", headers=ctx["admin_headers"])
        assert rel1.status_code == 201
        assert rel1.json()["data"]["status"] == "COMMITTED"
        assert rel1.json()["data"]["event_count"] == 4

        rel2 = client.post(f"/api/v1/admin/transactions/{hold_tx_id}/process", headers=ctx["admin_headers"])
        assert rel2.status_code == 201
        assert rel2.headers.get("Idempotent-Replayed") == "true"
        assert rel2.json() == rel1.json()

        # User retry after release replays final 201!
        h3 = client.post(
            "/api/v1/transactions",
            json=hold_body,
            headers={**ctx["alice_headers"], "Idempotency-Key": hold_key},
        )
        assert h3.status_code == 201
        assert h3.headers.get("Idempotent-Replayed") == "true"
        assert h3.json() == rel1.json()

        # 2. Simulated crash between DB Txn 1 (accept) and DB Txn 2 (process)
        crash_key = "crash-recover-key-01"
        crash_body = _tx_body(ctx["alice_id"], amount="75.00")
        parsed = validate_structural_request(
            idempotency_key_header=crash_key,
            payload=crash_body,
            authenticated_user_id=uuid.UUID(ctx["alice_id"]),
        )
        with _session_factory(app_engine)() as db:
            accepted = accept_transaction(db, parsed)
            assert accepted.is_replay is False
            # Simulate server crash right here — process_transaction never ran!

        # Client retries with same key -> finishes processing exactly once!
        # No prior terminal response existed, so this completing request is the non-replayed winner.
        rec = client.post(
            "/api/v1/transactions",
            json=crash_body,
            headers={**ctx["alice_headers"], "Idempotency-Key": crash_key},
        )
        assert rec.status_code == 201
        assert "Idempotent-Replayed" not in rec.headers
        assert rec.json()["data"]["status"] == "COMMITTED"
        assert rec.json()["data"]["event_count"] == 4

        # Any subsequent retry after completion IS replayed verbatim.
        rec2 = client.post(
            "/api/v1/transactions",
            json=crash_body,
            headers={**ctx["alice_headers"], "Idempotency-Key": crash_key},
        )
        assert rec2.status_code == 201
        assert rec2.headers.get("Idempotent-Replayed") == "true"
        assert rec2.json() == rec.json()

        with _session_factory(app_engine)() as db:
            assert db.execute(select(func.count(LedgerEvent.event_id)).where(
                LedgerEvent.transaction_id == accepted.transaction_id
            )).scalar_one() == 4
            assert verify_ledger(db)["valid"] is True
    finally:
        client.__exit__(None, None, None)
