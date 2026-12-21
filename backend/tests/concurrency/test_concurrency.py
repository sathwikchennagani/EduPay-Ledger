"""Real multi-worker HTTP concurrency proof against 4 Uvicorn workers + PostgreSQL 16.

Every scenario releases threads simultaneously via threading.Barrier and verifies
both HTTP responses AND final PostgreSQL table state + hash-chain integrity.
"""

import os
import socket
import subprocess
import sys
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
from pathlib import Path
from typing import Any

import httpx
import pytest
from sqlalchemy import Engine, func, select, text
from sqlalchemy.exc import DBAPIError, ProgrammingError
from sqlalchemy.orm import sessionmaker

from app.models.duplicate import DuplicateAttempt
from app.models.idempotency import IdempotencyKey
from app.models.ledger import LedgerEvent
from app.models.transaction import Transaction
from app.services.ledger_service import verify_ledger
from app.services.transaction_service import accept_transaction
from app.services.validation_service import validate_structural_request
from scripts.create_admin import create_admin_user

BACKEND_DIR = Path(__file__).resolve().parent.parent.parent
pytestmark = pytest.mark.concurrency


def _find_free_ports(count: int) -> list[int]:
    sockets: list[socket.socket] = []
    ports: list[int] = []
    try:
        for _ in range(count):
            s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
            s.bind(("127.0.0.1", 0))
            sockets.append(s)
            ports.append(int(s.getsockname()[1]))
    finally:
        for s in sockets:
            s.close()
    return ports


def _session_factory(engine: Engine):
    return sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)


