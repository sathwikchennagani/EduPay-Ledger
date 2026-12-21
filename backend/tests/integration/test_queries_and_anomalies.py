"""Integration tests for query/filter APIs, RBAC scoping, dashboard SQL parity, and anomaly rules."""

import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, func, select
from sqlalchemy.orm import sessionmaker

from app.core.config import Settings
from app.main import create_app
from app.models.anomaly import AnomalyAlert
from app.models.duplicate import DuplicateAttempt
from app.models.transaction import Transaction
from app.services import anomaly_service
from scripts.create_admin import create_admin_user

pytestmark = pytest.mark.integration


def _session_factory(engine: Engine):
    return sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)


def _setup(app_url: str, app_engine: Engine, **setting_overrides) -> tuple[TestClient, Settings, dict]:
    cfg_kwargs = {
        "_env_file": None,
        "database_url": app_url,
        "jwt_secret_key": "q" * 48,
        "currency_limit_usd": Decimal("10000.00"),
        "currency_limit_inr": Decimal("100000.00"),
        "anomaly_duplicate_burst_threshold": 5,
        "anomaly_duplicate_burst_window_seconds": 300,
        "anomaly_excessive_failures_threshold": 5,
        "anomaly_excessive_failures_window_seconds": 600,
        "anomaly_large_amount_ratio": Decimal("0.80"),
        "anomaly_high_frequency_threshold": 20,
        "anomaly_high_frequency_window_seconds": 60,
    }
    cfg_kwargs.update(setting_overrides)
    settings = Settings(**cfg_kwargs)
    app = create_app(settings)
    client = TestClient(app)
    client.__enter__()

    alice_id = client.post(
        "/api/v1/auth/register", json={"email": "alice@example.com", "password": "Password123!"}
    ).json()["data"]["id"]
    alice_tok = client.post(
        "/api/v1/auth/login", json={"email": "alice@example.com", "password": "Password123!"}
    ).json()["data"]["access_token"]

    bob_id = client.post(
        "/api/v1/auth/register", json={"email": "bob@example.com", "password": "Password123!"}
    ).json()["data"]["id"]
    bob_tok = client.post(
        "/api/v1/auth/login", json={"email": "bob@example.com", "password": "Password123!"}
    ).json()["data"]["access_token"]

    with _session_factory(app_engine)() as db:
        create_admin_user(db, email="admin@example.com", password="AdminPassword1!")
    admin_tok = client.post(
        "/api/v1/auth/login", json={"email": "admin@example.com", "password": "AdminPassword1!"}
    ).json()["data"]["access_token"]

    return client, settings, {
        "alice_id": alice_id,
        "alice_headers": {"Authorization": f"Bearer {alice_tok}"},
        "bob_id": bob_id,
        "bob_headers": {"Authorization": f"Bearer {bob_tok}"},
        "admin_headers": {"Authorization": f"Bearer {admin_tok}"},
    }


def _tx(user_id: str, **overrides) -> dict:
    body = {
        "client_txn_id": f"TXN-20261221-{uuid.uuid4().hex[:8].upper()}",
        "user_id": user_id,
        "amount": "100.00",
        "currency": "USD",
        "description": "query test",
        "simulation_mode": "SUCCESS",
    }
    body.update(overrides)
    return body


def test_filtering_pagination_authorization_and_dashboard_sql_parity(
    test_db_urls: tuple[str, str], app_engine: Engine, clean_tables: None
) -> None:
    app_url, _ = test_db_urls
    client, _, ctx = _setup(app_url, app_engine)
    try:
        # Alice creates: 2 USD committed, 1 INR committed, 1 USD rejected, 1 HOLD pending, 1 replay.
        key_rep = "alice-replay-001"
        body_rep = _tx(ctx["alice_id"], amount="150.00", currency="USD", description="alpha invoice")
        r1 = client.post("/api/v1/transactions", json=body_rep, headers={**ctx["alice_headers"], "Idempotency-Key": key_rep})
        assert r1.status_code == 201
        alice_tx1_id = r1.json()["data"]["id"]
        # Replay once
        assert client.post("/api/v1/transactions", json=body_rep, headers={**ctx["alice_headers"], "Idempotency-Key": key_rep}).status_code == 201

        assert client.post(
            "/api/v1/transactions",
            json=_tx(ctx["alice_id"], amount="250.50", currency="USD", description="beta payment"),
            headers={**ctx["alice_headers"], "Idempotency-Key": "alice-usd-002"},
        ).status_code == 201

        assert client.post(
            "/api/v1/transactions",
            json=_tx(ctx["alice_id"], amount="5000.00", currency="INR", description="india transfer"),
            headers={**ctx["alice_headers"], "Idempotency-Key": "alice-inr-003"},
        ).status_code == 201

        assert client.post(
            "/api/v1/transactions",
            json=_tx(ctx["alice_id"], amount="-5.00", currency="USD", description="bad negative"),
            headers={**ctx["alice_headers"], "Idempotency-Key": "alice-rej-004"},
        ).status_code == 422

        assert client.post(
            "/api/v1/transactions",
            json=_tx(ctx["alice_id"], amount="300.00", currency="USD", simulation_mode="HOLD", description="held item"),
            headers={**ctx["alice_headers"], "Idempotency-Key": "alice-hold-005"},
        ).status_code == 202

        # Bob creates 1 committed EUR transaction.
        bob_r = client.post(
            "/api/v1/transactions",
            json=_tx(ctx["bob_id"], amount="99.00", currency="EUR", description="bob secret"),
            headers={**ctx["bob_headers"], "Idempotency-Key": "bob-eur-001"},
        )
        assert bob_r.status_code == 201
        bob_tx_id = bob_r.json()["data"]["id"]

        # Authorization: Alice gets 404 for Bob's transaction & ledger; Admin gets 200!
        assert client.get(f"/api/v1/transactions/{bob_tx_id}", headers=ctx["alice_headers"]).status_code == 404
        assert client.get(f"/api/v1/transactions/{bob_tx_id}/ledger", headers=ctx["alice_headers"]).status_code == 404
        assert client.get(f"/api/v1/transactions/{bob_tx_id}", headers=ctx["admin_headers"]).status_code == 200

        # Own transaction detail + ledger chain
        det = client.get(f"/api/v1/transactions/{alice_tx1_id}", headers=ctx["alice_headers"])
        assert det.status_code == 200 and det.json()["data"]["amount"] == "150.00"
        led = client.get(f"/api/v1/transactions/{alice_tx1_id}/ledger", headers=ctx["alice_headers"])
        assert led.status_code == 200 and len(led.json()["data"]["events"]) == 4

        # Filters + search + pagination
        p1 = client.get("/api/v1/transactions?page=1&page_size=2", headers=ctx["alice_headers"]).json()["data"]
        assert p1["total"] == 5 and len(p1["items"]) == 2
        by_curr = client.get("/api/v1/transactions?currency=INR", headers=ctx["alice_headers"]).json()["data"]
        assert by_curr["total"] == 1 and by_curr["items"][0]["currency"] == "INR"
        by_stat = client.get("/api/v1/transactions?status=REJECTED", headers=ctx["alice_headers"]).json()["data"]
        assert by_stat["total"] == 1
        by_amt = client.get("/api/v1/transactions?min_amount=150&max_amount=300", headers=ctx["alice_headers"]).json()["data"]
        assert by_amt["total"] == 3  # 150.00, 250.50, 300.00
        by_q = client.get("/api/v1/transactions?search=beta", headers=ctx["alice_headers"]).json()["data"]
        assert by_q["total"] == 1 and by_q["items"][0]["description"] == "beta payment"
        future = (datetime.now(timezone.utc) + timedelta(days=1)).isoformat()
        by_date = client.get("/api/v1/transactions", params={"date_from": future}, headers=ctx["alice_headers"]).json()["data"]
        assert by_date["total"] == 0

        # Global ledger & duplicate views are ADMIN-only (Students get 403 PERM_001).
        for admin_only_route in ("/api/v1/ledger", "/api/v1/duplicates", "/api/v1/anomalies"):
            assert client.get(admin_only_route, headers=ctx["alice_headers"]).status_code == 403
            assert client.get(admin_only_route, headers=ctx["bob_headers"]).status_code == 403

        # Admin sees exact global totals across both students (Alice: 5 tx = 15 events, Bob: 1 tx = 4 events).
        assert client.get("/api/v1/ledger", headers=ctx["admin_headers"]).json()["data"]["total"] == 19
        assert client.get("/api/v1/duplicates", headers=ctx["admin_headers"]).json()["data"]["total"] == 1

        # Dashboard summary matches exact SQL & never sums across currencies!
        alice_sum = client.get("/api/v1/dashboard/summary", headers=ctx["alice_headers"]).json()["data"]
        assert alice_sum["cards"] == {
            "total": 5,
            "committed": 3,
            "rejected": 1,
            "duplicate_attempts": 1,
            "pending": 1,
            "open_anomalies": 0,
        }
        assert alice_sum["totals_by_currency"] == [
            {"currency": "INR", "count": 1, "committed_amount": "5000.00"},
            {"currency": "USD", "count": 2, "committed_amount": "400.50"},
        ]

        admin_sum = client.get("/api/v1/dashboard/summary", headers=ctx["admin_headers"]).json()["data"]
        with _session_factory(app_engine)() as db:
            sql_total = db.execute(select(func.count(Transaction.id))).scalar_one()
            sql_dup = db.execute(select(func.count(DuplicateAttempt.id))).scalar_one()
        assert admin_sum["cards"]["total"] == sql_total == 6
        assert admin_sum["cards"]["duplicate_attempts"] == sql_dup == 1
    finally:
        client.__exit__(None, None, None)


