"""Pytest fixtures using a separate PostgreSQL test database built by Alembic."""

import os
from collections.abc import Generator
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import Engine, create_engine, text
from sqlalchemy.orm import Session, sessionmaker

BACKEND_DIR = Path(__file__).resolve().parent.parent

# Ensure module-level `app.main.app = create_app()` can import during pytest collection
# without disabling fail-fast validation in production/Uvicorn startup.
os.environ.setdefault(
    "DATABASE_URL",
    os.environ.get("TEST_DATABASE_URL", "postgresql+psycopg://ledger_app:change_me_app_password@127.0.0.1:5432/ledger_test_db"),
)
os.environ.setdefault("JWT_SECRET_KEY", "test-only-jwt-secret-key-at-least-32-chars-long")


def _alembic_config(migration_url: str) -> Config:
    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    cfg.set_main_option("sqlalchemy.url", migration_url)
    return cfg


def _get_test_urls() -> tuple[str, str]:
    app_url = os.environ.get("TEST_DATABASE_URL")
    owner_url = os.environ.get("TEST_MIGRATION_DATABASE_URL")
    if not app_url or not owner_url:
        pytest.fail(
            "TEST_DATABASE_URL and TEST_MIGRATION_DATABASE_URL must be set to run PostgreSQL integration tests. "
            "SQLite is forbidden."
        )
    if not app_url.startswith(("postgresql://", "postgresql+psycopg://")) or not owner_url.startswith(
        ("postgresql://", "postgresql+psycopg://")
    ):
        pytest.fail("Test database URLs must be PostgreSQL URLs (SQLite is forbidden).")
    return app_url, owner_url


@pytest.fixture(scope="session")
def test_db_urls() -> tuple[str, str]:
    return _get_test_urls()


@pytest.fixture(scope="session")
def migrated_test_db(test_db_urls: tuple[str, str]) -> Generator[tuple[str, str], None, None]:
    app_url, owner_url = test_db_urls
    cfg = _alembic_config(owner_url)
    command.downgrade(cfg, "base")
    command.upgrade(cfg, "head")
    yield app_url, owner_url


@pytest.fixture(scope="session")
def owner_engine(migrated_test_db: tuple[str, str]) -> Generator[Engine, None, None]:
    _, owner_url = migrated_test_db
    engine = create_engine(owner_url, pool_pre_ping=True, connect_args={"options": "-c timezone=UTC"})
    try:
        yield engine
    finally:
        engine.dispose()


@pytest.fixture(scope="session")
def app_engine(migrated_test_db: tuple[str, str]) -> Generator[Engine, None, None]:
    app_url, _ = migrated_test_db
    engine = create_engine(app_url, pool_pre_ping=True, connect_args={"options": "-c timezone=UTC"})
    try:
        yield engine
    finally:
        engine.dispose()


@pytest.fixture()
def app_session(app_engine: Engine) -> Generator[Session, None, None]:
    factory = sessionmaker(bind=app_engine, autoflush=False, autocommit=False, expire_on_commit=False)
    session = factory()
    try:
        yield session
    finally:
        session.rollback()
        session.close()


@pytest.fixture(autouse=False)
def clean_tables(owner_engine: Engine) -> Generator[None, None, None]:
    """Reset table data using the owner role between integration tests (never used by the app)."""
    yield
    with owner_engine.begin() as conn:
        conn.execute(text("SET LOCAL lock_timeout = '10s'"))
        conn.execute(text("ALTER TABLE ledger_events DISABLE TRIGGER trg_ledger_events_no_truncate"))
        conn.execute(
            text(
                "TRUNCATE TABLE login_attempts, anomaly_alerts, duplicate_attempts, ledger_events, "
                "idempotency_keys, transactions, users CASCADE"
            )
        )
        conn.execute(text("ALTER TABLE ledger_events ENABLE TRIGGER trg_ledger_events_no_truncate"))
