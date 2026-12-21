"""Transaction ORM model."""

import uuid
from datetime import datetime
from decimal import Decimal

from sqlalchemy import (
    CHAR,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    desc,
    text,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class Transaction(Base):
    __tablename__ = "transactions"
    __table_args__ = (
        UniqueConstraint("user_id", "client_txn_id", name="uq_transactions_user_client_txn"),
        CheckConstraint(
            "simulation_mode IN ('SUCCESS', 'PROCESSING_FAILURE', 'HOLD')",
            name="simulation_mode_valid",
        ),
        CheckConstraint(
            "status IN ('RECEIVED', 'VALIDATED', 'PROCESSING', 'COMMITTED', 'REJECTED')",
            name="status_valid",
        ),
        CheckConstraint(
            "(status <> 'REJECTED') OR (rejection_code IS NOT NULL AND rejection_reason IS NOT NULL)",
            name="rejected_requires_reason",
        ),
        CheckConstraint(
            "(status = 'REJECTED') OR (rejection_code IS NULL AND rejection_reason IS NULL)",
            name="non_rejected_no_reason",
        ),
        CheckConstraint(
            "(status <> 'COMMITTED') OR (amount > 0)",
            name="committed_amount_positive",
        ),
        CheckConstraint("event_count >= 1", name="event_count_positive"),
        Index("ix_transactions_user_created_at", "user_id", desc("created_at")),
        Index("ix_transactions_status_created_at", "status", desc("created_at")),
        Index("ix_transactions_currency_created_at", "currency", desc("created_at")),
        Index("ix_transactions_user_status_created_at", "user_id", "status", desc("created_at")),
        Index("ix_transactions_amount", "amount"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", name="fk_transactions_user_id_users"), nullable=False
    )
    client_txn_id: Mapped[str] = mapped_column(String(21), nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(20, 6), nullable=False)
    currency: Mapped[str] = mapped_column(String(3), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    simulation_mode: Mapped[str] = mapped_column(String(32), nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False)
    rejection_code: Mapped[str | None] = mapped_column(String(16), nullable=True)
    rejection_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    last_event_hash: Mapped[str] = mapped_column(CHAR(64), nullable=False)
    event_count: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )
