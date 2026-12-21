"""DuplicateAttempt ORM model."""

import uuid
from datetime import datetime

from sqlalchemy import CHAR, CheckConstraint, DateTime, ForeignKey, Index, String, desc, text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class DuplicateAttempt(Base):
    __tablename__ = "duplicate_attempts"
    __table_args__ = (
        CheckConstraint("attempt_type IN ('REPLAY', 'PAYLOAD_CONFLICT')", name="attempt_type_valid"),
        Index("ix_duplicate_attempts_user_created_at", "user_id", desc("created_at")),
        Index(
            "ix_duplicate_attempts_user_key_created_at",
            "user_id",
            "idempotency_key",
            desc("created_at"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", name="fk_duplicate_attempts_user_id_users"), nullable=False
    )
    idempotency_key: Mapped[str] = mapped_column(String(128), nullable=False)
    transaction_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("transactions.id", name="fk_duplicate_attempts_transaction_id_transactions"),
        nullable=False,
    )
    attempt_type: Mapped[str] = mapped_column(String(32), nullable=False)
    request_hash: Mapped[str] = mapped_column(CHAR(64), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )
