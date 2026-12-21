# AGENTS.md — Idempotent Digital Transaction Validation & State-Integrity Ledger

> **Simulation only**: This is an educational transaction simulator, not a bank or payment gateway. Never handle, store, or simulate real money, card numbers, PANs, CVVs, or bank account details.

## Working Rules

1. **One phase at a time.** Stop at the end of each phase and wait for explicit user approval before starting the next.
2. **Inspect before changing.** Read existing files before editing them. Never overwrite blindly.
3. **Keep the app runnable** after every phase (starting from Phase 1).
4. **Verify honestly.** After each phase, run the app and the full test suite, fix failures, and report:
   - exact commands run,
   - real command output,
   - each acceptance criterion marked **PASS** or **FAIL**,
   - known limitations.
5. **Never fake verification.** Never claim something works unless you ran it. Never weaken, skip, or delete a test to make it pass.
6. **No mock data** in place of real backend functionality.
7. **Ask first** before adding any dependency not implied by the specification or before running any destructive command.
8. **Git discipline.** Commit to Git after each approved phase. Never commit secrets (`.env`, private keys, tokens, real credentials).
9. **Surface ambiguity.** If a requirement is ambiguous or contradictory, state the issue and propose a fix before coding.
10. **Mentoring tone.** Correctness comes before features and appearance. Explain important architectural and concurrency decisions briefly in plain language.

## Non-Negotiable Invariants

1. **Unique idempotency mapping:** One `(user_id, idempotency_key)` creates at most one transaction.
2. **Payload conflict isolation:** The same `(user_id, idempotency_key)` with a different payload is rejected (`ERR_005`, HTTP 409) and changes nothing about the original transaction or idempotency record.
3. **Database-guaranteed concurrency:** Correctness comes strictly from PostgreSQL constraints, row locks (`SELECT ... FOR UPDATE`), and atomic transactions. Never rely on check-then-insert, in-process locks, or in-memory caches for correctness. Guarantees must hold across multiple Uvicorn workers.
4. **Atomic state + ledger commits:** A transaction state change and its corresponding `ledger_events` row commit together or roll back together.
5. **Terminal immutability:** `COMMITTED` and `REJECTED` are terminal states. Those transaction rows cannot be updated or deleted.
6. **Append-only ledger:** `ledger_events` rows cannot be updated, deleted, or truncated by the application (enforced by both PostgreSQL triggers and least-privilege DB role grants).
7. **Exact money representation:** Money is `Decimal` in Python, `NUMERIC(20,6)` in PostgreSQL, and a string in JSON. Never use `float`.

## Architecture Boundaries

- **Routers (`backend/app/api/`)**: HTTP parsing, status codes, dependency wiring, response envelopes only. No business logic or direct DB transaction commits.
- **Services (`backend/app/services/`)**: Business logic and explicit transaction boundaries (`commit()` / `rollback()`).
- **Models (`backend/app/models/`)**: SQLAlchemy 2.x synchronous ORM models matching Alembic migrations.
- **Adapters (`backend/app/adapters/`)**: `TransactionDispatcher` (inline local implementation) and `Notifier` (local logging implementation).
- **Database**: PostgreSQL only, including in tests. Never substitute SQLite.
