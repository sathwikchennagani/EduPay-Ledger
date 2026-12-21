# EduPay Ledger — Idempotent College Fee Payment Portal

> **Simulation only, no real money** — This project is an **educational college fee payment simulator**, not a bank, college portal, or payment gateway. Never enter, store, or transmit real money, card numbers, PANs, CVVs, UPI IDs, or bank account details.

EduPay Ledger upgrades the Idempotent Digital Transaction Validation & State-Integrity Ledger into a dual-role college fee payment portal (previous baseline tagged **`working-v1`**; portal upgrade on branch **`feat/edupay-ledger`**). It demonstrates **database-guaranteed idempotency**, strict state-machine enforcement, **append-only SHA-256 tamper-evident ledger chains**, post-commit anomaly detection, and strict Student vs Admin access control using **PostgreSQL 16**, **FastAPI**, **SQLAlchemy 2.x**, and **React + Vite + Tailwind CSS**.

## Student & Admin Experiences

- **Public Landing Page (`/`)**: Original SVG logo, hero, features, how it works, login/register CTAs, and prominent *"Simulation only, no real money"* notices.
- **Student Portal** (display name for existing backend role `USER`):
  - **Dashboard (`/student`)**: Total paid (INR default, other currencies kept separate), successful, rejected, and pending counts, plus recent activity.
  - **Pay Fee (`/pay`)**: Choose Fee Type (`Tuition`, `Exam`, `Hostel`, `Library`, `Transport`) and Semester (`Semester 1`–`8`), stored in the existing `description` field (e.g., `Tuition fee - Semester 3`). Clear **Form → Review → Result** flow, exact outcome messages shown as both sliding toasts and result panel, and a collapsed **Demo tools** panel for retry/conflict/parallel tests.
  - **My Payments (`/payments`, `/payments/:id`)**: Own history, search, filters, and step-by-step status timeline.
  - **Notifications (`/notifications`)**: Persistent activity messages derived from the Student's own `transactions` and `duplicate_attempts` via additive **`GET /api/v1/notifications`** (no DB migration).
  - **Profile (`/profile`)**: Account details and password change.
- **Admin Portal** (backend role `ADMIN`):
  - **Overview (`/admin`)**: Count-up KPIs for all payments, successful, rejected, pending, duplicate attempts, and open alerts, with exact SQL-matched Recharts charts.
  - **All Payments (`/admin/payments`, `/admin/payments/:id`)**: Every student's payments with search, filters, and details.
  - **Ledger (`/admin/ledger`)**: Global append-only ledger with inline **Check Ledger Integrity** button (`GET /api/v1/admin/ledger/verify`).
  - **Duplicate Detection (`/admin/duplicates`)**, **Anomaly Alerts (`/admin/anomalies`)**, **Users & Pending Reviews (`/admin/users`)**, and **Profile (`/admin/profile`)**.
- **Backend RBAC tightening**: `GET /api/v1/ledger`, `GET /api/v1/duplicates`, and `GET /api/v1/anomalies` are strictly **Admin-only** (`403 PERM_001` for Students). Students still access their own `GET /api/v1/transactions/{id}/ledger` (`404 RES_001` for others) for their status timeline. All existing table, column, route, and role names are unchanged.

---

## Features & Non-Negotiable Invariants

1. One `(user_id, idempotency_key)` creates **at most one** transaction (`UNIQUE` + `INSERT ... ON CONFLICT DO NOTHING RETURNING`).
2. Reusing a key with a different payload returns **`409 ERR_005`**, logs `PAYLOAD_CONFLICT`, and leaves the original record untouched.
3. Correctness comes strictly from PostgreSQL constraints, row locks (`SELECT ... FOR UPDATE`), and atomic transactions — never in-process locks or caches. Verified across **4 independent Uvicorn workers × 20 consecutive runs (0 failures)** — see [docs/concurrency-report.md](docs/concurrency-report.md).
4. State changes and their `ledger_events` rows commit atomically (with `flush()` after every transition).
5. `COMMITTED` and `REJECTED` are terminal states protected by PostgreSQL triggers.
6. `ledger_events` is append-only (enforced by **both** `UPDATE`/`DELETE`/`TRUNCATE` triggers and least-privilege `ledger_app` grants).
7. Money is `Decimal` in Python, `NUMERIC(20,6)` in PostgreSQL, and a **string** in JSON (never `float`).

---

## Project Layout

