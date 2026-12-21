"""Integration tests proving Students (USER role) cannot access Admin endpoints or other Students' data."""

import uuid
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine
from sqlalchemy.orm import sessionmaker

from app.core.config import Settings
from app.main import create_app
from scripts.create_admin import create_admin_user

pytestmark = pytest.mark.integration


def _session_factory(engine: Engine):
    return sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)


def _setup(app_url: str, app_engine: Engine) -> tuple[TestClient, dict]:
    settings = Settings(
        _env_file=None,
        database_url=app_url,
        jwt_secret_key="r" * 48,
        currency_limit_inr=Decimal("100000.00"),
    )
    client = TestClient(create_app(settings))
    client.__enter__()

    s1_id = client.post(
        "/api/v1/auth/register", json={"email": "student1@college.edu", "password": "Password123!"}
    ).json()["data"]["id"]
    s1_tok = client.post(
        "/api/v1/auth/login", json={"email": "student1@college.edu", "password": "Password123!"}
    ).json()["data"]["access_token"]

    s2_id = client.post(
        "/api/v1/auth/register", json={"email": "student2@college.edu", "password": "Password123!"}
    ).json()["data"]["id"]
    s2_tok = client.post(
        "/api/v1/auth/login", json={"email": "student2@college.edu", "password": "Password123!"}
    ).json()["data"]["access_token"]

    with _session_factory(app_engine)() as db:
        create_admin_user(db, email="admin@college.edu", password="AdminPassword1!")
    adm_tok = client.post(
        "/api/v1/auth/login", json={"email": "admin@college.edu", "password": "AdminPassword1!"}
    ).json()["data"]["access_token"]

    return client, {
        "s1_id": s1_id,
        "s1_h": {"Authorization": f"Bearer {s1_tok}"},
        "s2_id": s2_id,
        "s2_h": {"Authorization": f"Bearer {s2_tok}"},
        "adm_h": {"Authorization": f"Bearer {adm_tok}"},
    }


def test_student_gets_403_on_all_admin_routes_and_404_on_other_student(
    test_db_urls: tuple[str, str], app_engine: Engine, clean_tables: None
) -> None:
    app_url, _ = test_db_urls
    client, ctx = _setup(app_url, app_engine)
    try:
        # Student 1 pays tuition in INR, replays once, triggers conflict once.
        k1 = "stu1-tuition-001"
        body1 = {
            "client_txn_id": f"TXN-20261221-{uuid.uuid4().hex[:8].upper()}",
            "user_id": ctx["s1_id"],
            "amount": "85000.00",  # >= 80% INR limit -> triggers LARGE_AMOUNT alert
            "currency": "INR",
            "description": "Tuition fee - Semester 3",
            "simulation_mode": "SUCCESS",
        }
        r1 = client.post("/api/v1/transactions", json=body1, headers={**ctx["s1_h"], "Idempotency-Key": k1})
        assert r1.status_code == 201
        s1_tx_id = r1.json()["data"]["id"]

        assert client.post(
            "/api/v1/transactions", json=body1, headers={**ctx["s1_h"], "Idempotency-Key": k1}
        ).headers.get("Idempotent-Replayed") == "true"

        assert client.post(
            "/api/v1/transactions",
            json=dict(body1, amount="85001.00"),
            headers={**ctx["s1_h"], "Idempotency-Key": k1},
        ).status_code == 409

        # Trigger one failed login attempt so the admin activity feed includes LOGIN_FAILED.
        assert client.post(
            "/api/v1/auth/login",
            json={"email": "student1@college.edu", "password": "WrongPassword99!"},
        ).status_code == 401

        # Admin can read all admin-only resources.
        alert_id = client.get("/api/v1/anomalies", headers=ctx["adm_h"]).json()["data"]["items"][0]["id"]
        assert client.get("/api/v1/ledger", headers=ctx["adm_h"]).status_code == 200
        assert client.get("/api/v1/duplicates", headers=ctx["adm_h"]).status_code == 200
        assert client.get("/api/v1/admin/users", headers=ctx["adm_h"]).status_code == 200
        assert client.get("/api/v1/admin/ledger/verify", headers=ctx["adm_h"]).status_code == 200

        activity_res = client.get("/api/v1/admin/activity?limit=100", headers=ctx["adm_h"])
        assert activity_res.status_code == 200
        activity_items = activity_res.json()["data"]["items"]
        event_types = {item["event_type"] for item in activity_items}
        assert {
            "REGISTRATION",
            "LOGIN_SUCCESS",
            "LOGIN_FAILED",
            "PAYMENT",
            "DUPLICATE",
            "ANOMALY",
            "LEDGER_EVENT",
        }.issubset(event_types)
        timestamps = [item["created_at"] for item in activity_items]
        assert timestamps == sorted(timestamps, reverse=True)
        assert "password_hash" not in activity_res.text

        # Student 1 gets 403 PERM_001 on every single admin-only endpoint.
        admin_checks = [
            ("GET", "/api/v1/ledger", None),
            ("GET", "/api/v1/duplicates", None),
            ("GET", "/api/v1/anomalies", None),
            ("GET", "/api/v1/admin/activity", None),
            ("GET", "/api/v1/admin/users", None),
            ("PATCH", f"/api/v1/admin/users/{ctx['s2_id']}", {"is_active": False}),
            ("GET", "/api/v1/admin/ledger/verify", None),
            ("POST", f"/api/v1/admin/transactions/{s1_tx_id}/process", None),
            ("PATCH", f"/api/v1/admin/anomalies/{alert_id}", {"status": "REVIEWED"}),
        ]
        for method, path, payload in admin_checks:
            res = client.request(method, path, json=payload, headers=ctx["s1_h"])
            assert res.status_code == 403, f"Expected 403 for Student on {method} {path}, got {res.status_code}"
            assert res.json()["error"]["code"] == "PERM_001"

        # Student 2 gets 404 RES_001 on Student 1's payment and status timeline.
        for path in (f"/api/v1/transactions/{s1_tx_id}", f"/api/v1/transactions/{s1_tx_id}/ledger"):
            res = client.get(path, headers=ctx["s2_h"])
            assert res.status_code == 404, f"Expected 404 for other Student on {path}, got {res.status_code}"
            assert res.json()["error"]["code"] == "RES_001"

        # Student 2 cannot submit a payment claiming Student 1's user_id.
        spoof = client.post(
            "/api/v1/transactions",
            json=dict(body1, client_txn_id=f"TXN-20261221-{uuid.uuid4().hex[:8].upper()}"),
            headers={**ctx["s2_h"], "Idempotency-Key": "stu2-spoof-001"},
        )
        assert spoof.status_code == 403 and spoof.json()["error"]["code"] == "ERR_004"

        # Notifications strictly scoped to each Student's own activity (zero leakage!).
        s1_notif = client.get("/api/v1/notifications", headers=ctx["s1_h"]).json()["data"]
        assert s1_notif["total"] == 3  # 1 committed + 1 replay + 1 ERR_005 conflict
        kinds = {item["kind"] for item in s1_notif["items"]}
        assert kinds == {"success", "info", "warning"}

        s2_notif = client.get("/api/v1/notifications", headers=ctx["s2_h"]).json()["data"]
        assert s2_notif["total"] == 0 and s2_notif["items"] == []

        # Student 1 still accesses their own payment details & timeline.
        assert client.get(f"/api/v1/transactions/{s1_tx_id}", headers=ctx["s1_h"]).status_code == 200
        assert client.get(f"/api/v1/transactions/{s1_tx_id}/ledger", headers=ctx["s1_h"]).status_code == 200

        # Admin per-student payment history filter works and includes student_email.
        adm_s1 = client.get(f"/api/v1/transactions?user_id={ctx['s1_id']}", headers=ctx["adm_h"]).json()["data"]
        assert adm_s1["total"] == 1
        assert adm_s1["items"][0]["student_email"] == "student1@college.edu"
        adm_s2 = client.get(f"/api/v1/transactions?user_id={ctx['s2_id']}", headers=ctx["adm_h"]).json()["data"]
        assert adm_s2["total"] == 0

        # Student 2 cannot filter payments by Student 1's user_id (403 PERM_001).
        stu_filter = client.get(f"/api/v1/transactions?user_id={ctx['s1_id']}", headers=ctx["s2_h"])
        assert stu_filter.status_code == 403 and stu_filter.json()["error"]["code"] == "PERM_001"
    finally:
        client.__exit__(None, None, None)