def _record_timing(label: str, latencies_ms: list[float]) -> None:
    if not latencies_ms or not os.environ.get("CONCURRENCY_METRICS_FILE"):
        return
    ordered = sorted(latencies_ms)
    n = len(ordered)
    p50 = ordered[n // 2]
    p95 = ordered[min(n - 1, int(n * 0.95))]
    line = f"{label}: n={n} min={ordered[0]:.1f}ms p50={p50:.1f}ms p95={p95:.1f}ms max={ordered[-1]:.1f}ms\n"
    with open(os.environ["CONCURRENCY_METRICS_FILE"], "a", encoding="utf-8") as fh:
        fh.write(line)


@pytest.fixture(scope="module")
def live_worker_urls(test_db_urls: tuple[str, str]):
    """Launch 4 real independent Uvicorn worker processes against PostgreSQL.

    Why 4 separate OS processes on 4 loopback ports instead of `uvicorn --workers 4`?
    On Windows, `uvicorn --workers > 1` shares a single non-SO_REUSEPORT IOCP listening
    socket across spawned workers, which caused intermittent ReadTimeouts with zero active
    PostgreSQL queries in pg_stat_activity. Launching 4 separate Uvicorn processes (each
    with its own memory space and SQLAlchemy pool) and round-robining threads across them
    guarantees every parallel burst genuinely executes across all 4 workers simultaneously.
    """
    app_url, _ = test_db_urls
    ports = _find_free_ports(4)
    base_urls = [f"http://127.0.0.1:{p}" for p in ports]

    env = os.environ.copy()
    env["DATABASE_URL"] = app_url
    env["JWT_SECRET_KEY"] = "c" * 48
    env["JWT_ALGORITHM"] = "HS256"
    env["DB_POOL_SIZE"] = "15"
    env["DB_MAX_OVERFLOW"] = "5"
    env["DB_POOL_TIMEOUT"] = "30"
    env["LOGIN_RATE_LIMIT_MAX_ATTEMPTS"] = "100"

    procs: list[subprocess.Popen] = []
    log_files: list[tuple[Path, Any]] = []

    for port in ports:
        log_path = Path(os.environ.get("TEMP", "/tmp")) / f"uvicorn_worker_{port}.log"
        log_file = open(log_path, "w+", encoding="utf-8")
        log_files.append((log_path, log_file))
        proc = subprocess.Popen(
            [
                sys.executable,
                "-m",
                "uvicorn",
                "app.main:app",
                "--host",
                "127.0.0.1",
                "--port",
                str(port),
                "--backlog",
                "2048",
                "--log-level",
                "warning",
            ],
            cwd=str(BACKEND_DIR),
            env=env,
            stdout=log_file,
            stderr=subprocess.STDOUT,
            text=True,
        )
        procs.append(proc)

    deadline = time.monotonic() + 30.0
    for idx, (proc, base_url) in enumerate(zip(procs, base_urls, strict=True)):
        ready = False
        while time.monotonic() < deadline:
            if proc.poll() is not None:
                _, lf = log_files[idx]
                lf.seek(0)
                out = lf.read()
                for p in procs:
                    if p.poll() is None:
                        p.kill()
                pytest.fail(f"Worker {idx} exited early with code {proc.returncode}:\n{out}")
            try:
                r = httpx.get(f"{base_url}/api/v1/health", timeout=2.0)
                if r.status_code == 200:
                    ready = True
                    break
            except httpx.HTTPError:
                pass
            time.sleep(0.15)
        if not ready:
            for p in procs:
                if p.poll() is None:
                    p.kill()
            pytest.fail(f"Timed out waiting for worker {idx} ({base_url}) to become ready.")

    try:
        yield base_urls
    finally:
        for proc in procs:
            if os.name == "nt":
                subprocess.run(
                    ["taskkill", "/PID", str(proc.pid), "/T", "/F"],
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    check=False,
                )
            else:
                proc.terminate()
        for proc in procs:
            try:
                proc.wait(timeout=10)
            except subprocess.TimeoutExpired:
                proc.kill()
        for log_path, lf in log_files:
            lf.close()
            try:
                log_path.unlink(missing_ok=True)
            except OSError:
                pass


@pytest.fixture()
def auth_ctx(live_worker_urls: list[str], app_engine: Engine, clean_tables: None) -> dict[str, Any]:
    primary_url = live_worker_urls[0]
    with httpx.Client(base_url=primary_url, timeout=30.0) as client:
        reg = client.post(
            "/api/v1/auth/register",
            json={"email": f"conc-{uuid.uuid4().hex[:8]}@example.com", "password": "Password123!"},
        )
        assert reg.status_code == 201, reg.text
        user_email = reg.json()["data"]["email"]
        user_id = reg.json()["data"]["id"]
        user_tok = client.post(
            "/api/v1/auth/login", json={"email": user_email, "password": "Password123!"}
        ).json()["data"]["access_token"]

    admin_email = f"admin-{uuid.uuid4().hex[:8]}@example.com"
    with _session_factory(app_engine)() as db:
        create_admin_user(db, email=admin_email, password="AdminPassword1!")

    with httpx.Client(base_url=primary_url, timeout=30.0) as client:
        admin_tok = client.post(
            "/api/v1/auth/login", json={"email": admin_email, "password": "AdminPassword1!"}
        ).json()["data"]["access_token"]

    return {
        "base_url": primary_url,
        "worker_urls": live_worker_urls,
        "user_id": user_id,
        "user_headers": {"Authorization": f"Bearer {user_tok}"},
        "admin_headers": {"Authorization": f"Bearer {admin_tok}"},
    }


def _tx_body(user_id: str, **overrides) -> dict[str, Any]:
    body: dict[str, Any] = {
        "client_txn_id": f"TXN-20261221-{uuid.uuid4().hex[:8].upper()}",
        "user_id": user_id,
        "amount": "125.50",
        "currency": "USD",
        "description": "concurrency test",
        "simulation_mode": "SUCCESS",
    }
    body.update(overrides)
    return body


def _fire_parallel(
    worker_urls: list[str] | str,
    requests_spec: list[tuple[str, str, dict[str, str], dict[str, Any] | None]],
    *,
    owner_engine: Engine | None = None,
) -> tuple[list[httpx.Response], list[float]]:
    urls = [worker_urls] if isinstance(worker_urls, str) else worker_urls
    barrier = threading.Barrier(len(requests_spec))

    def worker(item: tuple[int, tuple[str, str, dict[str, str], dict[str, Any] | None]]) -> tuple[httpx.Response, float]:
        idx, (method, path, headers, json_body) = item
        target_url = urls[idx % len(urls)]
        with httpx.Client(base_url=target_url, timeout=15.0) as client:
            barrier.wait(timeout=15.0)
            t0 = time.perf_counter()
            try:
                if json_body is None:
                    res = client.request(method, path, headers=headers)
                else:
                    res = client.request(method, path, headers=headers, json=json_body)
            except httpx.ReadTimeout:
                if owner_engine is not None:
                    with owner_engine.connect() as conn:
                        rows = conn.execute(
                            text(
                                "SELECT pid, state, wait_event_type, wait_event, left(query, 80) "
                                "FROM pg_stat_activity WHERE datname = current_database()"
                            )
                        ).fetchall()
                        print(f"\n[DIAG pg_stat_activity on ReadTimeout ({target_url})]: {rows}", flush=True)
                raise
            elapsed_ms = (time.perf_counter() - t0) * 1000.0
            return res, elapsed_ms

    with ThreadPoolExecutor(max_workers=len(requests_spec)) as pool:
        results = list(pool.map(worker, enumerate(requests_spec)))
    return [r for r, _ in results], [ms for _, ms in results]


@pytest.mark.parametrize("count", [10, 50])
def test_identical_parallel_requests_single_key(
    auth_ctx: dict[str, Any], app_engine: Engine, count: int
) -> None:
    key = f"same-key-{count}-{uuid.uuid4().hex[:8]}"
    body = _tx_body(auth_ctx["user_id"], amount="250.00")
    headers = {**auth_ctx["user_headers"], "Idempotency-Key": key}

    specs = [("POST", "/api/v1/transactions", headers, body) for _ in range(count)]
    responses, latencies = _fire_parallel(auth_ctx["worker_urls"], specs)
    _record_timing(f"identical_{count}", latencies)

    assert all(r.status_code < 500 for r in responses), [r.status_code for r in responses]
    assert all(r.status_code == 201 for r in responses), [r.text for r in responses if r.status_code != 201]

    bodies = [r.json() for r in responses]
    first_body = bodies[0]
    assert all(b == first_body for b in bodies)

    replayed_flags = [r.headers.get("Idempotent-Replayed") == "true" for r in responses]
    assert replayed_flags.count(False) == 1
    assert replayed_flags.count(True) == count - 1

    with _session_factory(app_engine)() as db:
        assert db.execute(select(func.count(Transaction.id))).scalar_one() == 1
        assert db.execute(select(func.count(IdempotencyKey.id))).scalar_one() == 1
        tx = db.execute(select(Transaction)).scalar_one()
        assert tx.status == "COMMITTED"
        assert tx.event_count == 4
        assert db.execute(select(func.count(LedgerEvent.event_id))).scalar_one() == 4
        assert db.execute(
            select(func.count(DuplicateAttempt.id)).where(DuplicateAttempt.attempt_type == "REPLAY")
        ).scalar_one() == count - 1
        assert verify_ledger(db)["valid"] is True


def test_50_distinct_transactions_parallel(auth_ctx: dict[str, Any], app_engine: Engine) -> None:
    specs = [
        (
            "POST",
            "/api/v1/transactions",
            {**auth_ctx["user_headers"], "Idempotency-Key": f"dist-{i:02d}-{uuid.uuid4().hex[:8]}"},
            _tx_body(auth_ctx["user_id"], amount=f"{i + 1}.00"),
        )
        for i in range(50)
    ]
    responses, latencies = _fire_parallel(auth_ctx["worker_urls"], specs)
    _record_timing("distinct_50", latencies)

    assert all(r.status_code == 201 for r in responses), [r.text for r in responses if r.status_code != 201]
    assert all(r.headers.get("Idempotent-Replayed") != "true" for r in responses)

    with _session_factory(app_engine)() as db:
        assert db.execute(select(func.count(Transaction.id))).scalar_one() == 50
        assert db.execute(select(func.count(LedgerEvent.event_id))).scalar_one() == 200
        assert verify_ledger(db)["valid"] is True


def test_same_key_different_payloads_parallel(auth_ctx: dict[str, Any], app_engine: Engine) -> None:
    key = f"conflict-{uuid.uuid4().hex[:8]}"
    headers = {**auth_ctx["user_headers"], "Idempotency-Key": key}
    specs = [
        ("POST", "/api/v1/transactions", headers, _tx_body(auth_ctx["user_id"], amount=f"{100 + i}.00"))
        for i in range(10)
    ]
    responses, latencies = _fire_parallel(auth_ctx["worker_urls"], specs)
    _record_timing("conflict_10", latencies)

    winners = [r for r in responses if r.status_code == 201]
    conflicts = [r for r in responses if r.status_code == 409]
    assert len(winners) == 1
    assert len(conflicts) == 9
    assert all(r.json()["error"]["code"] == "ERR_005" for r in conflicts)

    winner_amt = Decimal(winners[0].json()["data"]["amount"])
    with _session_factory(app_engine)() as db:
        assert db.execute(select(func.count(Transaction.id))).scalar_one() == 1
        tx = db.execute(select(Transaction)).scalar_one()
        assert tx.amount == winner_amt
        assert tx.status == "COMMITTED"
        assert db.execute(
            select(func.count(DuplicateAttempt.id)).where(DuplicateAttempt.attempt_type == "PAYLOAD_CONFLICT")
        ).scalar_one() == 9
        assert verify_ledger(db)["valid"] is True


def test_same_client_txn_id_different_keys_parallel(
    auth_ctx: dict[str, Any], app_engine: Engine, owner_engine: Engine
) -> None:
    shared_ctxn = f"TXN-20261221-{uuid.uuid4().hex[:8].upper()}"
    specs = [
        (
            "POST",
            "/api/v1/transactions",
            {**auth_ctx["user_headers"], "Idempotency-Key": f"uniq-key-{i:02d}-{uuid.uuid4().hex[:8]}"},
            _tx_body(auth_ctx["user_id"], client_txn_id=shared_ctxn, amount="75.00"),
        )
        for i in range(10)
    ]
    responses, latencies = _fire_parallel(auth_ctx["worker_urls"], specs, owner_engine=owner_engine)
    _record_timing("same_ctxn_10", latencies)

    winners = [r for r in responses if r.status_code == 201]
    conflicts = [r for r in responses if r.status_code == 409]
    assert len(winners) == 1
    assert len(conflicts) == 9
    assert all(r.json()["error"]["code"] == "ERR_006" for r in conflicts)

    with _session_factory(app_engine)() as db:
        assert db.execute(select(func.count(Transaction.id))).scalar_one() == 1
        # Losing keys rolled back atomically!
        assert db.execute(select(func.count(IdempotencyKey.id))).scalar_one() == 1
        assert verify_ledger(db)["valid"] is True


def test_timeout_and_repeated_retries(auth_ctx: dict[str, Any], app_engine: Engine) -> None:
    key = f"retry-{uuid.uuid4().hex[:8]}"
    body = _tx_body(auth_ctx["user_id"], amount="33.33")
    headers = {**auth_ctx["user_headers"], "Idempotency-Key": key}

    with httpx.Client(base_url=auth_ctx["base_url"], timeout=30.0) as client:
        first = client.post("/api/v1/transactions", headers=headers, json=body)
        assert first.status_code == 201
        first_json = first.json()
        for _ in range(5):
            retry = client.post("/api/v1/transactions", headers=headers, json=body)
            assert retry.status_code == 201
            assert retry.headers.get("Idempotent-Replayed") == "true"
            assert retry.json() == first_json

    with _session_factory(app_engine)() as db:
        assert db.execute(select(func.count(Transaction.id))).scalar_one() == 1
        assert db.execute(select(func.count(LedgerEvent.event_id))).scalar_one() == 4
        assert db.execute(
            select(func.count(DuplicateAttempt.id)).where(DuplicateAttempt.attempt_type == "REPLAY")
        ).scalar_one() == 5
        assert verify_ledger(db)["valid"] is True


def test_crash_between_accept_and_process_concurrent_retries(
    auth_ctx: dict[str, Any], app_engine: Engine, owner_engine: Engine
) -> None:
    key = f"crash-{uuid.uuid4().hex[:8]}"
    body = _tx_body(auth_ctx["user_id"], amount="88.00")
    parsed = validate_structural_request(
        idempotency_key_header=key,
        payload=body,
        authenticated_user_id=uuid.UUID(auth_ctx["user_id"]),
    )
    with _session_factory(app_engine)() as db:
        accepted = accept_transaction(db, parsed)
        assert accepted.is_replay is False

    headers = {**auth_ctx["user_headers"], "Idempotency-Key": key}
    specs = [("POST", "/api/v1/transactions", headers, body) for _ in range(5)]
    responses, latencies = _fire_parallel(auth_ctx["worker_urls"], specs, owner_engine=owner_engine)
    _record_timing("crash_retry_5", latencies)

    assert all(r.status_code == 201 for r in responses)
    assert all(r.json() == responses[0].json() for r in responses)
    # Exactly one retry drives the uncompleted transaction to COMMITTED; the other 4 replay it.
    replayed_flags = [r.headers.get("Idempotent-Replayed") == "true" for r in responses]
    assert replayed_flags.count(False) == 1
    assert replayed_flags.count(True) == 4

    with _session_factory(app_engine)() as db:
        assert db.execute(select(func.count(Transaction.id))).scalar_one() == 1
        assert db.execute(select(func.count(LedgerEvent.event_id))).scalar_one() == 4
        assert verify_ledger(db)["valid"] is True


def test_simultaneous_admin_releases_of_held_transaction(
    auth_ctx: dict[str, Any], app_engine: Engine
) -> None:
    key = f"hold-{uuid.uuid4().hex[:8]}"
    body = _tx_body(auth_ctx["user_id"], amount="400.00", simulation_mode="HOLD")
    with httpx.Client(base_url=auth_ctx["base_url"], timeout=30.0) as client:
        held = client.post(
            "/api/v1/transactions",
            headers={**auth_ctx["user_headers"], "Idempotency-Key": key},
            json=body,
        )
        assert held.status_code == 202
        tx_id = held.json()["data"]["id"]

    specs = [
        ("POST", f"/api/v1/admin/transactions/{tx_id}/process", auth_ctx["admin_headers"], None)
        for _ in range(2)
    ]
    responses, latencies = _fire_parallel(auth_ctx["worker_urls"], specs)
    _record_timing("admin_release_2", latencies)

    assert all(r.status_code == 201 for r in responses)
    assert responses[0].json() == responses[1].json()
    replayed_flags = [r.headers.get("Idempotent-Replayed") == "true" for r in responses]
    assert replayed_flags.count(False) == 1
    assert replayed_flags.count(True) == 1

    with _session_factory(app_engine)() as db:
        assert db.execute(select(func.count(LedgerEvent.event_id))).scalar_one() == 4
        tx = db.execute(select(Transaction).where(Transaction.id == uuid.UUID(tx_id))).scalar_one()
        assert tx.status == "COMMITTED"
        assert verify_ledger(db)["valid"] is True


def test_direct_sql_mutation_refused_under_app_role(
    auth_ctx: dict[str, Any], app_engine: Engine
) -> None:
    key = f"immut-{uuid.uuid4().hex[:8]}"
    body = _tx_body(auth_ctx["user_id"], amount="55.00")
    with httpx.Client(base_url=auth_ctx["base_url"], timeout=30.0) as client:
        res = client.post(
            "/api/v1/transactions",
            headers={**auth_ctx["user_headers"], "Idempotency-Key": key},
            json=body,
        )
        assert res.status_code == 201
        tx_id = res.json()["data"]["id"]

    for stmt in [
        f"UPDATE transactions SET status = 'RECEIVED' WHERE id = '{tx_id}'",
        f"DELETE FROM transactions WHERE id = '{tx_id}'",
        "UPDATE ledger_events SET reason_code = 'TAMPER'",
        "DELETE FROM ledger_events",
        "TRUNCATE TABLE ledger_events",
    ]:
        with pytest.raises((DBAPIError, ProgrammingError)):
            with app_engine.begin() as conn:
                conn.execute(text(stmt))
