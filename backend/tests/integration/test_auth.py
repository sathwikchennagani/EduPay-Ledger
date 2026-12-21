"""Integration tests for registration, Argon2id storage, JWT auth, RBAC, and login rate limiting."""

from datetime import timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from sqlalchemy.orm import sessionmaker

from app.core.config import Settings
from app.core.security import create_access_token
from app.main import create_app
from scripts.create_admin import create_admin_user

pytestmark = pytest.mark.integration


def _make_client(app_url: str, *, max_login_attempts: int = 10) -> tuple[TestClient, Settings]:
    settings = Settings(
        _env_file=None,
        database_url=app_url,
        jwt_secret_key="k" * 48,
        jwt_algorithm="HS256",
        jwt_expire_minutes=30,
        login_rate_limit_max_attempts=max_login_attempts,
        login_rate_limit_window_seconds=300,
    )
    app = create_app(settings)
    return TestClient(app), settings


def test_register_creates_user_with_argon2_hash_and_blocks_role_injection(
    test_db_urls: tuple[str, str], app_engine: Engine, clean_tables: None
) -> None:
    app_url, _ = test_db_urls
    client, _ = _make_client(app_url)
    with client:
        # Attempt to self-assign role=ADMIN must fail structurally.
        res_inj = client.post(
            "/api/v1/auth/register",
            json={"email": "hacker@example.com", "password": "Password123!", "role": "ADMIN"},
        )
        assert res_inj.status_code == 400
        assert res_inj.json()["error"]["code"] == "ERR_002"

        # Normal registration stores lowercased email, USER role, Argon2id hash.
        res = client.post(
            "/api/v1/auth/register",
            json={"email": "  Alice@Example.COM ", "password": "Password123!"},
        )
        assert res.status_code == 201
        data = res.json()["data"]
        assert data["email"] == "alice@example.com"
        assert data["role"] == "USER"
        assert data["is_active"] is True
        assert "password_hash" not in data

        # Duplicate email returns 409 RES_002.
        res_dup = client.post(
            "/api/v1/auth/register",
            json={"email": "alice@example.com", "password": "OtherPassword1!"},
        )
        assert res_dup.status_code == 409
        assert res_dup.json()["error"]["code"] == "RES_002"

    with app_engine.begin() as conn:
        row = conn.execute(
            text("SELECT email, password_hash, role FROM users WHERE email = 'alice@example.com'")
        ).one()
        assert row.role == "USER"
        assert row.password_hash.startswith("$argon2id$")
        assert "Password123!" not in row.password_hash


def test_login_me_and_token_validation(test_db_urls: tuple[str, str], clean_tables: None) -> None:
    app_url, _ = test_db_urls
    client, settings = _make_client(app_url)
    with client:
        reg = client.post(
            "/api/v1/auth/register",
            json={"email": "bob@example.com", "password": "Password123!"},
        )
        assert reg.status_code == 201
        user_id = reg.json()["data"]["id"]

        # Wrong password & unknown email share AUTH_003.
        assert client.post(
            "/api/v1/auth/login",
            json={"email": "bob@example.com", "password": "wrong"},
        ).json()["error"]["code"] == "AUTH_003"
        assert client.post(
            "/api/v1/auth/login",
            json={"email": "nobody@example.com", "password": "wrong"},
        ).json()["error"]["code"] == "AUTH_003"

        login = client.post(
            "/api/v1/auth/login",
            json={"email": "BOB@example.com", "password": "Password123!"},
        )
        assert login.status_code == 200
        token = login.json()["data"]["access_token"]
        assert login.json()["data"]["expires_in"] == 1800

        # Valid token accesses /users/me.
        me = client.get("/api/v1/users/me", headers={"Authorization": f"Bearer {token}"})
        assert me.status_code == 200
        assert me.json()["data"]["id"] == user_id

        # Missing, altered, and expired tokens fail.
        assert client.get("/api/v1/users/me").status_code == 401
        bad = client.get("/api/v1/users/me", headers={"Authorization": f"Bearer {token}tamper"})
        assert bad.status_code == 401
        assert bad.json()["error"]["code"] == "AUTH_001"

        import uuid

        exp_token, _ = create_access_token(
            user_id=uuid.UUID(user_id),
            role="USER",
            settings=settings,
            expires_delta=timedelta(seconds=-5),
        )
        exp_res = client.get("/api/v1/users/me", headers={"Authorization": f"Bearer {exp_token}"})
        assert exp_res.status_code == 401
        assert exp_res.json()["error"]["code"] == "AUTH_002"


def test_patch_me_changes_password_and_blocks_role_mutation(
    test_db_urls: tuple[str, str], clean_tables: None
) -> None:
    app_url, _ = test_db_urls
    client, _ = _make_client(app_url)
    with client:
        client.post("/api/v1/auth/register", json={"email": "carol@example.com", "password": "OldPassword1!"})
        tok = client.post(
            "/api/v1/auth/login",
            json={"email": "carol@example.com", "password": "OldPassword1!"},
        ).json()["data"]["access_token"]
        headers = {"Authorization": f"Bearer {tok}"}

        # Cannot pass role or is_active.
        assert client.patch("/api/v1/users/me", json={"role": "ADMIN"}, headers=headers).status_code == 400

        # Wrong current password rejected.
        bad = client.patch(
            "/api/v1/users/me",
            json={"current_password": "nope", "new_password": "NewPassword2!"},
            headers=headers,
        )
        assert bad.status_code == 401

        # Valid change works and old password stops working.
        ok = client.patch(
            "/api/v1/users/me",
            json={"current_password": "OldPassword1!", "new_password": "NewPassword2!"},
            headers=headers,
        )
        assert ok.status_code == 200
        assert (
            client.post(
                "/api/v1/auth/login",
                json={"email": "carol@example.com", "password": "OldPassword1!"},
            ).status_code
            == 401
        )
        assert (
            client.post(
                "/api/v1/auth/login",
                json={"email": "carol@example.com", "password": "NewPassword2!"},
            ).status_code
            == 200
        )


def test_rbac_admin_script_and_is_active_enforcement(
    test_db_urls: tuple[str, str], app_engine: Engine, clean_tables: None
) -> None:
    app_url, _ = test_db_urls
    session_factory = sessionmaker(bind=app_engine, autoflush=False, autocommit=False)
    with session_factory() as db:
        admin = create_admin_user(db, email="admin@example.com", password="AdminPassword1!")
        assert admin.role == "ADMIN"

    client, _ = _make_client(app_url)
    with client:
        reg_u = client.post("/api/v1/auth/register", json={"email": "dave@example.com", "password": "Password123!"})
        user_id = reg_u.json()["data"]["id"]
        user_tok = client.post(
            "/api/v1/auth/login", json={"email": "dave@example.com", "password": "Password123!"}
        ).json()["data"]["access_token"]
        admin_tok = client.post(
            "/api/v1/auth/login", json={"email": "admin@example.com", "password": "AdminPassword1!"}
        ).json()["data"]["access_token"]

        # USER cannot reach admin endpoints.
        r1 = client.get("/api/v1/admin/users", headers={"Authorization": f"Bearer {user_tok}"})
        assert r1.status_code == 403
        assert r1.json()["error"]["code"] == "PERM_001"
        r2 = client.patch(
            f"/api/v1/admin/users/{user_id}",
            json={"is_active": False},
            headers={"Authorization": f"Bearer {user_tok}"},
        )
        assert r2.status_code == 403

        # ADMIN can list users and deactivate Dave.
        listing = client.get("/api/v1/admin/users", headers={"Authorization": f"Bearer {admin_tok}"})
        assert listing.status_code == 200
        assert listing.json()["data"]["total"] == 2

        # ADMIN cannot deactivate themselves.
        self_deact = client.patch(
            f"/api/v1/admin/users/{admin.id}",
            json={"is_active": False},
            headers={"Authorization": f"Bearer {admin_tok}"},
        )
        assert self_deact.status_code == 400

        deact = client.patch(
            f"/api/v1/admin/users/{user_id}",
            json={"is_active": False},
            headers={"Authorization": f"Bearer {admin_tok}"},
        )
        assert deact.status_code == 200
        assert deact.json()["data"]["is_active"] is False

        # Existing JWT for deactivated user fails immediately on /users/me!
        me_after = client.get("/api/v1/users/me", headers={"Authorization": f"Bearer {user_tok}"})
        assert me_after.status_code == 403
        assert me_after.json()["error"]["code"] == "AUTH_004"

        # Login for deactivated user also fails with AUTH_004.
        login_after = client.post(
            "/api/v1/auth/login", json={"email": "dave@example.com", "password": "Password123!"}
        )
        assert login_after.status_code == 403
        assert login_after.json()["error"]["code"] == "AUTH_004"


def test_login_rate_limiting(test_db_urls: tuple[str, str], clean_tables: None) -> None:
    app_url, _ = test_db_urls
    client, _ = _make_client(app_url, max_login_attempts=3)
    with client:
        client.post("/api/v1/auth/register", json={"email": "eve@example.com", "password": "Password123!"})
        for _ in range(3):
            res = client.post(
                "/api/v1/auth/login", json={"email": "eve@example.com", "password": "wrong-password"}
            )
            assert res.status_code == 401
            assert res.json()["error"]["code"] == "AUTH_003"

        limited = client.post(
            "/api/v1/auth/login", json={"email": "eve@example.com", "password": "Password123!"}
        )
        assert limited.status_code == 429
        assert limited.json()["error"]["code"] == "AUTH_005"
