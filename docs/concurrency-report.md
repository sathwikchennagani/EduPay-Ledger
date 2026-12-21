# Concurrency Proof Report

> **Simulation only** — Educational transaction simulator. All tests executed locally against PostgreSQL 16.16.

---

## 1. Environment

| Component | Value |
|---|---|
| OS | Windows 11 (`Windows-11-10.0.26300-SP0`), 20 logical CPUs |
| Python | `3.14.8` (`backend/.venv`) |
| Database | PostgreSQL `16.16` (native Windows binaries, default `max_connections = 100`, `READ COMMITTED`) |
| DB Role (app) | `ledger_app` (least privilege; `SELECT, INSERT` only on `ledger_events`) |
| FastAPI / SQLAlchemy / psycopg / Uvicorn | `0.168.3` / `2.1.10` / `3.3.10` / `0.58.0` |
| Pool sizing (per worker) | `DB_POOL_SIZE = 15`, `DB_MAX_OVERFLOW = 5`, `DB_POOL_TIMEOUT = 30s` (max 80 across 4 workers) |

---

## 2. Method

- Test suite: [test_concurrency.py](file:///c:/Users/SATHWIK%20CHENNAGANI/OneDrive/Desktop/idempotent/backend/tests/concurrency/test_concurrency.py)
- **Worker topology:** 4 independent Uvicorn OS worker processes running on 4 separate loopback ports (zero shared memory, 4 separate SQLAlchemy connection pools). Client threads are round-robined across the 4 workers (`worker_urls[i % 4]`) so every parallel burst genuinely executes across all 4 worker processes at once.
  - *Why 4 separate worker processes instead of `uvicorn --workers 4` on Windows?* See Section 5 (Issues Found & Fixed).
- **Synchronization:** `ThreadPoolExecutor` + `threading.Barrier` releases all request threads simultaneously.
- **Verification:** Every test asserts **both** HTTP response invariants (status codes, exact JSON bodies, `Idempotent-Replayed` counts, zero 5xx) **and** PostgreSQL state afterward (`transactions`, `idempotency_keys`, `ledger_events`, `duplicate_attempts`, and full `verify_ledger()` SHA-256 chain verification).
- **Repetition:** **20 consecutive runs** (fresh 4-worker cluster launched and torn down cleanly on every run).

---

## 3. Results — 20 Consecutive Runs

- **Runs executed:** `20`
- **Passed:** `20 / 20` (`FAILED = 0`)
- **Total wall time:** `312.53s` (~15.6s per full 9-test run including 4-worker startup & shutdown)
- **Per-run timings:** `13.50s` – `21.28s` (all 9 scenarios green every run)
- **Total concurrent HTTP requests measured:** `2,740` (across 20 runs × 7 burst scenarios) + `100` sequential retries (`test_timeout_and_repeated_retries`) + `100` direct SQL refusal checks (`test_direct_sql_mutation_refused_under_app_role`)

| Scenario | Threads / Run | Total Reqs (20 runs) | Expected DB State & HTTP Result | Min | Avg p50 | Avg p95 | Worst Max | Status |
|---|---:|---:|---|---:|---:|---:|---:|---|
| 10 identical requests, 1 key | 10 | 200 | 1 `COMMITTED` tx, 4 events, 9 `REPLAY` rows, 1 non-replayed / 9 replayed, identical `201` body | 41.6 ms | 180.0 ms | 442.1 ms | 592.8 ms | **PASS (20/20)** |
| 50 identical requests, 1 key | 50 | 1,000 | 1 `COMMITTED` tx, 4 events, 49 `REPLAY` rows, 1 non-replayed / 49 replayed, identical `201` body | 62.8 ms | 1083.1 ms | 2487.7 ms | 2855.6 ms | **PASS (20/20)** |
| 50 distinct transactions | 50 | 1,000 | 50 `COMMITTED` txs, 200 events, 0 replayed, all 50 hash chains valid | 126.5 ms | 232.5 ms | 251.5 ms | 414.5 ms | **PASS (20/20)** |
| 1 key, 10 different payloads | 10 | 200 | 1 `COMMITTED` tx untouched, 9 `409 ERR_005`, 9 `PAYLOAD_CONFLICT` rows | 25.9 ms | 40.6 ms | 43.2 ms | 80.0 ms | **PASS (20/20)** |
| 1 `client_txn_id`, 10 keys | 10 | 200 | 1 `COMMITTED` tx, 1 key row (9 losing keys rolled back), 9 `409 ERR_006` | 21.3 ms | 51.7 ms | 81.6 ms | 168.0 ms | **PASS (20/20)** |
| Retry loop (1 + 5 retries) | 1 (seq) | 120 | 1 `COMMITTED` tx, 4 events, 5 `REPLAY` rows, identical `201` body | — | — | — | — | **PASS (20/20)** |
| Crash between accept & process | 5 | 100 | 1 `COMMITTED` tx, 4 events, 1 non-replayed winner / 4 replayed, identical `201` | 31.6 ms | 44.5 ms | 49.1 ms | 90.1 ms | **PASS (20/20)** |
| 2 simultaneous admin releases | 2 | 40 | 1 `COMMITTED` tx, 4 events, 1 non-replayed / 1 replayed, identical `201` | 17.5 ms | 33.7 ms | 33.7 ms | 54.9 ms | **PASS (20/20)** |
| Direct SQL update/delete/truncate | — | 100 checks | Database refuses all 5 mutations under `ledger_app` | — | — | — | — | **PASS (20/20)** |

---

## 4. Latency Observations

- **`distinct_50` (p50 `232.5 ms`, p95 `251.5 ms`) is ~4.7× faster at p50 and ~9.9× faster at p95 than `identical_50` (p50 `1083.1 ms`, p95 `2487.7 ms`).**
  - This is the exact intended trade-off of our architecture: unrelated transactions never share a global ledger lock (thanks to per-transaction hash chains), while 50 contending retries on the *same* idempotency key serialize cleanly inside PostgreSQL's unique index and `FOR UPDATE` row lock.
- **`conflict_10` (`40.6 ms` p50) and `same_ctxn_10` (`51.7 ms` p50)** fail fast without blocking unrelated traffic.
- Zero `5xx` errors, zero deadlocks, zero corrupted chains across all 20 runs.

---

## 5. Real Issues Caught & Fixed During Concurrency Stress Testing

Running the suite 20 times in a row caught **four genuine issues** that a single green test run would have missed:

1. **Windows orphaned worker teardown (Run 2 of attempt 1):** `proc.terminate()` killed only the Uvicorn supervisor, leaving spawned workers holding PostgreSQL pools until `max_connections` hit `FATAL: remaining connection slots are reserved for roles with the SUPERUSER attribute`. Fixed with `taskkill /PID <pid> /T /F` on Windows.
2. **DB Txn 1 vs DB Txn 2 `Idempotent-Replayed` ordering race (Run 6 of attempt 2):** When a retry (Request B) unblocked and reached `SELECT ... FOR UPDATE` ahead of the original acceptor (Request A), *both* returned `Idempotent-Replayed: true` (0 non-replayed instead of 1). Fixed in [transaction_service.py](file:///c:/Users/SATHWIK%20CHENNAGANI/OneDrive/Desktop/idempotent/backend/app/services/transaction_service.py) so terminal responses (`201`/`422`) set `is_replayed = was_already_terminal` (while `HOLD` `202` uses `accept.is_replay`). Zero duplicate rows existed even before the fix; now the response header is exact too.
3. **`get_current_user` holding read-only `idle in transaction` lock:** Found via `pg_stat_activity` that `get_current_user` left a read-only transaction open holding an `AccessShareLock` on `users` throughout handler execution. Fixed in [dependencies.py](file:///c:/Users/SATHWIK%20CHENNAGANI/OneDrive/Desktop/idempotent/backend/app/api/dependencies.py) by detaching `user` (`db.expunge(user)`) and calling `db.rollback()` immediately after verifying `is_active` (and updating `change_own_password` to re-load the managed row). Also added `SET LOCAL lock_timeout = '10s'` in `clean_tables`.
4. **Windows `uvicorn --workers 4` shared IOCP socket hang:** Intermittent `ReadTimeout` occurred with **zero** active/waiting PostgreSQL queries in superuser `pg_stat_activity` (and empty Uvicorn logs after replacing `subprocess.PIPE` with a temp log file). Documented below as a platform limitation; switching the test harness to 4 independent Uvicorn OS processes on 4 ports fixed it completely and guaranteed true cross-worker parallelism.

---

## 6. Known Limitations

- **Windows multi-worker mode:** `uvicorn --workers 4` on Windows shares a single non-`SO_REUSEPORT` listening socket across spawned `ProactorEventLoop` processes and can intermittently stall loopback accepts under burst load. Production deployments on Linux/EC2 should run behind Gunicorn/Uvicorn with `SO_REUSEPORT` or a load balancer fronting independent worker processes.
- **Single-node PostgreSQL:** All guarantees are verified against one PostgreSQL 16.16 instance. Under high multi-node scale, `max_connections` should be fronted by PgBouncer (transaction pooling carefully verified with prepared statements/advisory locks) and raised above default `100`.
- **Tamper-evident, not tamper-proof:** Verification detects unauthorized modification or tail deletion, but a holder of the PostgreSQL owner role can rewrite an entire chain.
- **Latency includes local Windows process contention:** All 4 workers, PostgreSQL, and 50 client threads ran on the same developer machine; numbers reflect relative contention behavior rather than production network throughput.
