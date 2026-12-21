"""Read/query service with strict per-user scoping, server-side pagination, and Decimal-safe aggregates."""

import uuid
from datetime import datetime, timezone
from decimal import Decimal
from typing import Any

from sqlalchemy import Date, cast, func, or_, select
from sqlalchemy.orm import Session

from app.exceptions.codes import AppError, ErrorCode
from app.models.anomaly import AnomalyAlert
from app.models.duplicate import DuplicateAttempt
from app.models.ledger import LedgerEvent
from app.models.login_attempt import LoginAttempt
from app.models.transaction import Transaction
from app.models.user import User
from app.services.transaction_service import serialize_transaction
from app.services.validation_service import format_money


def serialize_ledger_event(ev: LedgerEvent, client_txn_id: str | None = None) -> dict[str, Any]:
    data: dict[str, Any] = {
        "event_id": str(ev.event_id),
        "transaction_id": str(ev.transaction_id),
        "sequence_no": ev.sequence_no,
        "previous_state": ev.previous_state,
        "new_state": ev.new_state,
        "reason_code": ev.reason_code,
        "metadata": ev.event_metadata or {},
        "created_at": ev.created_at.isoformat(),
        "previous_hash": ev.previous_hash,
        "event_hash": ev.event_hash,
    }
    if client_txn_id is not None:
        data["client_txn_id"] = client_txn_id
    return data


def serialize_duplicate(dup: DuplicateAttempt, client_txn_id: str | None = None) -> dict[str, Any]:
    data: dict[str, Any] = {
        "id": str(dup.id),
        "user_id": str(dup.user_id),
        "idempotency_key": dup.idempotency_key,
        "transaction_id": str(dup.transaction_id),
        "attempt_type": dup.attempt_type,
        "request_hash": dup.request_hash,
        "created_at": dup.created_at.isoformat(),
    }
    if client_txn_id is not None:
        data["client_txn_id"] = client_txn_id
    return data


def serialize_anomaly(alert: AnomalyAlert, client_txn_id: str | None = None) -> dict[str, Any]:
    data: dict[str, Any] = {
        "id": str(alert.id),
        "user_id": str(alert.user_id),
        "transaction_id": str(alert.transaction_id) if alert.transaction_id else None,
        "rule_code": alert.rule_code,
        "severity": alert.severity,
        "details": alert.details,
        "window_start": alert.window_start.isoformat(),
        "status": alert.status,
        "created_at": alert.created_at.isoformat(),
    }
    if client_txn_id is not None:
        data["client_txn_id"] = client_txn_id
    return data


def list_transactions(
    db: Session,
    *,
    viewer: User,
    page: int,
    page_size: int,
    user_id: uuid.UUID | None = None,
    search: str | None = None,
    status: str | None = None,
    currency: str | None = None,
    date_from: datetime | None = None,
    date_to: datetime | None = None,
    min_amount: Decimal | None = None,
    max_amount: Decimal | None = None,
) -> dict[str, Any]:
    filters = []
    if viewer.role != "ADMIN":
        if user_id is not None and user_id != viewer.id:
            raise AppError(
                ErrorCode.PERM_001,
                "Students can only view their own fee payments.",
                http_status=403,
            )
        filters.append(Transaction.user_id == viewer.id)
    elif user_id is not None:
        filters.append(Transaction.user_id == user_id)

    if search and search.strip():
        pattern = f"%{search.strip()}%"
        filters.append(
            or_(
                Transaction.client_txn_id.ilike(pattern),
                Transaction.description.ilike(pattern),
                User.email.ilike(pattern) if viewer.role == "ADMIN" else False,
            )
        )
    if status:
        filters.append(Transaction.status == status.strip().upper())
    if currency:
        filters.append(Transaction.currency == currency.strip().upper())
    if date_from is not None:
        filters.append(Transaction.created_at >= date_from)
    if date_to is not None:
        filters.append(Transaction.created_at <= date_to)
    if min_amount is not None:
        filters.append(Transaction.amount >= min_amount)
    if max_amount is not None:
        filters.append(Transaction.amount <= max_amount)

    total = int(
        db.execute(
            select(func.count(Transaction.id))
            .join(User, User.id == Transaction.user_id)
            .where(*filters)
        ).scalar_one()
    )
    offset = (page - 1) * page_size
    rows = db.execute(
        select(Transaction, User.email)
        .join(User, User.id == Transaction.user_id)
        .where(*filters)
        .order_by(Transaction.created_at.desc(), Transaction.id.desc())
        .offset(offset)
        .limit(page_size)
    ).all()

    items: list[dict[str, Any]] = []
    for tx, email in rows:
        item = serialize_transaction(tx)
        if viewer.role == "ADMIN":
            item["student_email"] = email
        items.append(item)

    return {
        "items": items,
        "total": total,
        "page": page,
        "page_size": page_size,
    }


