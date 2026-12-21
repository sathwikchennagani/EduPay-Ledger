"""Post-commit anomaly detection running in an isolated database session & transaction.

Failures are logged and never alter the outcome of the originating transaction.
"""

import logging
import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from typing import Any

from sqlalchemy import func, select, text
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session, sessionmaker

from app.adapters.notifier import LoggingNotifier, Notifier
from app.core.config import Settings
from app.models.anomaly import AnomalyAlert
from app.models.duplicate import DuplicateAttempt
from app.models.transaction import Transaction
from app.services.validation_service import format_money

logger = logging.getLogger(__name__)


def floor_fixed_window(now: datetime, window_seconds: int) -> datetime:
    """Compute the deterministic fixed-window start timestamp in UTC."""
    epoch = int(now.astimezone(timezone.utc).timestamp())
    floored = (epoch // window_seconds) * window_seconds
    return datetime.fromtimestamp(floored, tz=timezone.utc)


def _insert_window_alert(
    db: Session,
    *,
    rule_code: str,
    severity: str,
    user_id: uuid.UUID,
    window_start: datetime,
    transaction_id: uuid.UUID | None,
    details: dict[str, Any],
) -> bool:
    """Insert a window-scoped alert idempotently via ON CONFLICT DO NOTHING."""
    stmt = (
        pg_insert(AnomalyAlert)
        .values(
            id=uuid.uuid4(),
            user_id=user_id,
            transaction_id=transaction_id,
            rule_code=rule_code,
            severity=severity,
            details=details,
            window_start=window_start,
            status="OPEN",
        )
        .on_conflict_do_nothing(
            index_elements=["rule_code", "user_id", "window_start"],
            index_where=text("rule_code <> 'LARGE_AMOUNT'"),
        )
        .returning(AnomalyAlert.id)
    )
    return db.execute(stmt).scalar_one_or_none() is not None


def _insert_large_amount_alert(
    db: Session,
    *,
    user_id: uuid.UUID,
    transaction_id: uuid.UUID,
    window_start: datetime,
    details: dict[str, Any],
) -> bool:
    stmt = (
        pg_insert(AnomalyAlert)
        .values(
            id=uuid.uuid4(),
            user_id=user_id,
            transaction_id=transaction_id,
            rule_code="LARGE_AMOUNT",
            severity="MEDIUM",
            details=details,
            window_start=window_start,
            status="OPEN",
        )
        .on_conflict_do_nothing(
            index_elements=["rule_code", "transaction_id"],
            index_where=text("rule_code = 'LARGE_AMOUNT'"),
        )
        .returning(AnomalyAlert.id)
    )
    return db.execute(stmt).scalar_one_or_none() is not None


def run_anomaly_detection(
    session_factory: sessionmaker[Session],
    *,
    user_id: uuid.UUID,
    settings: Settings,
    transaction_id: uuid.UUID | None = None,
    idempotency_key: str | None = None,
    notifier: Notifier | None = None,
    now: datetime | None = None,
) -> list[str]:
    """Evaluate all applicable anomaly rules in a dedicated DB session after commit.

    Returns the list of newly created rule_codes (never raises out to callers).
    """
    active_notifier = notifier or LoggingNotifier()
    ref_time = now.astimezone(timezone.utc) if now else datetime.now(timezone.utc)
    created_rules: list[tuple[str, str, dict[str, Any]]] = []

    db = session_factory()
    try:
        # 1. DUPLICATE_BURST: >= threshold duplicate attempts on ONE key in fixed window.
        if idempotency_key:
            dup_win = floor_fixed_window(ref_time, settings.anomaly_duplicate_burst_window_seconds)
            dup_end = dup_win + timedelta(seconds=settings.anomaly_duplicate_burst_window_seconds)
            dup_count = int(
                db.execute(
                    select(func.count(DuplicateAttempt.id)).where(
                        DuplicateAttempt.user_id == user_id,
                        DuplicateAttempt.idempotency_key == idempotency_key,
                        DuplicateAttempt.created_at >= dup_win,
                        DuplicateAttempt.created_at < dup_end,
                    )
                ).scalar_one()
            )
            if dup_count >= settings.anomaly_duplicate_burst_threshold:
                details = {
                    "idempotency_key": idempotency_key,
                    "duplicate_count": dup_count,
                    "threshold": settings.anomaly_duplicate_burst_threshold,
                    "window_seconds": settings.anomaly_duplicate_burst_window_seconds,
                }
                if _insert_window_alert(
                    db,
                    rule_code="DUPLICATE_BURST",
                    severity="HIGH",
                    user_id=user_id,
                    window_start=dup_win,
                    transaction_id=transaction_id,
                    details=details,
                ):
                    created_rules.append(("DUPLICATE_BURST", "HIGH", details))

        # 2. EXCESSIVE_FAILURES: >= threshold REJECTED txns by user in fixed window.
        fail_win = floor_fixed_window(ref_time, settings.anomaly_excessive_failures_window_seconds)
        fail_end = fail_win + timedelta(seconds=settings.anomaly_excessive_failures_window_seconds)
        fail_count = int(
            db.execute(
                select(func.count(Transaction.id)).where(
                    Transaction.user_id == user_id,
                    Transaction.status == "REJECTED",
                    Transaction.created_at >= fail_win,
                    Transaction.created_at < fail_end,
                )
            ).scalar_one()
        )
        if fail_count >= settings.anomaly_excessive_failures_threshold:
            details = {
                "rejection_count": fail_count,
                "threshold": settings.anomaly_excessive_failures_threshold,
                "window_seconds": settings.anomaly_excessive_failures_window_seconds,
            }
            if _insert_window_alert(
                db,
                rule_code="EXCESSIVE_FAILURES",
                severity="HIGH",
                user_id=user_id,
                window_start=fail_win,
                transaction_id=transaction_id,
                details=details,
            ):
                created_rules.append(("EXCESSIVE_FAILURES", "HIGH", details))

        # 3. LARGE_AMOUNT: amount >= currency_limit * ratio (unique per transaction).
        if transaction_id is not None:
            tx = db.execute(select(Transaction).where(Transaction.id == transaction_id)).scalar_one_or_none()
            if tx is not None:
                limit = settings.currency_limits.get(tx.currency)
                if limit is not None:
                    threshold_amount = (limit * settings.anomaly_large_amount_ratio).quantize(Decimal("0.000001"))
                    if tx.amount >= threshold_amount:
                        tx_win = floor_fixed_window(tx.created_at, 60)
                        details = {
                            "client_txn_id": tx.client_txn_id,
                            "amount": format_money(tx.amount),
                            "currency": tx.currency,
                            "currency_limit": format_money(limit),
                            "threshold_amount": format_money(threshold_amount),
                            "ratio": str(settings.anomaly_large_amount_ratio),
                        }
                        if _insert_large_amount_alert(
                            db,
                            user_id=user_id,
                            transaction_id=tx.id,
                            window_start=tx_win,
                            details=details,
                        ):
                            created_rules.append(("LARGE_AMOUNT", "MEDIUM", details))

        # 4. HIGH_FREQUENCY: >= threshold total requests (transactions + duplicate_attempts) in fixed window.
        hf_win = floor_fixed_window(ref_time, settings.anomaly_high_frequency_window_seconds)
        hf_end = hf_win + timedelta(seconds=settings.anomaly_high_frequency_window_seconds)
        tx_count = int(
            db.execute(
                select(func.count(Transaction.id)).where(
                    Transaction.user_id == user_id,
                    Transaction.created_at >= hf_win,
                    Transaction.created_at < hf_end,
                )
            ).scalar_one()
        )
        dup_total = int(
            db.execute(
                select(func.count(DuplicateAttempt.id)).where(
                    DuplicateAttempt.user_id == user_id,
                    DuplicateAttempt.created_at >= hf_win,
                    DuplicateAttempt.created_at < hf_end,
                )
            ).scalar_one()
        )
        total_reqs = tx_count + dup_total
        if total_reqs >= settings.anomaly_high_frequency_threshold:
            details = {
                "request_count": total_reqs,
                "transactions_count": tx_count,
                "duplicate_attempts_count": dup_total,
                "threshold": settings.anomaly_high_frequency_threshold,
                "window_seconds": settings.anomaly_high_frequency_window_seconds,
            }
            if _insert_window_alert(
                db,
                rule_code="HIGH_FREQUENCY",
                severity="MEDIUM",
                user_id=user_id,
                window_start=hf_win,
                transaction_id=transaction_id,
                details=details,
            ):
                created_rules.append(("HIGH_FREQUENCY", "MEDIUM", details))

        db.commit()
    except Exception:
        db.rollback()
        logger.exception("Anomaly detection failed for user_id=%s tx_id=%s", user_id, transaction_id)
        return []
    finally:
        db.close()

    for rule_code, severity, details in created_rules:
        try:
            active_notifier.notify(
                rule_code=rule_code,
                severity=severity,
                user_id=str(user_id),
                details=details,
            )
        except Exception:
            logger.exception("Notifier failed for rule=%s user_id=%s", rule_code, user_id)

    return [rule_code for rule_code, _, _ in created_rules]
