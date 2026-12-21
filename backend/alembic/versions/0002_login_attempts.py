"""Add login_attempts table for multi-worker PostgreSQL-backed login rate limiting.

Revision ID: 0002_login_attempts
Revises: 0001_initial_schema
Create Date: 2026-12-21
"""

import os
import re
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0002_login_attempts"
down_revision: Union[str, None] = "0001_initial_schema"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_SAFE_ROLE_RE = re.compile(r"^[a-zA-Z_][a-zA-Z0-9_]*$")


def _get_app_role() -> str:
    role = os.environ.get("APP_DB_ROLE", "ledger_app").strip()
    if not _SAFE_ROLE_RE.match(role):
        raise ValueError(f"Unsafe APP_DB_ROLE identifier: {role!r}")
    return role


def upgrade() -> None:
    op.create_table(
        "login_attempts",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("email", sa.String(length=255), nullable=False),
        sa.Column("client_ip", sa.String(length=64), nullable=False),
        sa.Column("succeeded", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_login_attempts")),
    )
    op.create_index(
        "ix_login_attempts_email_created_at",
        "login_attempts",
        ["email", sa.text("created_at DESC")],
        unique=False,
    )
    op.create_index(
        "ix_login_attempts_ip_created_at",
        "login_attempts",
        ["client_ip", sa.text("created_at DESC")],
        unique=False,
    )

    app_role = _get_app_role()
    op.execute(
        f"""
        DO $$
        BEGIN
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '{app_role}') THEN
                REVOKE ALL ON TABLE login_attempts FROM {app_role};
                GRANT SELECT, INSERT ON TABLE login_attempts TO {app_role};
            END IF;
        END
        $$
        """
    )


def downgrade() -> None:
    app_role = _get_app_role()
    op.execute(
        f"""
        DO $$
        BEGIN
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '{app_role}') THEN
                REVOKE ALL ON TABLE login_attempts FROM {app_role};
            END IF;
        END
        $$
        """
    )
    op.drop_index("ix_login_attempts_ip_created_at", table_name="login_attempts")
    op.drop_index("ix_login_attempts_email_created_at", table_name="login_attempts")
    op.drop_table("login_attempts")