def test_anomaly_rules_exact_thresholds_and_admin_review(
    test_db_urls: tuple[str, str], app_engine: Engine, clean_tables: None
) -> None:
    app_url, _ = test_db_urls
    client, settings, ctx = _setup(app_url, app_engine)
    try:
        # 1. LARGE_AMOUNT: 7999.99 USD -> 0 alerts; 8000.00 USD -> 1 alert; second 8500.00 USD -> 2 alerts.
        assert client.post(
            "/api/v1/transactions",
            json=_tx(ctx["alice_id"], amount="7999.99", currency="USD"),
            headers={**ctx["alice_headers"], "Idempotency-Key": "la-below-001"},
        ).status_code == 201
        assert client.get("/api/v1/anomalies?rule_code=LARGE_AMOUNT", headers=ctx["admin_headers"]).json()["data"]["total"] == 0

        assert client.post(
            "/api/v1/transactions",
            json=_tx(ctx["alice_id"], amount="8000.00", currency="USD"),
            headers={**ctx["alice_headers"], "Idempotency-Key": "la-exact-002"},
        ).status_code == 201
        assert client.get("/api/v1/anomalies?rule_code=LARGE_AMOUNT", headers=ctx["admin_headers"]).json()["data"]["total"] == 1

        assert client.post(
            "/api/v1/transactions",
            json=_tx(ctx["alice_id"], amount="8500.00", currency="USD"),
            headers={**ctx["alice_headers"], "Idempotency-Key": "la-second-003"},
        ).status_code == 201
        la_list = client.get("/api/v1/anomalies?rule_code=LARGE_AMOUNT", headers=ctx["admin_headers"]).json()["data"]
        assert la_list["total"] == 2
        alert_id = la_list["items"][0]["id"]

        # USER cannot view or update anomaly alerts; ADMIN can!
        assert client.get("/api/v1/anomalies", headers=ctx["alice_headers"]).status_code == 403
        assert client.patch(
            f"/api/v1/admin/anomalies/{alert_id}",
            json={"status": "REVIEWED"},
            headers=ctx["alice_headers"],
        ).status_code == 403
        upd = client.patch(
            f"/api/v1/admin/anomalies/{alert_id}",
            json={"status": "REVIEWED"},
            headers=ctx["admin_headers"],
        )
        assert upd.status_code == 200 and upd.json()["data"]["status"] == "REVIEWED"

        # 2. DUPLICATE_BURST: 4 duplicates -> 0; 5th -> 1; 6th -> still 1.
        burst_key = "burst-key-001"
        burst_body = _tx(ctx["alice_id"], amount="10.00", currency="USD")
        assert client.post(
            "/api/v1/transactions",
            json=burst_body,
            headers={**ctx["alice_headers"], "Idempotency-Key": burst_key},
        ).status_code == 201
        for _ in range(4):
            assert client.post(
                "/api/v1/transactions",
                json=burst_body,
                headers={**ctx["alice_headers"], "Idempotency-Key": burst_key},
            ).status_code == 201
        assert client.get("/api/v1/anomalies?rule_code=DUPLICATE_BURST", headers=ctx["admin_headers"]).json()["data"]["total"] == 0

        # 5th & 6th duplicates (mix in a PAYLOAD_CONFLICT too!)
        assert client.post(
            "/api/v1/transactions",
            json=dict(burst_body, amount="11.00"),
            headers={**ctx["alice_headers"], "Idempotency-Key": burst_key},
        ).status_code == 409
        assert client.get("/api/v1/anomalies?rule_code=DUPLICATE_BURST", headers=ctx["admin_headers"]).json()["data"]["total"] == 1

        assert client.post(
            "/api/v1/transactions",
            json=burst_body,
            headers={**ctx["alice_headers"], "Idempotency-Key": burst_key},
        ).status_code == 201
        assert client.get("/api/v1/anomalies?rule_code=DUPLICATE_BURST", headers=ctx["admin_headers"]).json()["data"]["total"] == 1

        # 3. EXCESSIVE_FAILURES: 4 rejections -> 0; 5th rejection -> 1.
        for i in range(4):
            assert client.post(
                "/api/v1/transactions",
                json=_tx(ctx["bob_id"], amount="-1.00"),
                headers={**ctx["bob_headers"], "Idempotency-Key": f"bob-fail-{i:03d}"},
            ).status_code == 422
        assert client.get("/api/v1/anomalies?rule_code=EXCESSIVE_FAILURES", headers=ctx["admin_headers"]).json()["data"]["total"] == 0

        assert client.post(
            "/api/v1/transactions",
            json=_tx(ctx["bob_id"], amount="-1.00"),
            headers={**ctx["bob_headers"], "Idempotency-Key": "bob-fail-004"},
        ).status_code == 422
        assert client.get("/api/v1/anomalies?rule_code=EXCESSIVE_FAILURES", headers=ctx["admin_headers"]).json()["data"]["total"] == 1

        # 4. HIGH_FREQUENCY: Bob currently has 5 requests; 14 more = 19 (0 alerts); 20th = 1 alert!
        for i in range(14):
            assert client.post(
                "/api/v1/transactions",
                json=_tx(ctx["bob_id"], amount="5.00"),
                headers={**ctx["bob_headers"], "Idempotency-Key": f"bob-hf-{i:03d}"},
            ).status_code == 201
        assert client.get("/api/v1/anomalies?rule_code=HIGH_FREQUENCY", headers=ctx["admin_headers"]).json()["data"]["total"] == 0

        # 20th request is a duplicate replay (proves duplicates count toward HIGH_FREQUENCY).
        assert client.post(
            "/api/v1/transactions",
            json=_tx(ctx["bob_id"], amount="5.00"),
            headers={**ctx["bob_headers"], "Idempotency-Key": "bob-hf-014"},
        ).status_code == 201
        assert client.get("/api/v1/anomalies?rule_code=HIGH_FREQUENCY", headers=ctx["admin_headers"]).json()["data"]["total"] == 1

        # Bob gets 403 on all anomaly alerts!
        assert client.get("/api/v1/anomalies?rule_code=LARGE_AMOUNT", headers=ctx["bob_headers"]).status_code == 403
    finally:
        client.__exit__(None, None, None)


def test_failing_anomaly_detector_never_affects_submission(
    test_db_urls: tuple[str, str],
    app_engine: Engine,
    clean_tables: None,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    app_url, _ = test_db_urls
    client, _, ctx = _setup(app_url, app_engine)

    def boom(*args, **kwargs):
        raise RuntimeError("Simulated anomaly detector outage")

    monkeypatch.setattr(anomaly_service, "run_anomaly_detection", boom)

    try:
        res = client.post(
            "/api/v1/transactions",
            json=_tx(ctx["alice_id"], amount="9500.00", currency="USD"),
            headers={**ctx["alice_headers"], "Idempotency-Key": "anom-boom-key-01"},
        )
        assert res.status_code == 201
        assert res.json()["data"]["status"] == "COMMITTED"
        assert res.json()["data"]["amount"] == "9500.00"

        with _session_factory(app_engine)() as db:
            assert db.execute(select(func.count(Transaction.id))).scalar_one() == 1
            assert db.execute(select(func.count(AnomalyAlert.id))).scalar_one() == 0
    finally:
        client.__exit__(None, None, None)
