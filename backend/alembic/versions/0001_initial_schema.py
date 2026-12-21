"""Initial schema, state-machine triggers, append-only ledger guards, and least-privilege grants.

Revision ID: 0001_initial_schema
Revises:
Create Date: 2026-12-21
"""

import os
import re
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0001_initial_schema"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_SAFE_ROLE_RE = re.compile(r"^[a-zA-Z_][a-zA-Z0-9_]*$")


def _get_app_role() -> str:
    role = os.environ.get("APP_DB_ROLE", "ledger_app").strip()
    if not _SAFE_ROLE_RE.match(role):
        raise ValueError(f"Unsafe APP_DB_ROLE identifier: {role!r}")
    return role


def upgrade() -> None:
    # ------------------------------------------------------------------
    # 1. Core tables with named PK, FK, UNIQUE, and CHECK constraints
    # ------------------------------------------------------------------
    op.create_table(
        "users",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("email", sa.String(length=255), nullable=False),
        sa.Column("password_hash", sa.Text(), nullable=False),
        sa.Column("role", sa.String(length=16), server_default=sa.text("'USER'"), nullable=False),
        sa.Column("is_active", sa.Boolean(), server_default=sa.text("true"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("email = lower(email)", name=op.f("ck_users_email_lowercase")),
        sa.CheckConstraint("role IN ('ADMIN', 'USER')", name=op.f("ck_users_role_valid")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_users")),
        sa.UniqueConstraint("email", name="uq_users_email"),
    )

    op.create_table(
        "transactions",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("client_txn_id", sa.String(length=21), nullable=False),
        sa.Column("amount", sa.Numeric(precision=20, scale=6), nullable=False),
        sa.Column("currency", sa.String(length=3), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("simulation_mode", sa.String(length=32), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("rejection_code", sa.String(length=16), nullable=True),
        sa.Column("rejection_reason", sa.Text(), nullable=True),
        sa.Column("last_event_hash", sa.CHAR(length=64), nullable=False),
        sa.Column("event_count", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint(
            "simulation_mode IN ('SUCCESS', 'PROCESSING_FAILURE', 'HOLD')",
            name=op.f("ck_transactions_simulation_mode_valid"),
        ),
        sa.CheckConstraint(
            "status IN ('RECEIVED', 'VALIDATED', 'PROCESSING', 'COMMITTED', 'REJECTED')",
            name=op.f("ck_transactions_status_valid"),
        ),
        sa.CheckConstraint(
            "(status <> 'REJECTED') OR (rejection_code IS NOT NULL AND rejection_reason IS NOT NULL)",
            name=op.f("ck_transactions_rejected_requires_reason"),
        ),
        sa.CheckConstraint(
            "(status = 'REJECTED') OR (rejection_code IS NULL AND rejection_reason IS NULL)",
            name=op.f("ck_transactions_non_rejected_no_reason"),
        ),
        sa.CheckConstraint(
            "(status <> 'COMMITTED') OR (amount > 0)",
            name=op.f("ck_transactions_committed_amount_positive"),
        ),
        sa.CheckConstraint("event_count >= 1", name=op.f("ck_transactions_event_count_positive")),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], name="fk_transactions_user_id_users"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_transactions")),
        sa.UniqueConstraint("user_id", "client_txn_id", name="uq_transactions_user_client_txn"),
    )
    op.create_index("ix_transactions_amount", "transactions", ["amount"], unique=False)
    op.create_index(
        "ix_transactions_currency_created_at",
        "transactions",
        ["currency", sa.text("created_at DESC")],
        unique=False,
    )
    op.create_index(
        "ix_transactions_status_created_at",
        "transactions",
        ["status", sa.text("created_at DESC")],
        unique=False,
    )
    op.create_index(
        "ix_transactions_user_created_at",
        "transactions",
        ["user_id", sa.text("created_at DESC")],
        unique=False,
    )
    op.create_index(
        "ix_transactions_user_status_created_at",
        "transactions",
        ["user_id", "status", sa.text("created_at DESC")],
        unique=False,
    )

    op.create_table(
        "idempotency_keys",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("idempotency_key", sa.String(length=128), nullable=False),
        sa.Column("request_hash", sa.CHAR(length=64), nullable=False),
        sa.Column("transaction_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("response_status", sa.Integer(), nullable=True),
        sa.Column("response_body", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(
            ["transaction_id"],
            ["transactions.id"],
            name="fk_idempotency_keys_transaction_id_transactions",
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], name="fk_idempotency_keys_user_id_users"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_idempotency_keys")),
        sa.UniqueConstraint("transaction_id", name="uq_idempotency_keys_transaction_id"),
        sa.UniqueConstraint("user_id", "idempotency_key", name="uq_idempotency_keys_user_key"),
    )

    op.create_table(
        "ledger_events",
        sa.Column("event_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("transaction_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("sequence_no", sa.Integer(), nullable=False),
        sa.Column("previous_state", sa.String(length=16), nullable=True),
        sa.Column("new_state", sa.String(length=16), nullable=False),
        sa.Column("reason_code", sa.String(length=32), nullable=True),
        sa.Column(
            "metadata",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'{}'::jsonb"),
            nullable=False,
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("previous_hash", sa.CHAR(length=64), nullable=True),
        sa.Column("event_hash", sa.CHAR(length=64), nullable=False),
        sa.CheckConstraint("sequence_no >= 1", name=op.f("ck_ledger_events_sequence_no_positive")),
        sa.CheckConstraint(
            "(sequence_no = 1 AND previous_state IS NULL) OR (sequence_no > 1 AND previous_state IS NOT NULL)",
            name=op.f("ck_ledger_events_previous_state_consistency"),
        ),
        sa.CheckConstraint(
            "(sequence_no = 1 AND previous_hash IS NULL) OR (sequence_no > 1 AND previous_hash IS NOT NULL)",
            name=op.f("ck_ledger_events_previous_hash_consistency"),
        ),
        sa.CheckConstraint(
            "new_state IN ('RECEIVED', 'VALIDATED', 'PROCESSING', 'COMMITTED', 'REJECTED')",
            name=op.f("ck_ledger_events_new_state_valid"),
        ),
        sa.CheckConstraint(
            "previous_state IS NULL OR previous_state IN ('RECEIVED', 'VALIDATED', 'PROCESSING', 'COMMITTED', 'REJECTED')",
            name=op.f("ck_ledger_events_previous_state_valid"),
        ),
        sa.ForeignKeyConstraint(
            ["transaction_id"],
            ["transactions.id"],
            name="fk_ledger_events_transaction_id_transactions",
        ),
        sa.PrimaryKeyConstraint("event_id", name=op.f("pk_ledger_events")),
        sa.UniqueConstraint("transaction_id", "sequence_no", name="uq_ledger_events_txn_seq"),
    )
    op.create_index(
        "ix_ledger_events_created_at",
        "ledger_events",
        [sa.text("created_at DESC")],
        unique=False,
    )

    op.create_table(
        "duplicate_attempts",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("idempotency_key", sa.String(length=128), nullable=False),
        sa.Column("transaction_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("attempt_type", sa.String(length=32), nullable=False),
        sa.Column("request_hash", sa.CHAR(length=64), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint(
            "attempt_type IN ('REPLAY', 'PAYLOAD_CONFLICT')",
            name=op.f("ck_duplicate_attempts_attempt_type_valid"),
        ),
        sa.ForeignKeyConstraint(
            ["transaction_id"],
            ["transactions.id"],
            name="fk_duplicate_attempts_transaction_id_transactions",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"], name="fk_duplicate_attempts_user_id_users"
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_duplicate_attempts")),
    )
    op.create_index(
        "ix_duplicate_attempts_user_created_at",
        "duplicate_attempts",
        ["user_id", sa.text("created_at DESC")],
        unique=False,
    )
    op.create_index(
        "ix_duplicate_attempts_user_key_created_at",
        "duplicate_attempts",
        ["user_id", "idempotency_key", sa.text("created_at DESC")],
        unique=False,
    )

    op.create_table(
        "anomaly_alerts",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("transaction_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("rule_code", sa.String(length=32), nullable=False),
        sa.Column("severity", sa.String(length=16), nullable=False),
        sa.Column("details", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("window_start", sa.DateTime(timezone=True), nullable=False),
        sa.Column("status", sa.String(length=16), server_default=sa.text("'OPEN'"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint(
            "rule_code IN ('DUPLICATE_BURST', 'EXCESSIVE_FAILURES', 'LARGE_AMOUNT', 'HIGH_FREQUENCY')",
            name=op.f("ck_anomaly_alerts_rule_code_valid"),
        ),
        sa.CheckConstraint(
            "severity IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')",
            name=op.f("ck_anomaly_alerts_severity_valid"),
        ),
        sa.CheckConstraint(
            "status IN ('OPEN', 'REVIEWED', 'DISMISSED')",
            name=op.f("ck_anomaly_alerts_status_valid"),
        ),
        sa.CheckConstraint(
            "(rule_code <> 'LARGE_AMOUNT') OR (transaction_id IS NOT NULL)",
            name=op.f("ck_anomaly_alerts_large_amount_requires_txn"),
        ),
        sa.ForeignKeyConstraint(
            ["transaction_id"],
            ["transactions.id"],
            name="fk_anomaly_alerts_transaction_id_transactions",
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], name="fk_anomaly_alerts_user_id_users"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_anomaly_alerts")),
    )
    op.create_index(
        "uq_anomaly_alerts_window",
        "anomaly_alerts",
        ["rule_code", "user_id", "window_start"],
        unique=True,
        postgresql_where=sa.text("rule_code <> 'LARGE_AMOUNT'"),
    )
    op.create_index(
        "uq_anomaly_alerts_large_amount",
        "anomaly_alerts",
        ["rule_code", "transaction_id"],
        unique=True,
        postgresql_where=sa.text("rule_code = 'LARGE_AMOUNT'"),
    )
    op.create_index(
        "ix_anomaly_alerts_status_created_at",
        "anomaly_alerts",
        ["status", sa.text("created_at DESC")],
        unique=False,
    )
    op.create_index(
        "ix_anomaly_alerts_user_created_at",
        "anomaly_alerts",
        ["user_id", sa.text("created_at DESC")],
        unique=False,
    )

    # ------------------------------------------------------------------
    # 2. PostgreSQL triggers enforcing invariants inside the database
    # ------------------------------------------------------------------
    op.execute(
        """
        CREATE OR REPLACE FUNCTION fn_transactions_insert_guard()
        RETURNS TRIGGER AS $$
        BEGIN
            IF NEW.status <> 'RECEIVED' THEN
                RAISE EXCEPTION 'Transactions must be inserted in RECEIVED state, got %', NEW.status
                    USING ERRCODE = 'check_violation';
            END IF;
            IF NEW.event_count <> 1 THEN
                RAISE EXCEPTION 'Initial transaction event_count must be 1, got %', NEW.event_count
                    USING ERRCODE = 'check_violation';
            END IF;
            IF NEW.rejection_code IS NOT NULL OR NEW.rejection_reason IS NOT NULL THEN
                RAISE EXCEPTION 'Initial RECEIVED transaction cannot have rejection details'
                    USING ERRCODE = 'check_violation';
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;

        CREATE TRIGGER trg_transactions_insert_guard
        BEFORE INSERT ON transactions
        FOR EACH ROW
        EXECUTE FUNCTION fn_transactions_insert_guard();
        """
    )

    op.execute(
        """
        CREATE OR REPLACE FUNCTION fn_transactions_update_guard()
        RETURNS TRIGGER AS $$
        BEGIN
            IF OLD.status IN ('COMMITTED', 'REJECTED') THEN
                RAISE EXCEPTION 'Terminal transaction (status=%) is immutable and cannot be updated', OLD.status
                    USING ERRCODE = 'restrict_violation';
            END IF;

            IF NEW.id IS DISTINCT FROM OLD.id
                OR NEW.user_id IS DISTINCT FROM OLD.user_id
                OR NEW.client_txn_id IS DISTINCT FROM OLD.client_txn_id
                OR NEW.amount IS DISTINCT FROM OLD.amount
                OR NEW.currency IS DISTINCT FROM OLD.currency
                OR NEW.description IS DISTINCT FROM OLD.description
                OR NEW.simulation_mode IS DISTINCT FROM OLD.simulation_mode
                OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
                RAISE EXCEPTION 'Immutable transaction columns cannot be modified'
                    USING ERRCODE = 'restrict_violation';
            END IF;

            IF NOT (
                (OLD.status = 'RECEIVED' AND NEW.status IN ('VALIDATED', 'REJECTED'))
                OR (OLD.status = 'VALIDATED' AND NEW.status IN ('PROCESSING', 'REJECTED'))
                OR (OLD.status = 'PROCESSING' AND NEW.status IN ('COMMITTED', 'REJECTED'))
            ) THEN
                RAISE EXCEPTION 'Illegal transaction state transition: % -> %', OLD.status, NEW.status
                    USING ERRCODE = 'check_violation';
            END IF;

            IF NEW.event_count <> OLD.event_count + 1 THEN
                RAISE EXCEPTION 'Transaction event_count must increment by 1 on state transition (old=%, new=%)',
                    OLD.event_count, NEW.event_count
                    USING ERRCODE = 'check_violation';
            END IF;

            IF NEW.last_event_hash IS NOT DISTINCT FROM OLD.last_event_hash THEN
                RAISE EXCEPTION 'Transaction last_event_hash must advance on state transition'
                    USING ERRCODE = 'check_violation';
            END IF;

            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;

        CREATE TRIGGER trg_transactions_update_guard
        BEFORE UPDATE ON transactions
        FOR EACH ROW
        EXECUTE FUNCTION fn_transactions_update_guard();
        """
    )

    op.execute(
        """
        CREATE OR REPLACE FUNCTION fn_transactions_delete_guard()
        RETURNS TRIGGER AS $$
        BEGIN
            IF OLD.status IN ('COMMITTED', 'REJECTED') THEN
                RAISE EXCEPTION 'Terminal transaction (status=%) is immutable and cannot be deleted', OLD.status
                    USING ERRCODE = 'restrict_violation';
            END IF;
            RETURN OLD;
        END;
        $$ LANGUAGE plpgsql;

        CREATE TRIGGER trg_transactions_delete_guard
        BEFORE DELETE ON transactions
        FOR EACH ROW
        EXECUTE FUNCTION fn_transactions_delete_guard();
        """
    )

    op.execute(
        """
        CREATE OR REPLACE FUNCTION fn_idempotency_keys_require_txn()
        RETURNS TRIGGER AS $$
        DECLARE
            v_txn_id UUID;
        BEGIN
            SELECT transaction_id INTO v_txn_id
            FROM idempotency_keys
            WHERE id = NEW.id;

            IF FOUND AND v_txn_id IS NULL THEN
                RAISE EXCEPTION 'idempotency_keys row % cannot commit without transaction_id', NEW.id
                    USING ERRCODE = 'not_null_violation';
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;

        CREATE CONSTRAINT TRIGGER trg_idempotency_keys_require_txn
        AFTER INSERT OR UPDATE ON idempotency_keys
        DEFERRABLE INITIALLY DEFERRED
        FOR EACH ROW
        EXECUTE FUNCTION fn_idempotency_keys_require_txn();
        """
    )

    op.execute(
        """
        CREATE OR REPLACE FUNCTION fn_ledger_events_immutable()
        RETURNS TRIGGER AS $$
        BEGIN
            RAISE EXCEPTION 'ledger_events is append-only; % is forbidden', TG_OP
                USING ERRCODE = 'restrict_violation';
        END;
        $$ LANGUAGE plpgsql;

        CREATE TRIGGER trg_ledger_events_no_update_delete
        BEFORE UPDATE OR DELETE ON ledger_events
        FOR EACH ROW
        EXECUTE FUNCTION fn_ledger_events_immutable();

        CREATE TRIGGER trg_ledger_events_no_truncate
        BEFORE TRUNCATE ON ledger_events
        FOR EACH STATEMENT
        EXECUTE FUNCTION fn_ledger_events_immutable();
        """
    )

    # ------------------------------------------------------------------
    # 3. Least-privilege grants for the runtime application role
    # ------------------------------------------------------------------
    app_role = _get_app_role()
    op.execute(
        f"""
        DO $$
        BEGIN
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '{app_role}') THEN
                REVOKE ALL ON TABLE
                    users, transactions, idempotency_keys, ledger_events, duplicate_attempts, anomaly_alerts
                    FROM {app_role};

                GRANT SELECT, INSERT, UPDATE ON TABLE users TO {app_role};
                GRANT SELECT, INSERT, UPDATE ON TABLE transactions TO {app_role};
                GRANT SELECT, INSERT, UPDATE ON TABLE idempotency_keys TO {app_role};
                GRANT SELECT, INSERT ON TABLE ledger_events TO {app_role};
                GRANT SELECT, INSERT ON TABLE duplicate_attempts TO {app_role};
                GRANT SELECT, INSERT, UPDATE ON TABLE anomaly_alerts TO {app_role};
            END IF;
        END
        $$;
        """
    )


def downgrade() -> None:
    app_role = _get_app_role()
    op.execute(
        f"""
        DO $$
        BEGIN
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '{app_role}') THEN
                REVOKE ALL ON TABLE
                    users, transactions, idempotency_keys, ledger_events, duplicate_attempts, anomaly_alerts
                    FROM {app_role};
            END IF;
        END
        $$;
        """
    )

    op.execute("DROP TRIGGER IF EXISTS trg_ledger_events_no_truncate ON ledger_events;")
    op.execute("DROP TRIGGER IF EXISTS trg_ledger_events_no_update_delete ON ledger_events;")
    op.execute("DROP FUNCTION IF EXISTS fn_ledger_events_immutable();")

    op.execute("DROP TRIGGER IF EXISTS trg_idempotency_keys_require_txn ON idempotency_keys;")
    op.execute("DROP FUNCTION IF EXISTS fn_idempotency_keys_require_txn();")

    op.execute("DROP TRIGGER IF EXISTS trg_transactions_delete_guard ON transactions;")
    op.execute("DROP FUNCTION IF EXISTS fn_transactions_delete_guard();")
    op.execute("DROP TRIGGER IF EXISTS trg_transactions_update_guard ON transactions;")
    op.execute("DROP FUNCTION IF EXISTS fn_transactions_update_guard();")
    op.execute("DROP TRIGGER IF EXISTS trg_transactions_insert_guard ON transactions;")
    op.execute("DROP FUNCTION IF EXISTS fn_transactions_insert_guard();")

    op.drop_index("ix_anomaly_alerts_user_created_at", table_name="anomaly_alerts")
    op.drop_index("ix_anomaly_alerts_status_created_at", table_name="anomaly_alerts")
    op.drop_index("uq_anomaly_alerts_large_amount", table_name="anomaly_alerts")
    op.drop_index("uq_anomaly_alerts_window", table_name="anomaly_alerts")
    op.drop_table("anomaly_alerts")

    op.drop_index("ix_duplicate_attempts_user_key_created_at", table_name="duplicate_attempts")
    op.drop_index("ix_duplicate_attempts_user_created_at", table_name="duplicate_attempts")
    op.drop_table("duplicate_attempts")

    op.drop_index("ix_ledger_events_created_at", table_name="ledger_events")
    op.drop_table("ledger_events")

    op.drop_table("idempotency_keys")

    op.drop_index("ix_transactions_user_status_created_at", table_name="transactions")
    op.drop_index("ix_transactions_user_created_at", table_name="transactions")
    op.drop_index("ix_transactions_status_created_at", table_name="transactions")
    op.drop_index("ix_transactions_currency_created_at", table_name="transactions")
    op.drop_index("ix_transactions_amount", table_name="transactions")
    op.drop_table("transactions")

    op.drop_table("users")
