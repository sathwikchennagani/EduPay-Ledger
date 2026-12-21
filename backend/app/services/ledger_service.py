"""State-machine transitions, per-transaction SHA-256 hash chaining, and ledger verification.

Security note:
    Hash chains are **tamper-evident**, not tamper-proof. Anyone with PostgreSQL owner
    privileges can disable triggers, modify rows, and recompute the entire chain.
"""

import hashlib
import json
import uuid
from datetime import datetime, timezone
from decimal import Decimal
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.exceptions.codes import AppError, ErrorCode
from app.models.ledger import LedgerEvent
from app.models.transaction import Transaction

ALLOWED_TRANSITIONS: dict[str, frozenset[str]] = {
    "RECEIVED": frozenset({"VALIDATED", "REJECTED"}),
    "VALIDATED": frozenset({"PROCESSING", "REJECTED"}),
    "PROCESSING": frozenset({"COMMITTED", "REJECTED"}),
    "COMMITTED": frozenset(),
    "REJECTED": frozenset(),
}

TERMINAL_STATES: frozenset[str] = frozenset({"COMMITTED", "REJECTED"})


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def format_utc_timestamp(dt: datetime) -> str:
    """Format a timezone-aware datetime consistently with PostgreSQL TIMESTAMPTZ microseconds."""
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%fZ")


def sanitize_metadata(value: Any) -> Any:
    """Ensure metadata contains no floats (Invariant 7) and is JSON-canonicalizable."""
    if isinstance(value, float):
        raise ValueError("Float values are forbidden in ledger event metadata; use Decimal or str.")
    if isinstance(value, Decimal):
        return str(value)
    if isinstance(value, uuid.UUID):
        return str(value)
    if isinstance(value, datetime):
        return format_utc_timestamp(value)
    if isinstance(value, dict):
        return {str(k): sanitize_metadata(v) for k, v in value.items()}
    if isinstance(value, list):
        return [sanitize_metadata(item) for item in value]
    return value


def canonical_json(data: dict[str, Any]) -> str:
    return json.dumps(data, sort_keys=True, separators=(",", ":"), ensure_ascii=True)


def compute_event_hash(
    *,
    event_id: uuid.UUID,
    transaction_id: uuid.UUID,
    sequence_no: int,
    previous_state: str | None,
    new_state: str,
    reason_code: str | None,
    event_metadata: dict[str, Any],
    created_at: datetime,
    previous_hash: str | None,
) -> str:
    """Compute SHA-256 hex digest over every column of a ledger event row."""
    canonical_payload = {
        "created_at": format_utc_timestamp(created_at),
        "event_id": str(event_id),
        "metadata": sanitize_metadata(event_metadata),
        "new_state": new_state,
        "previous_hash": previous_hash,
        "previous_state": previous_state,
        "reason_code": reason_code,
        "sequence_no": sequence_no,
        "transaction_id": str(transaction_id),
    }
    return hashlib.sha256(canonical_json(canonical_payload).encode("utf-8")).hexdigest()


def create_received_transaction(
    db: Session,
    *,
    user_id: uuid.UUID,
    client_txn_id: str,
    amount: Decimal,
    currency: str,
    description: str | None,
    simulation_mode: str,
    reason_code: str | None = "ACCEPTED",
    event_metadata: dict[str, Any] | None = None,
    transaction_id: uuid.UUID | None = None,
) -> tuple[Transaction, LedgerEvent]:
    """Insert a new transaction in RECEIVED state plus its genesis ledger event (does NOT commit).

    Caller owns the surrounding DB transaction so key linkage, tx insert, and event 1 commit atomically.
    """
    if isinstance(amount, float) or not isinstance(amount, Decimal):
        raise TypeError("Transaction amount must be a Decimal.")

    now = utc_now()
    tx_id = transaction_id or uuid.uuid4()
    event_id = uuid.uuid4()
    clean_meta = sanitize_metadata(event_metadata or {})
    event_hash = compute_event_hash(
        event_id=event_id,
        transaction_id=tx_id,
        sequence_no=1,
        previous_state=None,
        new_state="RECEIVED",
        reason_code=reason_code,
        event_metadata=clean_meta,
        created_at=now,
        previous_hash=None,
    )

    tx = Transaction(
        id=tx_id,
        user_id=user_id,
        client_txn_id=client_txn_id,
        amount=amount,
        currency=currency,
        description=description,
        simulation_mode=simulation_mode,
        status="RECEIVED",
        rejection_code=None,
        rejection_reason=None,
        last_event_hash=event_hash,
        event_count=1,
        created_at=now,
        updated_at=now,
    )
    event = LedgerEvent(
        event_id=event_id,
        transaction_id=tx_id,
        sequence_no=1,
        previous_state=None,
        new_state="RECEIVED",
        reason_code=reason_code,
        event_metadata=clean_meta,
        created_at=now,
        previous_hash=None,
        event_hash=event_hash,
    )
    db.add(tx)
    db.flush()
    db.add(event)
    db.flush()
    return tx, event