def get_transaction_for_viewer(
    db: Session,
    *,
    viewer: User,
    transaction_id: uuid.UUID,
) -> dict[str, Any]:
    stmt = select(Transaction).where(Transaction.id == transaction_id)
    if viewer.role != "ADMIN":
        stmt = stmt.where(Transaction.user_id == viewer.id)
    tx = db.execute(stmt).scalar_one_or_none()
    if tx is None:
        raise AppError(ErrorCode.RES_001, "Transaction not found.", http_status=404)
    return serialize_transaction(tx)


def get_transaction_ledger_for_viewer(
    db: Session,
    *,
    viewer: User,
    transaction_id: uuid.UUID,
) -> dict[str, Any]:
    stmt = select(Transaction).where(Transaction.id == transaction_id)
    if viewer.role != "ADMIN":
        stmt = stmt.where(Transaction.user_id == viewer.id)
    tx = db.execute(stmt).scalar_one_or_none()
    if tx is None:
        raise AppError(ErrorCode.RES_001, "Transaction not found.", http_status=404)
    events = (
        db.execute(
            select(LedgerEvent)
            .where(LedgerEvent.transaction_id == tx.id)
            .order_by(LedgerEvent.sequence_no.asc())
        )
        .scalars()
        .all()
    )
    return {
        "transaction_id": str(tx.id),
        "client_txn_id": tx.client_txn_id,
        "status": tx.status,
        "event_count": tx.event_count,
        "last_event_hash": tx.last_event_hash,
        "events": [serialize_ledger_event(ev) for ev in events],
    }


def list_ledger_events(
    db: Session,
    *,
    viewer: User,
    page: int,
    page_size: int,
    transaction_id: uuid.UUID | None = None,
    new_state: str | None = None,
) -> dict[str, Any]:
    filters = []
    if viewer.role != "ADMIN":
        filters.append(Transaction.user_id == viewer.id)
    if transaction_id is not None:
        filters.append(LedgerEvent.transaction_id == transaction_id)
    if new_state:
        filters.append(LedgerEvent.new_state == new_state.strip().upper())

    count_stmt = (
        select(func.count(LedgerEvent.event_id))
        .join(Transaction, Transaction.id == LedgerEvent.transaction_id)
        .where(*filters)
    )
    total = int(db.execute(count_stmt).scalar_one())
    offset = (page - 1) * page_size
    rows = db.execute(
        select(LedgerEvent, Transaction.client_txn_id)
        .join(Transaction, Transaction.id == LedgerEvent.transaction_id)
        .where(*filters)
        .order_by(LedgerEvent.created_at.desc(), LedgerEvent.sequence_no.desc())
        .offset(offset)
        .limit(page_size)
    ).all()
    return {
        "items": [serialize_ledger_event(ev, client_txn_id=ctxn) for ev, ctxn in rows],
        "total": total,
        "page": page,
        "page_size": page_size,
    }


