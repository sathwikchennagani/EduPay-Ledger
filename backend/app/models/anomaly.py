"""AnomalyAlert ORM model."""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, String, desc, text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class AnomalyAlert(Base):
    __tablename__ = "anomaly_alerts"
    __table_args__ = (
        CheckConstraint(
            "rule_code IN ('DUPLICATE_BURST', 'EXCESSIVE_FAILURES', 'LARGE_AMOUNT', 'HIGH_FREQUENCY')",
            name="rule_code_valid",
        ),
        CheckConstraint(
            "severity IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')",
            name="severity_valid",
        ),
        CheckConstraint(
            "status IN ('OPEN', 'REVIEWED', 'DISMISSED')",
            name="status_valid",
        ),
        CheckConstraint(
            "(rule_code <> 'LARGE_AMOUNT') OR (transaction_id IS NOT NULL)",
            name="large_amount_requires_txn",
        ),
        # Partial unique indexes resolve the conflict between per-window rules and per-transaction LARGE_AMOUNT.
        Index(
            "uq_anomaly_alerts_window",
            "rule_code",
            "user_id",
            "window_start",
            unique=True,
            postgresql_where=text("rule_code <> 'LARGE_AMOUNT'"),
        ),
        Index(
            "uq_anomaly_alerts_large_amount",
            "rule_code",
            "transaction_id",
            unique=True,
            postgresql_where=text("rule_code = 'LARGE_AMOUNT'"),
        ),
        Index("ix_anomaly_alerts_user_created_at", "user_id", desc("created_at")),
        Index("ix_anomaly_alerts_status_created_at", "status", desc("created_at")),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", name="fk_anomaly_alerts_user_id_users"), nullable=False
    )
    transaction_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("transactions.id", name="fk_anomaly_alerts_transaction_id_transactions"),
        nullable=True,
    )
    rule_code: Mapped[str] = mapped_column(String(32), nullable=False)
    severity: Mapped[str] = mapped_column(String(16), nullable=False)
    details: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False)
    window_start: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False, server_default=text("'OPEN'"))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )
