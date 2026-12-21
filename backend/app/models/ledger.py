"""Append-only LedgerEvent ORM model."""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import (
    CHAR,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    UniqueConstraint,
    desc,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class LedgerEvent(Base):
    __tablename__ = "ledger_events"
    __table_args__ = (
        UniqueConstraint("transaction_id", "sequence_no", name="uq_ledger_events_txn_seq"),
        CheckConstraint("sequence_no >= 1", name="sequence_no_positive"),
        CheckConstraint(
            "(sequence_no = 1 AND previous_state IS NULL) OR (sequence_no > 1 AND previous_state IS NOT NULL)",
            name="previous_state_consistency",
        ),
        CheckConstraint(
            "(sequence_no = 1 AND previous_hash IS NULL) OR (sequence_no > 1 AND previous_hash IS NOT NULL)",
            name="previous_hash_consistency",
        ),
        CheckConstraint(
            "new_state IN ('RECEIVED', 'VALIDATED', 'PROCESSING', 'COMMITTED', 'REJECTED')",
            name="new_state_valid",
        ),
        CheckConstraint(
            "previous_state IS NULL OR previous_state IN ('RECEIVED', 'VALIDATED', 'PROCESSING', 'COMMITTED', 'REJECTED')",
            name="previous_state_valid",
        ),
        Index("ix_ledger_events_created_at", desc("created_at")),
    )

    event_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    transaction_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("transactions.id", name="fk_ledger_events_transaction_id_transactions"),
        nullable=False,
    )
    sequence_no: Mapped[int] = mapped_column(Integer, nullable=False)
    previous_state: Mapped[str | None] = mapped_column(String(16), nullable=True)
    new_state: Mapped[str] = mapped_column(String(16), nullable=False)
    reason_code: Mapped[str | None] = mapped_column(String(32), nullable=True)
    # Named event_metadata in Python because `metadata` is reserved by SQLAlchemy DeclarativeBase.
    event_metadata: Mapped[dict[str, Any]] = mapped_column(
        "metadata", JSONB, nullable=False, server_default=text("'{}'::jsonb")
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )
    previous_hash: Mapped[str | None] = mapped_column(CHAR(64), nullable=True)
    event_hash: Mapped[str] = mapped_column(CHAR(64), nullable=False)