def list_duplicate_attempts(
    db: Session,
    *,
    viewer: User,
    page: int,
    page_size: int,
    attempt_type: str | None = None,
    idempotency_key: str | None = None,
) -> dict[str, Any]:
    filters = []
    if viewer.role != "ADMIN":
        filters.append(DuplicateAttempt.user_id == viewer.id)
    if attempt_type:
        filters.append(DuplicateAttempt.attempt_type == attempt_type.strip().upper())
    if idempotency_key and idempotency_key.strip():
        filters.append(DuplicateAttempt.idempotency_key.ilike(f"%{idempotency_key.strip()}%"))

    total = int(db.execute(select(func.count(DuplicateAttempt.id)).where(*filters)).scalar_one())
    offset = (page - 1) * page_size
    rows = db.execute(
        select(DuplicateAttempt, Transaction.client_txn_id)
        .join(Transaction, Transaction.id == DuplicateAttempt.transaction_id)
        .where(*filters)
        .order_by(DuplicateAttempt.created_at.desc())
        .offset(offset)
        .limit(page_size)
    ).all()
    return {
        "items": [serialize_duplicate(dup, client_txn_id=ctxn) for dup, ctxn in rows],
        "total": total,
        "page": page,
        "page_size": page_size,
    }


def list_anomalies(
    db: Session,
    *,
    viewer: User,
    page: int,
    page_size: int,
    status: str | None = None,
    rule_code: str | None = None,
    severity: str | None = None,
) -> dict[str, Any]:
    filters = []
    if viewer.role != "ADMIN":
        filters.append(AnomalyAlert.user_id == viewer.id)
    if status:
        filters.append(AnomalyAlert.status == status.strip().upper())
    if rule_code:
        filters.append(AnomalyAlert.rule_code == rule_code.strip().upper())
    if severity:
        filters.append(AnomalyAlert.severity == severity.strip().upper())

    total = int(db.execute(select(func.count(AnomalyAlert.id)).where(*filters)).scalar_one())
    offset = (page - 1) * page_size
    rows = db.execute(
        select(AnomalyAlert, Transaction.client_txn_id)
        .outerjoin(Transaction, Transaction.id == AnomalyAlert.transaction_id)
        .where(*filters)
        .order_by(AnomalyAlert.created_at.desc())
        .offset(offset)
        .limit(page_size)
    ).all()
    return {
        "items": [serialize_anomaly(alert, client_txn_id=ctxn) for alert, ctxn in rows],
        "total": total,
        "page": page,
        "page_size": page_size,
    }


def update_anomaly_status(
    db: Session,
    *,
    alert_id: uuid.UUID,
    new_status: str,
) -> dict[str, Any]:
    alert = db.execute(select(AnomalyAlert).where(AnomalyAlert.id == alert_id)).scalar_one_or_none()
    if alert is None:
        raise AppError(ErrorCode.RES_001, "Anomaly alert not found.", http_status=404)
    alert.status = new_status
    db.commit()
    db.refresh(alert)
    return serialize_anomaly(alert)


def get_dashboard_summary(db: Session, *, viewer: User) -> dict[str, Any]:
    tx_filter = [] if viewer.role == "ADMIN" else [Transaction.user_id == viewer.id]
    dup_filter = [] if viewer.role == "ADMIN" else [DuplicateAttempt.user_id == viewer.id]
    anom_filter = [] if viewer.role == "ADMIN" else [AnomalyAlert.user_id == viewer.id]

    status_rows = db.execute(
        select(Transaction.status, func.count(Transaction.id))
        .where(*tx_filter)
        .group_by(Transaction.status)
    ).all()
    status_breakdown: dict[str, int] = {
        "RECEIVED": 0,
        "VALIDATED": 0,
        "PROCESSING": 0,
        "COMMITTED": 0,
        "REJECTED": 0,
    }
    for st, cnt in status_rows:
        status_breakdown[st] = int(cnt)

    total = sum(status_breakdown.values())
    committed = status_breakdown["COMMITTED"]
    rejected = status_breakdown["REJECTED"]
    pending = status_breakdown["RECEIVED"] + status_breakdown["VALIDATED"] + status_breakdown["PROCESSING"]

    duplicate_attempts = int(
        db.execute(select(func.count(DuplicateAttempt.id)).where(*dup_filter)).scalar_one()
    )
    open_anomalies = int(
        db.execute(
            select(func.count(AnomalyAlert.id)).where(*anom_filter, AnomalyAlert.status == "OPEN")
        ).scalar_one()
    )

    # Strictly per-currency committed totals (never summed across currencies!).
    currency_rows = db.execute(
        select(
            Transaction.currency,
            func.count(Transaction.id),
            func.coalesce(func.sum(Transaction.amount), Decimal("0")),
        )
        .where(*tx_filter, Transaction.status == "COMMITTED")
        .group_by(Transaction.currency)
        .order_by(Transaction.currency.asc())
    ).all()
    totals_by_currency: list[dict[str, Any]] = [
        {
            "currency": currency,
            "count": int(cnt),
            "committed_amount": format_money(Decimal(total_amt)),
        }
        for currency, cnt, total_amt in currency_rows
    ]

    # Daily volume grouped strictly by (day, currency) for committed transactions.
    day_col = cast(func.timezone("UTC", Transaction.created_at), Date)
    volume_rows = db.execute(
        select(
            day_col.label("day"),
            Transaction.currency,
            func.count(Transaction.id),
            func.coalesce(func.sum(Transaction.amount), Decimal("0")),
        )
        .where(*tx_filter, Transaction.status == "COMMITTED")
        .group_by(day_col, Transaction.currency)
        .order_by(day_col.asc(), Transaction.currency.asc())
    ).all()
    volume_over_time: list[dict[str, Any]] = [
        {
            "date": day.isoformat(),
            "currency": currency,
            "count": int(cnt),
            "amount": format_money(Decimal(amt)),
        }
        for day, currency, cnt, amt in volume_rows
    ]

    return {
        "cards": {
            "total": total,
            "committed": committed,
            "rejected": rejected,
            "duplicate_attempts": duplicate_attempts,
            "pending": pending,
            "open_anomalies": open_anomalies,
        },
        "status_breakdown": status_breakdown,
        "totals_by_currency": totals_by_currency,
        "volume_over_time": volume_over_time,
    }


def list_user_notifications(
    db: Session,
    *,
    user: User,
    page: int,
    page_size: int,
) -> dict[str, Any]:
    """Build student-scoped notifications from existing transactions and duplicate_attempts (no migration)."""
    tx_rows = (
        db.execute(
            select(Transaction)
            .where(Transaction.user_id == user.id)
            .order_by(Transaction.updated_at.desc())
            .limit(100)
        )
        .scalars()
        .all()
    )
    dup_rows = db.execute(
        select(DuplicateAttempt, Transaction.client_txn_id, Transaction.amount, Transaction.currency)
        .join(Transaction, Transaction.id == DuplicateAttempt.transaction_id)
        .where(DuplicateAttempt.user_id == user.id)
        .order_by(DuplicateAttempt.created_at.desc())
        .limit(100)
    ).all()

    items: list[dict[str, Any]] = []
    for tx in tx_rows:
        amt = f"{format_money(tx.amount)} {tx.currency}"
        label = f" ({tx.description})" if tx.description else ""
        if tx.status == "COMMITTED":
            kind = "success"
            title = "Fee payment confirmed"
            message = f"Payment of {amt}{label} succeeded. Reference: {tx.client_txn_id}."
        elif tx.status == "REJECTED":
            kind = "error"
            title = f"Fee payment rejected ({tx.rejection_code})"
            message = (
                f"Payment of {amt}{label} was rejected: {tx.rejection_reason} "
                f"Reference: {tx.client_txn_id}."
            )
        else:
            kind = "pending"
            title = "Fee payment pending"
            message = (
                f"Payment of {amt}{label} is still processing ({tx.status}). "
                f"Reference: {tx.client_txn_id}."
            )
        items.append(
            {
                "id": f"tx-{tx.id}",
                "kind": kind,
                "title": title,
                "message": message,
                "transaction_id": str(tx.id),
                "client_txn_id": tx.client_txn_id,
                "code": tx.rejection_code,
                "created_at": tx.updated_at.isoformat(),
            }
        )

    for dup, client_txn_id, amount, currency in dup_rows:
        amt = f"{format_money(amount)} {currency}"
        if dup.attempt_type == "REPLAY":
            items.append(
                {
                    "id": f"dup-{dup.id}",
                    "kind": "info",
                    "title": "Duplicate retry safely blocked",
                    "message": (
                        f"This payment was already processed ({amt}, reference {client_txn_id}). "
                        "No second payment was recorded."
                    ),
                    "transaction_id": str(dup.transaction_id),
                    "client_txn_id": client_txn_id,
                    "code": "REPLAY",
                    "created_at": dup.created_at.isoformat(),
                }
            )
        else:
            items.append(
                {
                    "id": f"dup-{dup.id}",
                    "kind": "warning",
                    "title": "Payment conflict blocked (ERR_005)",
                    "message": (
                        f"A retry for key '{dup.idempotency_key}' used changed details and was rejected. "
                        f"Your original payment ({client_txn_id}) was unchanged."
                    ),
                    "transaction_id": str(dup.transaction_id),
                    "client_txn_id": client_txn_id,
                    "code": "ERR_005",
                    "created_at": dup.created_at.isoformat(),
                }
            )

    items.sort(key=lambda row: row["created_at"], reverse=True)
    total = len(items)
    start = (page - 1) * page_size
    end = start + page_size
    return {
        "items": items[start:end],
        "total": total,
        "page": page,
        "page_size": page_size,
    }


def list_admin_activity(
    db: Session,
    *,
    limit: int = 30,
) -> dict[str, Any]:
    """Return unified newest-first admin activity across registrations, logins, payments, duplicates, alerts, and ledger."""
    bounded_limit = max(1, min(limit, 100))
    items: list[dict[str, Any]] = []

    user_rows = (
        db.execute(
            select(User)
            .order_by(User.created_at.desc(), User.id.desc())
            .limit(bounded_limit)
        )
        .scalars()
        .all()
    )
    for u in user_rows:
        role_label = "Student" if u.role == "USER" else "Admin"
        items.append(
            {
                "id": f"registration-{u.id}",
                "event_type": "REGISTRATION",
                "title": f"{role_label} registered",
                "detail": f"{u.email} ({role_label} account created)",
                "actor_email": u.email,
                "status": "ACTIVE" if u.is_active else "INACTIVE",
                "transaction_id": None,
                "client_txn_id": None,
                "created_at": u.created_at.isoformat(),
            }
        )

    login_rows = (
        db.execute(
            select(LoginAttempt)
            .order_by(LoginAttempt.created_at.desc(), LoginAttempt.id.desc())
            .limit(bounded_limit)
        )
        .scalars()
        .all()
    )
    for attempt in login_rows:
        ok = bool(attempt.succeeded)
        items.append(
            {
                "id": f"login-{attempt.id}",
                "event_type": "LOGIN_SUCCESS" if ok else "LOGIN_FAILED",
                "title": "Sign-in succeeded" if ok else "Sign-in failed",
                "detail": f"{attempt.email} from {attempt.client_ip}",
                "actor_email": attempt.email,
                "status": "COMMITTED" if ok else "REJECTED",
                "transaction_id": None,
                "client_txn_id": None,
                "created_at": attempt.created_at.isoformat(),
            }
        )

    tx_rows = db.execute(
        select(Transaction, User.email)
        .join(User, User.id == Transaction.user_id)
        .order_by(Transaction.updated_at.desc(), Transaction.id.desc())
        .limit(bounded_limit)
    ).all()
    for tx, email in tx_rows:
        amt = f"{format_money(tx.amount)} {tx.currency}"
        desc = f" — {tx.description}" if tx.description else ""
        reason = f" ({tx.rejection_code})" if tx.rejection_code else ""
        items.append(
            {
                "id": f"payment-{tx.id}",
                "event_type": "PAYMENT",
                "title": f"Fee payment {tx.status.lower()}{reason}",
                "detail": f"{email} · {amt}{desc} · Ref: {tx.client_txn_id}",
                "actor_email": email,
                "status": tx.status,
                "transaction_id": str(tx.id),
                "client_txn_id": tx.client_txn_id,
                "created_at": tx.updated_at.isoformat(),
            }
        )

    dup_rows = db.execute(
        select(DuplicateAttempt, User.email, Transaction.client_txn_id)
        .join(User, User.id == DuplicateAttempt.user_id)
        .join(Transaction, Transaction.id == DuplicateAttempt.transaction_id)
        .order_by(DuplicateAttempt.created_at.desc(), DuplicateAttempt.id.desc())
        .limit(bounded_limit)
    ).all()
    for dup, email, client_txn_id in dup_rows:
        label = "Replay blocked" if dup.attempt_type == "REPLAY" else "Payload conflict (ERR_005)"
        items.append(
            {
                "id": f"duplicate-{dup.id}",
                "event_type": "DUPLICATE",
                "title": label,
                "detail": f"{email} · key '{dup.idempotency_key}' · Ref: {client_txn_id}",
                "actor_email": email,
                "status": dup.attempt_type,
                "transaction_id": str(dup.transaction_id),
                "client_txn_id": client_txn_id,
                "created_at": dup.created_at.isoformat(),
            }
        )

    alert_rows = db.execute(
        select(AnomalyAlert, User.email, Transaction.client_txn_id)
        .join(User, User.id == AnomalyAlert.user_id)
        .outerjoin(Transaction, Transaction.id == AnomalyAlert.transaction_id)
        .order_by(AnomalyAlert.created_at.desc(), AnomalyAlert.id.desc())
        .limit(bounded_limit)
    ).all()
    for alert, email, client_txn_id in alert_rows:
        ref_text = f" · Ref: {client_txn_id}" if client_txn_id else ""
        items.append(
            {
                "id": f"anomaly-{alert.id}",
                "event_type": "ANOMALY",
                "title": f"Alert: {alert.rule_code}",
                "detail": f"{email} · severity {alert.severity} · status {alert.status}{ref_text}",
                "actor_email": email,
                "status": alert.severity,
                "transaction_id": str(alert.transaction_id) if alert.transaction_id else None,
                "client_txn_id": client_txn_id,
                "created_at": alert.created_at.isoformat(),
            }
        )

    ledger_rows = db.execute(
        select(LedgerEvent, Transaction.client_txn_id, User.email)
        .join(Transaction, Transaction.id == LedgerEvent.transaction_id)
        .join(User, User.id == Transaction.user_id)
        .order_by(LedgerEvent.created_at.desc(), LedgerEvent.event_id.desc())
        .limit(bounded_limit)
    ).all()
    for ev, client_txn_id, email in ledger_rows:
        prev = ev.previous_state or "START"
        reason = f" ({ev.reason_code})" if ev.reason_code else ""
        items.append(
            {
                "id": f"ledger-{ev.event_id}",
                "event_type": "LEDGER_EVENT",
                "title": f"Ledger seq #{ev.sequence_no}: {prev} → {ev.new_state}",
                "detail": f"{email} · Ref: {client_txn_id}{reason}",
                "actor_email": email,
                "status": ev.new_state,
                "transaction_id": str(ev.transaction_id),
                "client_txn_id": client_txn_id,
                "created_at": ev.created_at.isoformat(),
            }
        )

    items.sort(key=lambda row: row["created_at"], reverse=True)
    trimmed = items[:bounded_limit]
    return {
        "items": trimmed,
        "count": len(trimmed),
        "generated_at": datetime.now(timezone.utc).isoformat(),
    }