def transition_transaction(
    db: Session,
    tx: Transaction,
    *,
    new_state: str,
    reason_code: str | None = None,
    rejection_reason: str | None = None,
    event_metadata: dict[str, Any] | None = None,
) -> LedgerEvent:
    """Apply exactly one legal state transition, append its ledger event, and flush immediately.

    Flushing after every transition ensures SQLAlchemy never collapses multiple state changes
    into one UPDATE (which would skip ledger events and violate the PostgreSQL trigger).
    """
    current_state = tx.status
    allowed = ALLOWED_TRANSITIONS.get(current_state, frozenset())
    if new_state not in allowed:
        raise AppError(
            code=ErrorCode.ERR_002,
            message=f"Illegal transaction state transition: {current_state} -> {new_state}.",
            http_status=400,
        )

    if new_state == "REJECTED":
        if not reason_code or not rejection_reason:
            raise ValueError("REJECTED transitions require both reason_code and rejection_reason.")
        tx_rejection_code: str | None = reason_code
        tx_rejection_reason: str | None = rejection_reason
    else:
        tx_rejection_code = None
        tx_rejection_reason = None

    now = utc_now()
    next_seq = tx.event_count + 1
    prev_hash = tx.last_event_hash
    event_id = uuid.uuid4()
    clean_meta = sanitize_metadata(event_metadata or {})
    event_hash = compute_event_hash(
        event_id=event_id,
        transaction_id=tx.id,
        sequence_no=next_seq,
        previous_state=current_state,
        new_state=new_state,
        reason_code=reason_code,
        event_metadata=clean_meta,
        created_at=now,
        previous_hash=prev_hash,
    )

    event = LedgerEvent(
        event_id=event_id,
        transaction_id=tx.id,
        sequence_no=next_seq,
        previous_state=current_state,
        new_state=new_state,
        reason_code=reason_code,
        event_metadata=clean_meta,
        created_at=now,
        previous_hash=prev_hash,
        event_hash=event_hash,
    )

    tx.status = new_state
    tx.rejection_code = tx_rejection_code
    tx.rejection_reason = tx_rejection_reason
    tx.event_count = next_seq
    tx.last_event_hash = event_hash
    tx.updated_at = now

    db.add(event)
    db.flush()
    return event


def verify_ledger(
    db: Session,
    *,
    transaction_id: uuid.UUID | None = None,
) -> dict[str, Any]:
    """Recompute every per-transaction hash chain and report the first broken event if any."""
    tx_stmt = select(Transaction).order_by(Transaction.created_at.asc(), Transaction.id.asc())
    if transaction_id is not None:
        tx_stmt = tx_stmt.where(Transaction.id == transaction_id)
    txs = db.execute(tx_stmt).scalars().all()

    events_checked = 0
    for tx in txs:
        events = (
            db.execute(
                select(LedgerEvent)
                .where(LedgerEvent.transaction_id == tx.id)
                .order_by(LedgerEvent.sequence_no.asc())
            )
            .scalars()
            .all()
        )

        if not events:
            return _broken_report(
                transactions_checked=len(txs),
                events_checked=events_checked,
                transaction_id=str(tx.id),
                event_id=None,
                sequence_no=None,
                reason="Transaction has no ledger events.",
                expected=f"event_count={tx.event_count}",
                actual="0",
            )

        prev_hash: str | None = None
        prev_state: str | None = None

        for idx, ev in enumerate(events, start=1):
            events_checked += 1

            if ev.sequence_no != idx:
                return _broken_report(
                    transactions_checked=len(txs),
                    events_checked=events_checked,
                    transaction_id=str(tx.id),
                    event_id=str(ev.event_id),
                    sequence_no=ev.sequence_no,
                    reason="Non-contiguous sequence_no in ledger chain.",
                    expected=str(idx),
                    actual=str(ev.sequence_no),
                )

            if idx == 1 and ev.new_state != "RECEIVED":
                return _broken_report(
                    transactions_checked=len(txs),
                    events_checked=events_checked,
                    transaction_id=str(tx.id),
                    event_id=str(ev.event_id),
                    sequence_no=ev.sequence_no,
                    reason="First ledger event must enter RECEIVED state.",
                    expected="RECEIVED",
                    actual=ev.new_state,
                )

            if ev.previous_state != prev_state:
                return _broken_report(
                    transactions_checked=len(txs),
                    events_checked=events_checked,
                    transaction_id=str(tx.id),
                    event_id=str(ev.event_id),
                    sequence_no=ev.sequence_no,
                    reason="previous_state does not match prior event new_state.",
                    expected=str(prev_state),
                    actual=str(ev.previous_state),
                )

            if ev.previous_hash != prev_hash:
                return _broken_report(
                    transactions_checked=len(txs),
                    events_checked=events_checked,
                    transaction_id=str(tx.id),
                    event_id=str(ev.event_id),
                    sequence_no=ev.sequence_no,
                    reason="previous_hash link does not match prior event_hash.",
                    expected=str(prev_hash),
                    actual=str(ev.previous_hash),
                )

            expected_hash = compute_event_hash(
                event_id=ev.event_id,
                transaction_id=ev.transaction_id,
                sequence_no=ev.sequence_no,
                previous_state=ev.previous_state,
                new_state=ev.new_state,
                reason_code=ev.reason_code,
                event_metadata=ev.event_metadata or {},
                created_at=ev.created_at,
                previous_hash=ev.previous_hash,
            )
            if ev.event_hash != expected_hash:
                return _broken_report(
                    transactions_checked=len(txs),
                    events_checked=events_checked,
                    transaction_id=str(tx.id),
                    event_id=str(ev.event_id),
                    sequence_no=ev.sequence_no,
                    reason="event_hash mismatch (event content was tampered with).",
                    expected=expected_hash,
                    actual=ev.event_hash,
                )

            prev_hash = ev.event_hash
            prev_state = ev.new_state

        if len(events) != tx.event_count:
            return _broken_report(
                transactions_checked=len(txs),
                events_checked=events_checked,
                transaction_id=str(tx.id),
                event_id=str(events[-1].event_id),
                sequence_no=events[-1].sequence_no,
                reason="Ledger event count does not match transaction.event_count (missing or extra tail event).",
                expected=str(tx.event_count),
                actual=str(len(events)),
            )

        if tx.last_event_hash != prev_hash:
            return _broken_report(
                transactions_checked=len(txs),
                events_checked=events_checked,
                transaction_id=str(tx.id),
                event_id=str(events[-1].event_id),
                sequence_no=events[-1].sequence_no,
                reason="transaction.last_event_hash does not match final ledger event_hash.",
                expected=prev_hash,
                actual=tx.last_event_hash,
            )

        if tx.status != prev_state:
            return _broken_report(
                transactions_checked=len(txs),
                events_checked=events_checked,
                transaction_id=str(tx.id),
                event_id=str(events[-1].event_id),
                sequence_no=events[-1].sequence_no,
                reason="transaction.status does not match final ledger event new_state.",
                expected=prev_state,
                actual=tx.status,
            )

    return {
        "valid": True,
        "transactions_checked": len(txs),
        "events_checked": events_checked,
        "first_broken_event": None,
        "tamper_model": "Tamper-evident (not tamper-proof): DB owner role can rewrite an entire chain.",
    }


def _broken_report(
    *,
    transactions_checked: int,
    events_checked: int,
    transaction_id: str,
    event_id: str | None,
    sequence_no: int | None,
    reason: str,
    expected: str | None,
    actual: str | None,
) -> dict[str, Any]:
    return {
        "valid": False,
        "transactions_checked": transactions_checked,
        "events_checked": events_checked,
        "first_broken_event": {
            "transaction_id": transaction_id,
            "event_id": event_id,
            "sequence_no": sequence_no,
            "reason": reason,
            "expected": expected,
            "actual": actual,
        },
        "tamper_model": "Tamper-evident (not tamper-proof): DB owner role can rewrite an entire chain.",
    }
