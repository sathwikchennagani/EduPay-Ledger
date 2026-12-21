"""TransactionDispatcher interface with the local inline implementation.

Future AWS readiness (documented in docs/aws.md):
    SQS can replace InlineTransactionDispatcher while leaving core processing idempotent.
"""

import uuid
from abc import ABC, abstractmethod
from typing import Any

from sqlalchemy.orm import Session

from app.core.config import Settings


class TransactionDispatcher(ABC):
    @abstractmethod
    def dispatch(
        self,
        db: Session,
        transaction_id: uuid.UUID,
        *,
        settings: Settings,
        is_admin_release: bool = False,
        request_id: str,
        raw_amount: str | None = None,
    ) -> tuple[int, dict[str, Any], bool]:
        """Process or enqueue a transaction. Returns (http_status, envelope_body, already_terminal)."""


class InlineTransactionDispatcher(TransactionDispatcher):
    """Synchronous inline dispatcher used in the local single-service deployment."""

    def dispatch(
        self,
        db: Session,
        transaction_id: uuid.UUID,
        *,
        settings: Settings,
        is_admin_release: bool = False,
        request_id: str,
        raw_amount: str | None = None,
    ) -> tuple[int, dict[str, Any], bool]:
        from app.services.transaction_service import process_transaction

        return process_transaction(
            db,
            transaction_id,
            settings=settings,
            is_admin_release=is_admin_release,
            request_id=request_id,
            raw_amount=raw_amount,
        )
