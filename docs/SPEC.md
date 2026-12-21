# Specification & Design Analysis

> **Simulation only** — This project is an educational transaction simulator, not a bank or payment gateway. It must never store real money, card numbers, or bank details.

---

## 1. Requirements Analysis

### Goals
Build an **Idempotent Digital Transaction Validation & State-Integrity Ledger** that:
- Prevents duplicate transactions under sequential retries and parallel submissions across multiple workers.
- Distinguishes **structural errors** (do not consume the idempotency key or create a transaction) from **business rejections** (persisted as `REJECTED`, bound to the key, and replayed verbatim).
- Enforces legal transaction state transitions and terminal immutability inside PostgreSQL itself.
- Records a **tamper-evident** (not tamper-proof) per-transaction SHA-256 hash chain in an append-only ledger.
- Detects suspicious activity via post-commit, isolated anomaly detection rules.
- Provides a clean fintech web UI with a dedicated concurrency/idempotency simulation panel and "Simulation only" labeling.

### Non-Goals
- No real money movement, card/bank data, external payment rails, or AWS calls/SDKs.
- No SQLite substitution anywhere (including unit/integration/concurrency tests).
- No distributed queue/cache in local runtime (only the clean `TransactionDispatcher` and `Notifier` interfaces used locally).

### Local Environment Findings (Inspected Before Phase 1)
| Tool / Runtime | Status | Note |
|---|---|---|
| Python | `3.14.8` | Very recent release; verify prebuilt wheels for `psycopg`, `pydantic-core`, and `argon2-cffi` in Phase 1. |
| Node.js / npm | `v24.14.0` / `11.9.0` | Ready for Vite + React. |
| PostgreSQL (`psql`) | **Not found** in PATH or `C:\Program Files\PostgreSQL` | Must be installed (native or Docker) before Phase 1. |
| Docker | **Not found** in PATH or `C:\Program Files\Docker` | Native PostgreSQL install on Windows is likely needed unless Docker Desktop is installed. |
| Git | Available (repo not yet initialized) | `git init` deferred until Phase 0 approval. |

---

## 2. How Each Non-Negotiable Invariant Is Enforced

| # | Invariant | Primary Enforcement | Verification |
|---|---|---|---|
| 1 | One `(user_id, idempotency_key)` creates at most one transaction | `UNIQUE (user_id, idempotency_key)` and `UNIQUE (transaction_id)` on `idempotency_keys`; first write of DB Txn 1 is `INSERT ... ON CONFLICT (user_id, idempotency_key) DO NOTHING RETURNING` | Parallel 10/50-request HTTP barrier tests across 4 Uvicorn workers + direct DB assertions |
| 2 | Same key + different payload rejected without changing original | Canonical SHA-256 `request_hash` check in DB Txn 1 (`READ COMMITTED` new statement); mismatch inserts only `duplicate_attempts` (`PAYLOAD_CONFLICT`) and returns HTTP 409 `ERR_005` | Sequential + concurrent conflict tests asserting original row and ledger remain identical |
| 3 | Correctness from PostgreSQL only (multi-worker safe) | `UNIQUE` constraints, `ON CONFLICT DO NOTHING`, `SELECT ... FOR UPDATE`, atomic DB transactions, zero in-process locks/caches | 20 consecutive runs of the concurrency suite against 4 Uvicorn workers |
| 4 | State change & ledger event commit atomically | Single SQLAlchemy session per request, explicit DB txn boundaries in services, `session.flush()` after each transition, rollback on any error | Forced mid-transition exception test confirming zero partial state or orphan events |
| 5 | `COMMITTED` and `REJECTED` are terminal | PostgreSQL `BEFORE UPDATE OR DELETE` trigger on `transactions` rejecting any change when `OLD.status IN ('COMMITTED', 'REJECTED')`, plus `CHECK` constraints and immutable-column checks | Direct SQL `UPDATE`/`DELETE` tests under the restricted app DB role |
| 6 | `ledger_events` is append-only | PostgreSQL `BEFORE UPDATE OR DELETE` (row) and `BEFORE TRUNCATE` (statement) triggers raising exceptions, **plus** restricted app role granted only `SELECT, INSERT` on `ledger_events` (revoked `UPDATE, DELETE, TRUNCATE`) | Direct SQL `UPDATE`/`DELETE`/`TRUNCATE` tests under the app DB role |
| 7 | Money is `Decimal` / `NUMERIC(20,6)` / JSON string | Custom Pydantic parsing (strict string input, rejects `NaN`/`Infinity`/excess digits), Python `Decimal`, SQLAlchemy `Numeric(20,6)`, JSON string serialization, canonical Decimal normalization | Unit tests verifying no `float` types in schemas, models, hash builder, or responses |

---

## 3. Database Schema Design

All tables use `TIMESTAMPTZ` in UTC, UUID primary keys (or UUID for `ledger_events.event_id` so the event hash can include `event_id` before insert without ever updating the ledger row — see Note below), explicit named constraints, and Alembic migrations.

### Two Database Roles
1. **Owner / migration role** (e.g., `ledger_owner`): runs Alembic migrations, owns tables/functions/triggers. Used **only** for migrations and tamper-detection verification tests in a disposable test database.
2. **Application role** (e.g., `ledger_app`): runtime API role with least privilege:
   - `SELECT, INSERT, UPDATE` on `transactions` (trigger enforces transition & terminal rules)
   - `SELECT, INSERT, UPDATE` on `idempotency_keys`
   - `SELECT, INSERT` **only** on `ledger_events` (`UPDATE`, `DELETE`, `TRUNCATE` revoked)
   - `SELECT, INSERT` on `duplicate_attempts`
   - `SELECT, INSERT, UPDATE` on `anomaly_alerts`
   - `SELECT, INSERT, UPDATE` on `users`
   - No `TRUNCATE`, `DROP`, `ALTER`, or trigger-modification privileges anywhere.

### Tables

#### `users`
| Column | Type | Constraints / Notes |
|---|---|---|
| `id` | `UUID` | PK (`pk_users`) |
| `email` | `VARCHAR(255)` | NOT NULL, `UNIQUE` (`uq_users_email`), stored lowercased + trimmed; `CHECK (email = lower(email))` |
| `password_hash` | `TEXT` | NOT NULL (Argon2id hash) |
| `role` | `VARCHAR(16)` | NOT NULL, `CHECK (role IN ('ADMIN', 'USER'))` |
| `is_active` | `BOOLEAN` | NOT NULL, default `true` |
| `created_at` | `TIMESTAMPTZ` | NOT NULL, default `now()` |

#### `transactions`
| Column | Type | Constraints / Notes |
|---|---|---|
| `id` | `UUID` | PK (`pk_transactions`) |
| `user_id` | `UUID` | NOT NULL, FK → `users(id)` (`fk_transactions_user_id`) |
| `client_txn_id` | `VARCHAR(21)` | NOT NULL (`TXN-YYYYMMDD-XXXXXXXX`); `UNIQUE (user_id, client_txn_id)` (`uq_transactions_user_client_txn`) |
| `amount` | `NUMERIC(20,6)` | NOT NULL (stores invalid values like `0`, `-5`, `10.123` on `REJECTED` rows) |
| `currency` | `VARCHAR(3)` | NOT NULL (stored uppercased; unsupported codes allowed on `REJECTED` rows) |
| `description` | `TEXT` | NULL |
| `simulation_mode` | `VARCHAR(32)` | NOT NULL, `CHECK (simulation_mode IN ('SUCCESS', 'PROCESSING_FAILURE', 'HOLD'))` |
| `status` | `VARCHAR(16)` | NOT NULL, `CHECK (status IN ('RECEIVED', 'VALIDATED', 'PROCESSING', 'COMMITTED', 'REJECTED'))` |
| `rejection_code` | `VARCHAR(16)` | NULL |
| `rejection_reason` | `TEXT` | NULL |
| `last_event_hash` | `CHAR(64)` | NOT NULL (updated atomically with each new ledger event) |
| `event_count` | `INTEGER` | NOT NULL, `CHECK (event_count >= 1)` |
| `created_at` | `TIMESTAMPTZ` | NOT NULL |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL |

**Check constraints on `transactions`:**
- `ck_transactions_rejected_details`: `(status <> 'REJECTED') OR (rejection_code IS NOT NULL AND rejection_reason IS NOT NULL)`
- `ck_transactions_non_rejected_no_code`: `(status = 'REJECTED') OR (rejection_code IS NULL AND rejection_reason IS NULL)`
- `ck_transactions_committed_positive`: `(status <> 'COMMITTED') OR (amount > 0)`

**Indexes on `transactions`:**
- `(user_id, created_at DESC)` — user history & pagination
- `(status, created_at DESC)` — status filtering & dashboard breakdown
- `(currency, created_at DESC)` — currency filtering & volume charts
- `(user_id, status, created_at DESC)` — `EXCESSIVE_FAILURES` anomaly window
- `(amount)` — amount range filtering

#### `idempotency_keys`
| Column | Type | Constraints / Notes |
|---|---|---|
| `id` | `UUID` | PK (`pk_idempotency_keys`) |
| `user_id` | `UUID` | NOT NULL, FK → `users(id)` |
| `idempotency_key` | `VARCHAR(128)` | NOT NULL |
| `request_hash` | `CHAR(64)` | NOT NULL (SHA-256 hex) |
| `transaction_id` | `UUID` | NULL during step 2→3 of DB Txn 1, populated before commit; `UNIQUE` (`uq_idempotency_keys_transaction_id`), FK → `transactions(id)`. Deferred constraint trigger enforces `transaction_id IS NOT NULL` at `COMMIT` time. |
| `response_status` | `INTEGER` | NULL until terminal result is committed |
| `response_body` | `JSONB` | NULL until terminal result is committed |
| `created_at` | `TIMESTAMPTZ` | NOT NULL |
| `completed_at` | `TIMESTAMPTZ` | NULL until terminal result is committed |

**Unique constraint:** `uq_idempotency_keys_user_key` on `(user_id, idempotency_key)`. Keys never expire in this version.

#### `ledger_events`
| Column | Type | Constraints / Notes |
|---|---|---|
| `event_id` | `UUID` | PK (`pk_ledger_events`) — generated in Python so `event_hash` covers `event_id` on initial `INSERT` without ever updating the row |
| `transaction_id` | `UUID` | NOT NULL, FK → `transactions(id)` |
| `sequence_no` | `INTEGER` | NOT NULL, `CHECK (sequence_no >= 1)`; `UNIQUE (transaction_id, sequence_no)` |
| `previous_state` | `VARCHAR(16)` | NULL only when `sequence_no = 1` (`CHECK ((sequence_no = 1 AND previous_state IS NULL) OR (sequence_no > 1 AND previous_state IS NOT NULL))`) |
| `new_state` | `VARCHAR(16)` | NOT NULL, `CHECK (new_state IN ('RECEIVED', 'VALIDATED', 'PROCESSING', 'COMMITTED', 'REJECTED'))` |
| `reason_code` | `VARCHAR(32)` | NULL |
| `metadata` | `JSONB` | NOT NULL, default `'{}'::jsonb` |
| `created_at` | `TIMESTAMPTZ` | NOT NULL (UTC, assigned in Python) |
| `previous_hash` | `CHAR(64)` | NULL only when `sequence_no = 1` (`CHECK ((sequence_no = 1 AND previous_hash IS NULL) OR (sequence_no > 1 AND previous_hash IS NOT NULL))`) |
| `event_hash` | `CHAR(64)` | NOT NULL |

**Indexes on `ledger_events`:** `(transaction_id, sequence_no ASC)` (via unique constraint), `(created_at DESC)` for global ledger listing.

#### `duplicate_attempts`
| Column | Type | Constraints / Notes |
|---|---|---|
| `id` | `UUID` | PK (`pk_duplicate_attempts`) |
| `user_id` | `UUID` | NOT NULL, FK → `users(id)` |
| `idempotency_key` | `VARCHAR(128)` | NOT NULL |
| `transaction_id` | `UUID` | NOT NULL, FK → `transactions(id)` |
| `attempt_type` | `VARCHAR(32)` | NOT NULL, `CHECK (attempt_type IN ('REPLAY', 'PAYLOAD_CONFLICT'))` |
| `request_hash` | `CHAR(64)` | NOT NULL |
| `created_at` | `TIMESTAMPTZ` | NOT NULL |

**Indexes:** `(user_id, created_at DESC)`, `(user_id, idempotency_key, created_at DESC)` (for `DUPLICATE_BURST` & `HIGH_FREQUENCY` windows).

#### `anomaly_alerts`
| Column | Type | Constraints / Notes |
|---|---|---|
| `id` | `UUID` | PK (`pk_anomaly_alerts`) |
| `user_id` | `UUID` | NOT NULL, FK → `users(id)` |
| `transaction_id` | `UUID` | NULL, FK → `transactions(id)` |
| `rule_code` | `VARCHAR(32)` | NOT NULL, `CHECK (rule_code IN ('DUPLICATE_BURST', 'EXCESSIVE_FAILURES', 'LARGE_AMOUNT', 'HIGH_FREQUENCY'))` |
| `severity` | `VARCHAR(16)` | NOT NULL, `CHECK (severity IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL'))` |
| `details` | `JSONB` | NOT NULL |
| `window_start` | `TIMESTAMPTZ` | NOT NULL |
| `status` | `VARCHAR(16)` | NOT NULL, `CHECK (status IN ('OPEN', 'REVIEWED', 'DISMISSED'))`, default `'OPEN'` |
| `created_at` | `TIMESTAMPTZ` | NOT NULL |

**Proposed uniqueness fix (see Open Question #1):**
- Partial unique index `uq_anomaly_alerts_window` on `(rule_code, user_id, window_start) WHERE rule_code <> 'LARGE_AMOUNT'`
- Partial unique index `uq_anomaly_alerts_large_amount` on `(rule_code, transaction_id) WHERE rule_code = 'LARGE_AMOUNT'`
- (Optional pending approval: include `idempotency_key` for `DUPLICATE_BURST` if bursts on separate keys in the same 5-minute window should each alert.)

### Database Triggers (via Alembic Migrations)
1. **`trg_transactions_insert_guard` (`BEFORE INSERT ON transactions`)**:
   - Forces `NEW.status = 'RECEIVED'`, `NEW.event_count = 1`, `NEW.rejection_code IS NULL`, `NEW.rejection_reason IS NULL`.
2. **`trg_transactions_update_guard` (`BEFORE UPDATE ON transactions`)**:
   - Rejects any update if `OLD.status IN ('COMMITTED', 'REJECTED')`.
   - Rejects any change to `id`, `user_id`, `client_txn_id`, `amount`, `currency`, `description`, `simulation_mode`, or `created_at`.
   - Allows only legal state transitions:
     - `RECEIVED` → `VALIDATED` or `REJECTED`
     - `VALIDATED` → `PROCESSING` or `REJECTED`
     - `PROCESSING` → `COMMITTED` or `REJECTED`
   - Rejects any no-op state update (`OLD.status = NEW.status`) unless only `updated_at` changes — wait, since `last_event_hash` and `event_count` are updated together with `status` in the same `UPDATE` statement (computed in Python before issuing the SQL `UPDATE`), we can simply forbid `OLD.status = NEW.status` completely and require `NEW.event_count = OLD.event_count + 1` on every state transition!
3. **`trg_transactions_delete_guard` (`BEFORE DELETE ON transactions`)**:
   - Always blocks deleting terminal rows (and in fact we block `DELETE` on `transactions` for the app role entirely, keeping the trigger guard for `COMMITTED` / `REJECTED` too).
4. **`trg_idempotency_keys_require_txn` (`CONSTRAINT TRIGGER ... DEFERRABLE INITIALLY DEFERRED ON idempotency_keys`)**:
   - At `COMMIT`, asserts `NEW.transaction_id IS NOT NULL` so no dangling key can ever be committed.
5. **`trg_ledger_events_no_update_delete` (`BEFORE UPDATE OR DELETE ON ledger_events FOR EACH ROW`)**:
   - Unconditionally raises an exception.
6. **`trg_ledger_events_no_truncate` (`BEFORE TRUNCATE ON ledger_events FOR EACH STATEMENT`)**:
   - Unconditionally raises an exception.

---

## 4. Processing Semantics, Hashing & Verification

### Request Hashing
- Canonical JSON: `json.dumps(payload_dict, sort_keys=True, separators=(",", ":"), ensure_ascii=True)`.
- Fields hashed: `client_txn_id`, `user_id`, `amount` (normalized decimal string without rounding or scientific notation; `-0` → `"0"`), `currency` (uppercased), `description` (omitted treated as `null`), `simulation_mode`.
- Unknown fields are rejected as a structural error (`ERR_002`, HTTP 400).
- Hash algorithm: SHA-256 hex digest (64 lowercase chars).

### Ledger Event Hashing (Tamper-Evident, Not Tamper-Proof)
- Canonical JSON over **every** column of the event: `event_id`, `transaction_id`, `sequence_no`, `previous_state`, `new_state`, `reason_code`, `metadata`, `created_at` (ISO-8601 UTC normalized to microseconds, e.g. `2026-12-21T06:00:00.123456Z`), `previous_hash`.
- Per-transaction chains avoid any global serialization lock across unrelated users/transactions.
- `transactions.last_event_hash` and `transactions.event_count` detect truncation of the final event(s) of a chain.
- **Honest security note:** Hash chains are **tamper-evident**, not tamper-proof. Anyone holding PostgreSQL owner/superuser credentials can drop triggers, alter rows, recompute the entire chain, and update `transactions.last_event_hash`. Mitigations in production would include periodic external anchoring (e.g., signing root hashes to immutable WORM storage).

### Replay Semantics
- Successful replay (`Idempotency-Key` matches existing `request_hash`, and `response_status` is stored):
  - Returns stored `response_status` (201 or 422) and exact stored `response_body` (including original `request_id`).
  - Adds HTTP header: `Idempotent-Replayed: true`.
- Retry while transaction is incomplete (e.g., crash between DB Txn 1 and DB Txn 2):
  - DB Txn 1 records `REPLAY`, finds `response_status IS NULL`, proceeds to DB Txn 2 which completes the transaction once and stores the final response.
- Retry while transaction is `HOLD` (and not yet released by admin):
  - DB Txn 1 records `REPLAY`, DB Txn 2 sees `HOLD`, leaves status `RECEIVED`, returns 202 (with `Idempotent-Replayed: true` if it is a replay). See Open Question #2.

---

## 5. API Contract (`/api/v1`)

All responses share this envelope (including FastAPI validation error overrides):
```json
{
  "success": true,
  "data": {},
  "error": null,
  "request_id": "uuid"
}
```
On error:
```json
{
  "success": false,
  "data": null,
  "error": {
    "code": "ERR_005",
    "message": "Idempotency key reused with a different payload.",
    "details": {}
  },
  "request_id": "uuid"
}
```

### Endpoints
| Method & Path | Auth | Notes |
|---|---|---|
| `GET /health` | Public | DB connectivity check (also usable without `/api/v1`? Mounted at `/api/v1/health` and optionally `/health` — confirm in Phase 1). |
| `POST /api/v1/auth/register` | Public | Always creates `role='USER'`. Ignores/rejects any role field. |
| `POST /api/v1/auth/login` | Public | Rate-limited. Returns short-lived JWT + user info. |
| `GET /api/v1/users/me` | Auth | Current user profile. |
| `PATCH /api/v1/users/me` | Auth | Update allowed self-service fields only (see Open Question #6). |
| `POST /api/v1/transactions` | Auth | Requires `Idempotency-Key` header (8–128 safe chars). Returns `201` (committed), `202` (held), `422` (business rejection), or `400/403/409` (structural error). |
| `GET /api/v1/transactions` | Auth | Paginated list, search (`client_txn_id`/description), filters (`status`, `currency`, date range, amount range). |
| `GET /api/v1/transactions/{id}` | Auth | Own records only for `USER` (404 for another user's ID). |
| `GET /api/v1/transactions/{id}/ledger` | Auth | Full ordered event chain for the transaction (404 if not owned). |
| `GET /api/v1/ledger` | Auth | Paginated ledger events (scoped to user unless `ADMIN`). |
| `GET /api/v1/duplicates` | Auth | Paginated `duplicate_attempts` (scoped unless `ADMIN`). |
| `GET /api/v1/anomalies` | Auth | Paginated `anomaly_alerts` (scoped unless `ADMIN`). |
| `GET /api/v1/dashboard/summary` | Auth | Counts + per-currency totals (never summing across currencies) + time series & status breakdown. |
| `PATCH /api/v1/admin/anomalies/{id}` | `ADMIN` | Transition alert status (`OPEN`, `REVIEWED`, `DISMISSED`). |
| `POST /api/v1/admin/transactions/{id}/process` | `ADMIN` | Release a `HOLD` transaction (or safely return stored response if already terminal). |
| `GET /api/v1/admin/users` | `ADMIN` | Paginated users list. |
| `PATCH /api/v1/admin/users/{id}` | `ADMIN` | Update `is_active` (see Open Question #6 for role edits). |
| `GET /api/v1/admin/ledger/verify` | `ADMIN` | Recomputes every chain; reports valid count and first broken event if any. |

### Error & Rejection Codes
| Code | HTTP | Meaning | Type |
|---|---|---|---|
| `ERR_001` | 400 | Required field or header missing | Structural |
| `ERR_002` | 400 | Malformed value/JSON (`NaN`, `Infinity`, unknown field, >6 decimals or >14 integer digits, invalid enum/UUID/header format) | Structural |
| `ERR_003` | 400 | Invalid `client_txn_id` format (`^TXN-\d{8}-[A-Z0-9]{8}$`) | Structural |
| `ERR_004` | 403 | `user_id` does not match authenticated token subject | Structural |
| `ERR_005` | 409 | Idempotency key reused with a different payload | Structural |
| `ERR_006` | 409 | `client_txn_id` already used under another key (same user) | Structural |
| `ERR_007` | 422 | Amount not positive (`<= 0`) | Business |
| `ERR_008` | 422 | More than 2 decimal places (up to 6 decimal places, storable in `NUMERIC(20,6)`) | Business |
| `ERR_009` | 422 | Unsupported currency (not in `INR`, `USD`, `EUR`, `GBP`) | Business |
| `ERR_010` | 422 | Amount above configured currency limit | Business |
| `ERR_011` | 422 | Simulated processing failure (`PROCESSING_FAILURE`) | Business |
| `AUTH_001` | 401 | Missing or malformed/invalid token | Auth |
| `AUTH_002` | 401 | Expired token | Auth |
| `AUTH_003` | 401 | Invalid email or password | Auth |
| `AUTH_004` | 403 | User account is inactive | Auth |
| `AUTH_005` | 429 | Too many login attempts (rate limited) | Auth |
| `PERM_001` | 403 | Admin role required | Permission |
| `RES_001` | 404 | Resource not found (or owned by another user) | Not found |
| `RES_002` | 409 | Email already registered | Conflict |
| `SYS_001` | 500 | Unexpected internal error | System |
| `SYS_002` | 503 | Database unavailable | System |

*(Note: Structural errors create no transaction and do not consume the idempotency key. Business rejections persist as `REJECTED`, bind to the key, and replay the same HTTP 422 body.)*

---

## 6. Anomaly Detection Rules (Post-Commit, Separate DB Transaction)

Runs **after** DB Txn 2 commits, in its own DB session/transaction. Any exception is logged and never alters the transaction response.

| Rule | Threshold (configurable) | Fixed Window | Uniqueness | Default Severity |
|---|---|---|---|---|
| `DUPLICATE_BURST` | `>= 5` duplicate attempts on one key | 5 minutes | See Open Question #1 | `HIGH` |
| `EXCESSIVE_FAILURES` | `>= 5` `REJECTED` transactions by one user | 10 minutes | `(rule_code, user_id, window_start)` | `HIGH` |
| `LARGE_AMOUNT` | `>= 80%` of currency limit | 1-minute bucket (or txn timestamp) | `(rule_code, transaction_id)` | `MEDIUM` |
| `HIGH_FREQUENCY` | `>= 20` requests by one user (txns + duplicate attempts) | 1 minute | `(rule_code, user_id, window_start)` | `MEDIUM` |

Alerts are inserted with `INSERT ... ON CONFLICT DO NOTHING` and dispatched to `Notifier` (local logger implementation only) **only** when a new alert row is actually inserted.

---

## 7. Security Design Summary

- Environment-driven configuration via `.env` (with `.env.example` committed); **fail fast at startup** if `JWT_SECRET_KEY`, `DATABASE_URL`, or migration secrets are missing or weak.
- Short-lived JWTs (e.g., 30 minutes) with a fixed algorithm (`HS256` hardcoded/pinned in verification, never accepting `none` or header-chosen alg).
- Argon2id password hashing via `argon2-cffi`.
- Public registration always creates `USER`; `ADMIN` created only via `backend/scripts/create_admin.py`.
- `is_active` checked from the database on every authenticated request.
- CORS restricted strictly to the configured frontend origin.
- Login endpoint rate-limited (no secrets/passwords/tokens ever logged).
- Frontend stores JWT in `sessionStorage`. **Trade-off documented honestly:** `sessionStorage` limits persistence to the browser tab and reduces CSRF exposure compared to cookies, but remains readable by JavaScript if an XSS vulnerability occurs (mitigated by strict React escaping, no `dangerouslySetInnerHTML`, and CSP guidance; production hardening could move to `HttpOnly; Secure; SameSite=Strict` cookies).

---

## 8. Planned Dependency List (Pinned Upon Installation)

### Backend (all implied by specification)
- `fastapi`
- `uvicorn[standard]`
- `pydantic` (v2)
- `pydantic-settings` (standard companion for Pydantic v2 env config)
- `sqlalchemy` (2.x, sync)
- `psycopg[binary]` (v3)
- `alembic`
- `pyjwt`
- `argon2-cffi`
- Testing/dev: `pytest`, `httpx` (required for FastAPI `TestClient` and multi-worker HTTP tests)

### Frontend (all implied by specification)
- `react`, `react-dom`
- `vite`, `@vitejs/plugin-react`
- `tailwindcss` (with its current official Vite plugin)
- `axios`
- `recharts`
- `react-router-dom`

*(No extra dependencies such as icon packs, state libraries, or rate-limit packages will be added without asking first.)*

---

## 9. Key Risks & Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| No PostgreSQL/Docker installed locally yet | Blocks Phase 1 DB work and all tests | Install native PostgreSQL on Windows (or Docker Desktop) before Phase 1. |
| Python `3.14.8` wheel availability | `psycopg[binary]`, `pydantic-core`, or `argon2-cffi` may lack wheels for 3.14 | Verify installation in Phase 1; if wheels are unavailable, ask before recommending Python 3.12/3.13 venv. |
| Connection pool exhaustion under 50 parallel requests | Timeouts / deadlocks during concurrency tests | Set SQLAlchemy pool size (e.g., `pool_size=20, max_overflow=35, pool_timeout=30`) carefully **per worker** AND check PostgreSQL `max_connections` (e.g. default 100 vs 4 workers!). Use 1 session per request, release DB connection before post-commit anomaly task or size pool safely so 4 workers don't exceed `max_connections` (see Open Question #8). |
| ORM collapsing multiple state changes into 1 `UPDATE` | Breaks state-transition trigger or skips ledger events | Call `session.flush()` after every single state transition + event insert. |
| Race between `HOLD` release and duplicate submission | Double finalization of held transaction | `SELECT ... FOR UPDATE` in DB Txn 2; terminal check immediately after lock acquisition. |
| Floating-point leakage in JSON or Python | Violates Invariant 7 | Reject JSON numeric types for `amount` (require string), parse with `Decimal`, validate `NUMERIC(20,6)` bounds, never use `float`. |
| Tamper-evident vs tamper-proof misunderstanding | Overclaiming security | Clearly document owner-role rewrite capability in README, architecture doc, and UI tooltip. |

---

## 10. Open Questions & Proposed Fixes (Please Confirm Before Phase 1)

1. **`anomaly_alerts` uniqueness for `LARGE_AMOUNT` (and `DUPLICATE_BURST`)**:
   - The spec says both `Unique (rule_code, user_id, window_start)` AND "For `LARGE_AMOUNT`, use the transaction as part of the uniqueness rule so each large transaction is flagged once."
   - **Proposed fix:** Two partial unique indexes: `(rule_code, user_id, window_start) WHERE rule_code <> 'LARGE_AMOUNT'` and `(rule_code, transaction_id) WHERE rule_code = 'LARGE_AMOUNT'`. For `DUPLICATE_BURST`, should we also add a nullable `idempotency_key` column so two separate bursty keys in the same 5-minute window each raise an alert, or keep one alert per user per 5-minute window?
2. **`HOLD` transaction state & replay before/after release**:
   - **Proposed fix:** Leave `HOLD` transactions in `RECEIVED` (before business validation) and do not persist `response_status`/`response_body` on `idempotency_keys` until released. Before release, retries record `REPLAY` and return HTTP `202` with `Idempotent-Replayed: true`. When admin calls `POST /admin/transactions/{id}/process`, validation + processing run and store the final `201` or `422` response; subsequent retries return that stored final response. Also confirm whether an invalid payload with `simulation_mode=HOLD` should wait until release to be rejected (`422`), or be validated immediately before holding.
3. **Amount normalization vs `ERR_008` (>2 decimal places)**:
   - Spec says normalize equivalent amounts (`10`, `10.0`, `10.00`) without rounding. However, `"10.000"` (3 decimal places → business error `ERR_008`) mathematically normalizes to `"10"`, matching `"10.00"` (valid → `COMMITTED`).
   - **Proposed fix:** Strip trailing zeros beyond decimal point only for numerically valid scale (`<= 2` decimals), OR strictly normalize all valid `NUMERIC(20,6)` strings as the spec describes (meaning `"10.000"` and `"10.00"` would hash identically and the second would replay `ERR_008`). Which do you prefer?
4. **JSON `amount` field type**:
   - Spec says money is a string in JSON. Should sending a JSON number like `"amount": 100` (unquoted) be rejected strictly as `ERR_002` (400)?
   - **Proposed fix:** Yes — reject non-string `amount` values with `ERR_002` to prevent JSON parser float precision loss before Pydantic sees it.
5. **Default currency limits & anomaly thresholds**:
   - Proposed defaults in `.env.example`: `INR: 100000.00`, `USD: 10000.00`, `EUR: 10000.00`, `GBP: 10000.00`. Confirm if you want different values.
6. **`PATCH /users/me` and `PATCH /admin/users/{id}` fields**:
   - The `users` table has no `name` column (`email`, `password_hash`, `role`, `is_active`, `created_at`).
   - **Proposed fix:** `PATCH /users/me` allows password change (`current_password` + `new_password`) only. `PATCH /admin/users/{id}` allows toggling `is_active` (preventing an admin from deactivating themselves) and optionally changing `role`. Confirm.
7. **Admin submitting transactions on behalf of another user**:
   - **Proposed fix:** Reject with `ERR_004` (403) even for `ADMIN` — `user_id` in `POST /transactions` must always match the JWT `sub`.
8. **PostgreSQL `max_connections` across 4 Uvicorn workers**:
   - Default PostgreSQL `max_connections` is `100` (with ~3 reserved for superuser). With 4 Uvicorn workers, a naive `pool_size=50` per worker would exceed `max_connections` (200 > 100)!
   - **Proposed fix:** Size each worker's pool conservatively (e.g., `pool_size=15, max_overflow=5` = max 80 across 4 workers, comfortably supporting 50 concurrent HTTP requests without deadlock while staying under default PostgreSQL `max_connections=100`), and document tuning `max_connections` in README.
9. **Environment setup**:
   - Should we plan for a native Windows PostgreSQL install (and which version, e.g. PostgreSQL 16/17), and should I initialize the Git repository (`git init`) when you approve Phase 0?
10. **Login rate limiting**:
    - Should we implement login rate limiting with a lightweight PostgreSQL table (multi-worker accurate, zero extra dependencies) or keep it simple in config? I recommend a small `login_attempts` (or auth rate-limit) check in PostgreSQL so it holds across all 4 Uvicorn workers without adding any new dependency.
11. **`ledger_events.event_id` type**:
    - Spec says "Use UUID primary keys (identity integers are fine for append-only logs)". Using UUID generated in Python allows computing `event_hash` over **every** event field (including `event_id` and `created_at`) before `INSERT`, so `ledger_events` never needs an `UPDATE`. Confirm UUID is acceptable for `event_id`.
12. **`description` empty string vs null**:
    - Spec says treat missing description as `null`. Proposed: keep `""` distinct from `null` (do not silently convert `""` to `null`) unless you want blank/whitespace descriptions normalized to `null`.
13. **`Idempotency-Key` character set**:
    - Proposed regex: `^[A-Za-z0-9._:-]{8,128}$`. Confirm.
