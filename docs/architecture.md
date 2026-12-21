# System Architecture & Diagrams

> **Simulation only** — Educational transaction simulator. No real money, card data, or bank details.

---

## 1. High-Level Architecture

```mermaid
flowchart TB
    User["Browser / API Client (React + Vite SPA)"]
    subgraph API["FastAPI Backend (4 Uvicorn Workers)"]
        Routers["API Routers (/api/v1) - HTTP only"]
        Auth["Auth & Role Dependencies (JWT + Argon2id)"]
        TxSvc["Transaction / Idempotency / Validation Services"]
        LedgerSvc["Ledger & Hash-Chain Service"]
        AnomSvc["Anomaly Detection Service (post-commit)"]
        Dispatcher["TransactionDispatcher Interface (Inline)"]
        Notifier["Notifier Interface (Local Logger)"]
    end
    subgraph PG["PostgreSQL (Single Source of Truth)"]
        AppRole["Restricted App Role (ledger_app)"]
        OwnerRole["Owner / Migration Role (ledger_owner)"]
        Tables["users, login_attempts, transactions, idempotency_keys, ledger_events, duplicate_attempts, anomaly_alerts"]
        Guards["Constraints, Unique Indexes, Row Locks & Triggers"]
    end

    User -->|"HTTPS/HTTP JSON + Idempotency-Key"| Routers
    Routers --> Auth
    Routers --> TxSvc
    TxSvc --> LedgerSvc
    TxSvc --> Dispatcher
    Dispatcher --> TxSvc
    TxSvc -.->|"after commit, separate txn"| AnomSvc
    AnomSvc --> Notifier
    TxSvc --> AppRole
    LedgerSvc --> AppRole
    AnomSvc --> AppRole
    AppRole --> Tables
    Tables --- Guards
    OwnerRole -.->|"Alembic migrations only"| Tables
```

**Why this stays simple and correct:**
- Routers never contain business logic or call `commit()`.
- Correctness never depends on worker memory; all 4 Uvicorn workers coordinate exclusively through PostgreSQL constraints, `ON CONFLICT DO NOTHING`, and `SELECT ... FOR UPDATE`.
- `TransactionDispatcher` and `Notifier` decouple inline execution and logging so future SQS/SNS adapters (documented in Phase 9's `docs/aws.md`) can slot in without rewriting core services.

---

## 2. Two-Transaction Submission Flow

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant R as API Router
    participant S as Transaction Service
    participant DB as PostgreSQL (READ COMMITTED)
    participant A as Anomaly Service (New Txn)

    C->>R: POST /api/v1/transactions + Idempotency-Key
    R->>S: authenticate + validate structure + compute request_hash
    alt Structural error (ERR_001..ERR_004)
        S-->>C: 400/403 error envelope (key NOT consumed, no row written)
    end

    rect rgb(235, 245, 255)
        Note over S,DB: Database Transaction 1 — Accept
        S->>DB: INSERT idempotency_keys ON CONFLICT (user_id, key) DO NOTHING RETURNING
        alt Row returned (new key)
            S->>DB: INSERT transactions (status=RECEIVED, event_count=1, last_event_hash=h1)
            S->>DB: INSERT ledger_events (seq=1, null -> RECEIVED, hash=h1)
            S->>DB: UPDATE idempotency_keys SET transaction_id = tx.id
            S->>DB: COMMIT
            Note right of DB: client_txn_id conflict (ERR_006) rolls back EVERYTHING and returns 409
        else No row returned (existing key)
            S->>DB: SELECT idempotency_keys WHERE (user_id, key) [fresh statement]
            alt request_hash differs
                S->>DB: INSERT duplicate_attempts (PAYLOAD_CONFLICT)
                S->>DB: COMMIT
                S-->>C: 409 ERR_005 (original untouched)
            else request_hash matches
                S->>DB: INSERT duplicate_attempts (REPLAY)
                S->>DB: COMMIT
                alt response_status already stored
                    S-->>C: stored status & body + Idempotent-Replayed: true
                end
            end
        end
    end

    rect rgb(240, 253, 244)
        Note over S,DB: Database Transaction 2 — Process (via TransactionDispatcher)
        S->>DB: SELECT transactions WHERE id = tx.id FOR UPDATE
        alt Already terminal (COMMITTED / REJECTED)
            S->>DB: READ stored response on idempotency_keys
            S-->>C: stored status & body (+ Idempotent-Replayed: true if replay)
        else simulation_mode = HOLD and not admin release
            S->>DB: ROLLBACK/END (leave RECEIVED)
            S-->>C: 202 Pending
        else Run validation & processing
            S->>DB: Flush each legal transition + ledger_event (with hash chaining)
            S->>DB: UPDATE idempotency_keys SET response_status, response_body, completed_at
            S->>DB: COMMIT
        end
    end

    S-)A: Run anomaly rules in separate DB session (errors logged only)
    A->>DB: INSERT anomaly_alerts ON CONFLICT DO NOTHING
    S-->>C: 201 (COMMITTED) or 422 (REJECTED)
```

---

## 3. Transaction State Machine

```mermaid
stateDiagram-v2
    [*] --> RECEIVED: INSERT tx + Event 1 (null -> RECEIVED)
    RECEIVED --> VALIDATED: Business validation passed
    RECEIVED --> REJECTED: ERR_007 / ERR_008 / ERR_009 / ERR_010
    VALIDATED --> PROCESSING: Enter processing step
    VALIDATED --> REJECTED: Rejection before processing
    PROCESSING --> COMMITTED: simulation_mode = SUCCESS (or released HOLD)
    PROCESSING --> REJECTED: ERR_011 (PROCESSING_FAILURE)
    COMMITTED --> [*]
    REJECTED --> [*]
```

- Every arrow writes exactly **one** `ledger_events` row and updates `transactions` in the same DB transaction (`flush()` after every transition so the trigger sees each step individually).
- `COMMITTED` and `REJECTED` are **terminal** — triggers reject any subsequent `UPDATE` or `DELETE`.

---

## 4. Per-Transaction Tamper-Evident Hash Chain

```mermaid
flowchart LR
    E1["Event 1: null -> RECEIVED\nprev_hash: null\nhash: H1 = SHA256(fields_1)"]
    E2["Event 2: RECEIVED -> VALIDATED\nprev_hash: H1\nhash: H2 = SHA256(fields_2, H1)"]
    E3["Event 3: VALIDATED -> PROCESSING\nprev_hash: H2\nhash: H3 = SHA256(fields_3, H2)"]
    E4["Event 4: PROCESSING -> COMMITTED\nprev_hash: H3\nhash: H4 = SHA256(fields_4, H3)"]
    TX["transactions row\nevent_count = 4\nlast_event_hash = H4"]

    E1 --> E2 --> E3 --> E4
    E4 -.->|"checked by verify_ledger"| TX
```

- Per-transaction chains mean concurrent transactions never contend on a global ledger lock.
- Storing `event_count` and `last_event_hash` on `transactions` catches deletion of the **tail** event(s) (which hash-chaining alone wouldn't notice without an anchor).
- Documented honestly as **tamper-evident**, not tamper-proof (a DB owner can rewrite the entire chain).

---

## 5. Planned Repository Folder Structure

```text
idempotent/
├── AGENTS.md
├── .env.example
├── .gitignore
├── README.md
├── backend/
│   ├── requirements.txt
│   ├── alembic.ini
│   ├── alembic/
│   │   ├── env.py
│   │   └── versions/
│   ├── app/
│   │   ├── main.py
│   │   ├── core/          # config.py, database.py, security.py
│   │   ├── api/           # dependencies.py, routers/ (health, auth, users, transactions, queries, admin_*)
│   │   ├── models/        # SQLAlchemy 2.x models (+ login_attempt.py)
│   │   ├── schemas/       # Pydantic v2 envelopes & auth/query schemas
│   │   ├── services/      # auth, ledger, validation, idempotency, transaction, anomaly, query
│   │   ├── adapters/      # dispatcher.py (Inline), notifier.py (Logging)
│   │   └── exceptions/    # codes.py, handlers.py
│   ├── scripts/
│   │   ├── init_db_roles.sql
│   │   ├── create_admin.py
│   │   └── verify_ledger.py
│   └── tests/
│       ├── unit/
│       ├── integration/
│       └── concurrency/
├── frontend/
│   ├── package.json
│   └── src/
│       ├── api/
│       ├── auth/
│       ├── components/
│       ├── pages/
│       └── utils/
├── docs/
│   ├── SPEC.md
│   ├── architecture.md
│   ├── aws.md
│   └── concurrency-report.md
└── postman/
    └── idempotent_ledger.postman_collection.json
```
