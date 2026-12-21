# Future AWS Readiness Guide

> **Not implemented locally.** No AWS SDK (`boto3`) is installed and no AWS calls are made by the application. This guide explains how the local interfaces map cleanly to AWS when scaling beyond a single machine.

---

## 1. EC2 — Hosting API & Workers

- Run the FastAPI backend on Linux EC2 instances (behind an Application Load Balancer terminating TLS).
- On Linux, `uvicorn` workers (or `gunicorn -k uvicorn.workers.UvicornWorker -w 4`) share the listening socket cleanly via `fork` / `SO_REUSEPORT` — avoiding the Windows `ProactorEventLoop` shared-socket stall documented in [concurrency-report.md](file:///c:/Users/SATHWIK%20CHENNAGANI/OneDrive/Desktop/idempotent/docs/concurrency-report.md).
- Point all instances at a managed PostgreSQL database (Amazon RDS for PostgreSQL) with **least-privilege** `ledger_app` credentials for the API and `ledger_owner` used strictly inside migration jobs.
- Place PgBouncer (or RDS Proxy) in front of PostgreSQL if total `instances × workers × (pool_size + max_overflow)` approaches `max_connections`.

---

## 2. SQS + Transactional Outbox — Replacing Inline Dispatch

Currently [dispatcher.py](file:///c:/Users/SATHWIK%20CHENNAGANI/OneDrive/Desktop/idempotent/backend/app/adapters/dispatcher.py) runs `InlineTransactionDispatcher` synchronously inside the HTTP request.

To decouple acceptance from processing using **Amazon SQS**:
1. **Keep `process_transaction` idempotent.** SQS standard queues provide *at-least-once* delivery (messages can repeat or arrive out of order). Our `SELECT ... FOR UPDATE` lock + terminal-state short-circuit ensures repeated deliveries produce zero duplicate state changes or events.
2. **Add a transactional outbox table** (`outbox_events`: `id`, `transaction_id`, `payload`, `published_at`, `created_at`) written **inside DB Transaction 1 (`accept_transaction`)** in the same PostgreSQL commit as `idempotency_keys`, `transactions (RECEIVED)`, and `ledger_events` row 1.
   - *Why?* If the API called `sqs.send_message()` directly after committing DB Txn 1 and crashed before the call succeeded, accepted work would sit stuck in `RECEIVED` until a client retried. With an outbox, a lightweight relay worker continuously publishes rows where `published_at IS NULL` and marks them published — guaranteeing no accepted transaction is ever silently lost.
3. **Return `202 Accepted` on initial async submit** (or keep a short poll/wait option), and let SQS consumer workers execute DB Txn 2 (`process_transaction`). Configure a **dead-letter queue (DLQ)** for poison messages.
4. **Anomaly detection** can also move off the HTTP response thread onto a separate SQS consumer triggered by post-commit outbox events.

---

## 3. SNS — Replacing Local Logging Notifier

Currently [notifier.py](file:///c:/Users/SATHWIK%20CHENNAGANI/OneDrive/Desktop/idempotent/backend/app/adapters/notifier.py) uses `LoggingNotifier`.

- Implement an `SnsNotifier(Notifier)` adapter calling `Publish` to an SNS topic with message attributes (`rule_code`, `severity`).
- Downstream subscribers (email, Slack bridge, SIEM, PagerDuty) consume alerts without changing a single line inside `anomaly_service.py`.
- Keep notification failures isolated from transaction commits (same rule as today).

---

## 4. IAM — Least Privilege & No Long-Lived Keys

- Attach **IAM Instance Profiles** (or ECS/EKS task roles) to EC2 instances instead of embedding `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` in `.env` or code.
- Scope IAM policies narrowly:
  - API role: `secretsmanager:GetSecretValue` (for `JWT_SECRET_KEY` and `ledger_app` DB password) only.
  - Outbox relay role: `sqs:SendMessage` on the exact transaction queue ARN.
  - Processing worker role: `sqs:ReceiveMessage`, `sqs:DeleteMessage`, `sqs:ChangeMessageVisibility` on the exact queue ARN, and `sns:Publish` on the exact alert topic ARN.
  - Migration runner role (separate CI/CD job): sole access to `ledger_owner` DB secret.

---

## 5. DynamoDB — Why It Is *Not* a Drop-In Swap

Switching from PostgreSQL to DynamoDB is a **full architectural redesign**, not a driver swap:

| Requirement / Invariant | PostgreSQL (Today) | DynamoDB Equivalent & Trade-offs |
|---|---|---|
| Unique `(user_id, idempotency_key)` + unique `(user_id, client_txn_id)` | Two `UNIQUE` constraints in one table/txn | Requires **separate lock/guard items** (e.g., `PK=USER#<uid>#KEY#<key>`, `PK=USER#<uid>#TXN#<client_txn_id>`) written inside `TransactWriteItems` with `ConditionExpression: attribute_not_exists(PK)`. |
| Atomic state + ledger event + key link | Single SQL `COMMIT` | `TransactWriteItems` (hard limit of **100 items / 4 MB** per transaction). Condition checks must verify expected `status` and `event_count` for optimistic locking. |
| Triggers enforcing legal transitions & terminal immutability | PL/pgSQL triggers inside DB engine | **No triggers exist.** Guards must be modeled as `ConditionExpression`s on every write path — much harder to prove globally against a stray script. |
| Append-only `ledger_events` | Triggers + `REVOKE UPDATE, DELETE, TRUNCATE` | Use an IAM policy **explicitly denying** `dynamodb:UpdateItem` and `dynamodb:DeleteItem` on the ledger table, plus `attribute_not_exists(SK)` on every `PutItem` (`PK=TXN#<id>`, `SK=SEQ#<zero_padded_seq>`). |
| Tamper evidence | Per-transaction hash chain + `last_event_hash` | Still possible (update `last_event_hash` conditionally in the same `TransactWriteItems`), optionally anchor daily digests to **S3 Object Lock (WORM)**. |
| Filtering, search, amount ranges, pagination, anomaly windows | Arbitrary SQL indexes, `ILIKE`, `GROUP BY`, `SUM(NUMERIC)` | **Major loss of flexibility.** Must pre-design GSIs per access pattern, maintain materialized counters/aggregates via DynamoDB Streams, and avoid floating-point types by storing exact decimal strings / integer minor units. |
| Exact money (`NUMERIC(20,6)`) | Native `NUMERIC(20,6)` | DynamoDB `Number` supports 38 digits of precision (still safer to store canonical decimal strings to eliminate SDK float parsing bugs). |

**Bottom line:** For an audit-heavy, relational, filterable ledger with strict DB-enforced state machines, **PostgreSQL (Amazon RDS)** is a dramatically better fit than DynamoDB unless extreme multi-region write scale justifies sacrificing SQL guarantees and ad-hoc query flexibility.