- `backend/` — FastAPI app, SQLAlchemy 2.x models, Alembic migrations, CLI scripts (`create_admin.py`, `verify_ledger.py`), and Pytest suite (`unit/`, `integration/`, `concurrency/`).
- `frontend/` — React 19, Vite 6, Tailwind CSS 4, Axios, Recharts, React Router 7 (10+ pages including Simulation Panel).
- `docs/` — [SPEC.md](docs/SPEC.md), [architecture.md](docs/architecture.md), [concurrency-report.md](docs/concurrency-report.md), [aws.md](docs/aws.md).
- `postman/` — [idempotent_ledger.postman_collection.json](postman/idempotent_ledger.postman_collection.json).
- `AGENTS.md` — Working rules and non-negotiable invariants.

---

## Quick Start (Fresh Clone)

### Prerequisites
- **Python 3.11+** (verified on Python 3.14.8)
- **Node.js 18+** & npm (verified on Node 24.14.0)
- **PostgreSQL 16** (either via Docker Compose or native install — **no SQLite**)

### 1. Start PostgreSQL & Provision Roles/Databases

**Option A — Docker Compose (optional):**
```bash
docker compose up -d postgres
```
This automatically runs `backend/scripts/init_db_roles.sql` on first boot to create:
- `ledger_owner` (owner/migration role)
- `ledger_app` (restricted runtime role)
- `ledger_db` and `ledger_test_db`

**Option B — Native PostgreSQL install (Windows / Linux / macOS):**
Install PostgreSQL 16, start the server on `127.0.0.1:5432`, then run once as the `postgres` superuser:
```bash
psql -h 127.0.0.1 -p 5432 -U postgres -d postgres -v ON_ERROR_STOP=1 -f backend/scripts/init_db_roles.sql
```
*(Replace the placeholder local dev passwords in `init_db_roles.sql` if using outside local development.)*

### 2. Backend Setup & Environment

No external API keys are needed. Copy `.env.example` to `.env` and generate a local `JWT_SECRET_KEY` (>= 32 chars):

```powershell
# PowerShell (Windows)
Copy-Item .env.example .env
python -c "import secrets; print(secrets.token_urlsafe(48))"
```
Paste the generated value into `JWT_SECRET_KEY=` inside `.env`, and verify `DATABASE_URL`, `MIGRATION_DATABASE_URL`, `TEST_DATABASE_URL`, and `TEST_MIGRATION_DATABASE_URL` match your PostgreSQL passwords.

Create the virtual environment and install pinned dependencies:
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```
*(On macOS/Linux use `source .venv/bin/activate` and `pip install -r requirements.txt`.)*

### 3. Run Database Migrations (as `ledger_owner`)

```powershell
# From backend/
$env:MIGRATION_DATABASE_URL="postgresql+psycopg://ledger_owner:change_me_owner_password@127.0.0.1:5432/ledger_db"
.\.venv\Scripts\python.exe -m alembic upgrade head
```

### 4. Create an Admin Account (Optional, Required for `/admin`)

Public registration always creates `USER`. Create an `ADMIN` via CLI (password read from `ADMIN_PASSWORD` or hidden prompt):
```powershell
# From backend/
$env:DATABASE_URL="postgresql+psycopg://ledger_app:change_me_app_password@127.0.0.1:5432/ledger_db"
$env:JWT_SECRET_KEY="<same-secret-from-.env>"
.\.venv\Scripts\python.exe -m scripts.create_admin --email admin@example.com
```

### 5. Run the Application

**Terminal 1 — Backend (`http://127.0.0.1:8000`):**
```powershell
cd backend
# Loads .env automatically if present (or pass env vars explicitly)
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```
*(On Linux/macOS, multi-worker serving works directly with `--workers 4`. See Troubleshooting for Windows notes.)*

**Terminal 2 — Frontend (`http://localhost:5173`):**
```powershell
cd frontend
npm install
npm run dev
```
Open **http://localhost:5173** (the Vite dev server proxies `/api` to `http://127.0.0.1:8000`).

To create a production build:
```bash
cd frontend
npm run build
```

---

## Testing & Verification

Ensure PostgreSQL is running and both `TEST_DATABASE_URL` (`ledger_app`) and `TEST_MIGRATION_DATABASE_URL` (`ledger_owner`) point to `ledger_test_db`:

```powershell
cd backend
$env:TEST_DATABASE_URL="postgresql+psycopg://ledger_app:change_me_app_password@127.0.0.1:5432/ledger_test_db"
$env:TEST_MIGRATION_DATABASE_URL="postgresql+psycopg://ledger_owner:change_me_owner_password@127.0.0.1:5432/ledger_test_db"

# Unit + PostgreSQL integration tests
.\.venv\Scripts\python.exe -m pytest -m "not concurrency"

# Multi-worker HTTP concurrency suite (4 independent Uvicorn workers)
.\.venv\Scripts\python.exe -m pytest tests/concurrency

# Standalone ledger integrity verifier (exit 0 = valid, 1 = tampered)
$env:DATABASE_URL="postgresql+psycopg://ledger_app:change_me_app_password@127.0.0.1:5432/ledger_db"
$env:JWT_SECRET_KEY="<your-secret>"
.\.venv\Scripts\python.exe -m scripts.verify_ledger
```

---

## Troubleshooting

- **Startup fails with `ValidationError` on `database_url` or `jwt_secret_key`:** Expected fail-fast behavior. Ensure `.env` exists at repo root (or export the variables in your shell) and `JWT_SECRET_KEY` is at least 32 characters.
- **`connection refused` on port `5432`:** Start PostgreSQL (via Docker `docker compose up -d postgres` or `pg_ctl start` / Windows Services) and confirm `DATABASE_URL` uses `127.0.0.1:5432`.
- **`remaining connection slots are reserved for roles with the SUPERUSER attribute`:** Default PostgreSQL `max_connections` is `100`. Our default pool is `DB_POOL_SIZE=15, DB_MAX_OVERFLOW=5` (max 80 across 4 workers). Stop stray test worker processes or increase `max_connections` in `postgresql.conf`.
- **Intermittent timeouts with `uvicorn --workers 4` on Windows:** On Windows, `uvicorn --workers > 1` shares a single non-`SO_REUSEPORT` IOCP listening socket across spawned `ProactorEventLoop` processes. Run a single worker during local Windows dev, run separate processes on separate ports for multi-worker tests (as `tests/concurrency/test_concurrency.py` does), and deploy `--workers 4` / Gunicorn on Linux.
- **Cannot run migrations as `ledger_app`:** Intentional. Always set `MIGRATION_DATABASE_URL` to `ledger_owner` when running Alembic.

---

## Known Limitations (Honest Assessment)

- **Tamper-evident, not tamper-proof:** Per-transaction SHA-256 hash chains and `transactions.last_event_hash` / `event_count` detect unauthorized edits or tail truncation, but a holder of the PostgreSQL owner/superuser role can disable triggers and rewrite an entire chain.
- **JWT in `sessionStorage`:** Clears on tab close and reduces CSRF exposure, but remains readable by JavaScript in the event of an XSS vulnerability. Production hardening would move tokens to `HttpOnly; Secure; SameSite=Strict` cookies.
- **`HOLD` + trailing zeros (`"10.000"`):** For non-HOLD submissions, `"10.000"` is immediately rejected as `ERR_008` using the raw JSON string. When a `HOLD` transaction is reloaded from PostgreSQL `NUMERIC(20,6)` during a later admin release, `"10.000"` cannot be distinguished from `"10.00"` (whereas `"10.123"` is still caught).
- **`DUPLICATE_BURST` window granularity:** Uses the DB unique index `(rule_code, user_id, window_start)`, consolidating bursts across multiple keys by the same user within the same 5-minute window into one alert.
- **`login_attempts` retention:** Rows are append-only by `ledger_app`; add a scheduled pruning job in production.
- **Single-node PostgreSQL:** All guarantees were verified against one PostgreSQL 16.16 instance.
- **Inline post-commit anomaly detection:** Runs synchronously after commit right now; move to SQS consumers (see [docs/aws.md](docs/aws.md)) at higher throughput.
- **Upstream notices:** `recharts@2.15.4` logs a deprecation notice recommending v3, and Rollup warns that the JS bundle exceeds 500 kB due to Recharts. Starlette 1.11.2 logs a test-only warning recommending `httpx2` in `TestClient`.
- **Interactive browser QA pending:** Chrome DevTools remote debugging was unavailable during testing (`DevToolsActivePort` missing), so while all routes compile cleanly and passed live API parity and double-click/retry checks, manual visual checks on desktop and mobile widths are recommended at `http://localhost:5173`.
- **Notifications are synthesized on read:** `GET /api/v1/notifications` derives messages from existing `transactions` and `duplicate_attempts` rows (no read/unread toggle table or database migration added).
