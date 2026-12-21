"""Two-transaction idempotent submission and state-machine processing service."""

import uuid
from dataclasses import dataclass
from typing import Any

from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.adapters.dispatcher import InlineTransactionDispatcher, TransactionDispatcher
from app.core.config import Settings
from app.exceptions.codes import AppError, ErrorCode
from app.models.duplicate import DuplicateAttempt
from app.models.idempotency import IdempotencyKey
from app.models.transaction import Transaction
from app.schemas.envelope import error_response, success_response
from app.services.idempotency_service import compute_request_hash
from app.services.ledger_service import (
    TERMINAL_STATES,
    create_received_transaction,
    transition_transaction,
    utc_now,
)
from app.services.validation_service import (
    ParsedTransactionRequest,
    format_money,
    validate_business_rules,
)


@dataclass(frozen=True)
class AcceptResult:
    transaction_id: uuid.UUID
    is_replay: bool
    stored_response: tuple[int, dict[str, Any]] | None
    idempotency_key: str
    user_id: uuid.UUID
    request_hash: str


def serialize_transaction(tx: Transaction) -> dict[str, Any]:
    return {
        "id": str(tx.id),
        "user_id": str(tx.user_id),
        "client_txn_id": tx.client_txn_id,
        "amount": format_money(tx.amount),
        "currency": tx.currency,
        "description": tx.description,
        "simulation_mode": tx.simulation_mode,
        "status": tx.status,
        "rejection_code": tx.rejection_code,
        "rejection_reason": tx.rejection_reason,
        "last_event_hash": tx.last_event_hash,
        "event_count": tx.event_count,
        "created_at": tx.created_at.isoformat(),
        "updated_at": tx.updated_at.isoformat(),
    }


def _is_client_txn_conflict(exc: IntegrityError) -> bool:
    orig = str(exc.orig) if exc.orig is not None else str(exc)
    return "uq_transactions_user_client_txn" in orig


def accept_transaction(
    db: Session,
    parsed: ParsedTransactionRequest,
) -> AcceptResult:
    """Database transaction 1: atomically claim idempotency key and accept transaction in RECEIVED.

    Concurrency is guaranteed strictly by PostgreSQL's unique index on (user_id, idempotency_key)
    via INSERT ... ON CONFLICT DO NOTHING RETURNING, never check-then-insert or in-memory locks.
    """
    request_hash = compute_request_hash(parsed)

    claim_stmt = (
        pg_insert(IdempotencyKey)
        .values(
            id=uuid.uuid4(),
            user_id=parsed.user_id,
            idempotency_key=parsed.idempotency_key,
            request_hash=request_hash,
            transaction_id=None,
        )
        .on_conflict_do_nothing(index_elements=["user_id", "idempotency_key"])
        .returning(IdempotencyKey.id)
    )
    claimed_key_id = db.execute(claim_stmt).scalar_one_or_none()

    if claimed_key_id is not None:
        try:
            tx, _ = create_received_transaction(
                db,
                user_id=parsed.user_id,
                client_txn_id=parsed.client_txn_id,
                amount=parsed.amount,
                currency=parsed.currency,
                description=parsed.description,
                simulation_mode=parsed.simulation_mode,
                reason_code="ACCEPTED",
                event_metadata={
                    "client_txn_id": parsed.client_txn_id,
                    "currency": parsed.currency,
                    "amount": format_money(parsed.amount),
                    "simulation_mode": parsed.simulation_mode,
                },
            )
            db.execute(
                update(IdempotencyKey)
                .where(IdempotencyKey.id == claimed_key_id)
                .values(transaction_id=tx.id)
            )
            db.commit()
        except IntegrityError as exc:
            db.rollback()
            if _is_client_txn_conflict(exc):
                raise AppError(
                    code=ErrorCode.ERR_006,
                    message="client_txn_id has already been used under another idempotency key.",
                    http_status=409,
                    details={"client_txn_id": parsed.client_txn_id},
                ) from exc
            raise
        except Exception:
            db.rollback()
            raise

        return AcceptResult(
            transaction_id=tx.id,
            is_replay=False,
            stored_response=None,
            idempotency_key=parsed.idempotency_key,
            user_id=parsed.user_id,
            request_hash=request_hash,
        )

    # Key already exists: read committed record in a fresh statement under READ COMMITTED.
    existing = db.execute(
        select(IdempotencyKey)
        .where(
            IdempotencyKey.user_id == parsed.user_id,
            IdempotencyKey.idempotency_key == parsed.idempotency_key,
        )
        .execution_options(populate_existing=True)
    ).scalar_one_or_none()

    if existing is None or existing.transaction_id is None:
        # Should not happen under READ COMMITTED with our deferred trigger; treat defensively as conflict/retryable.
        db.rollback()
        raise AppError(
            code=ErrorCode.SYS_001,
            message="Concurrent idempotency state could not be resolved; please retry.",
            http_status=503,
        )

    if existing.request_hash != request_hash:
        conflict_attempt = DuplicateAttempt(
            id=uuid.uuid4(),
            user_id=parsed.user_id,
            idempotency_key=parsed.idempotency_key,
            transaction_id=existing.transaction_id,
            attempt_type="PAYLOAD_CONFLICT",
            request_hash=request_hash,
        )
        db.add(conflict_attempt)
        db.commit()
        raise AppError(
            code=ErrorCode.ERR_005,
            message="Idempotency key has already been used with a different payload.",
            http_status=409,
            details={"idempotency_key": parsed.idempotency_key},
        )

    replay_attempt = DuplicateAttempt(
        id=uuid.uuid4(),
        user_id=parsed.user_id,
        idempotency_key=parsed.idempotency_key,
        transaction_id=existing.transaction_id,
        attempt_type="REPLAY",
        request_hash=request_hash,
    )
    db.add(replay_attempt)
    db.commit()

    stored: tuple[int, dict[str, Any]] | None = None
    if existing.response_status is not None and existing.response_body is not None:
        stored = (existing.response_status, existing.response_body)

    return AcceptResult(
        transaction_id=existing.transaction_id,
        is_replay=True,
        stored_response=stored,
        idempotency_key=parsed.idempotency_key,
        user_id=parsed.user_id,
        request_hash=request_hash,
    )


def _store_terminal_response(
    db: Session,
    idem: IdempotencyKey,
    *,
    status_code: int,
    body: dict[str, Any],
) -> None:
    idem.response_status = status_code
    idem.response_body = body
    idem.completed_at = utc_now()
    db.flush()


def process_transaction(
    db: Session,
    transaction_id: uuid.UUID,
    *,
    settings: Settings,
    is_admin_release: bool = False,
    request_id: str,
    raw_amount: str | None = None,
) -> tuple[int, dict[str, Any], bool]:
    """Database transaction 2: lock transaction row FOR UPDATE and drive it to completion.

    Idempotent & crash-recoverable: safe to call repeatedly or concurrently across workers.
    Returns (http_status, response_envelope, was_already_terminal).
    """
    tx = (
        db.execute(
            select(Transaction)
            .where(Transaction.id == transaction_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        .scalar_one_or_none()
    )
    if tx is None:
        db.rollback()
        raise AppError(ErrorCode.RES_001, "Transaction not found.", http_status=404)

    idem = (
        db.execute(
            select(IdempotencyKey)
            .where(IdempotencyKey.transaction_id == transaction_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        .scalar_one()
    )

    if tx.status in TERMINAL_STATES:
        status_code = idem.response_status or (201 if tx.status == "COMMITTED" else 422)
        body = idem.response_body
        db.commit()
        if body is None:
            # Defensive fallback (never expected since response is stored atomically on completion).
            body = success_response(serialize_transaction(tx), request_id)
        return status_code, body, True

    if tx.simulation_mode == "HOLD" and not is_admin_release:
        data = serialize_transaction(tx)
        data["held"] = True
        body = success_response(data, request_id)
        db.commit()
        return 202, body, False

    try:
        rule_error = validate_business_rules(
            amount=tx.amount,
            raw_amount=raw_amount,
            currency=tx.currency,
            settings=settings,
        )
        if rule_error is not None:
            code, reason = rule_error
            transition_transaction(
                db,
                tx,
                new_state="REJECTED",
                reason_code=code.value,
                rejection_reason=reason,
                event_metadata={"stage": "business_validation", "code": code.value},
            )
            body = error_response(
                code.value,
                reason,
                request_id,
                details={"transaction": serialize_transaction(tx)},
            )
            _store_terminal_response(db, idem, status_code=422, body=body)
            db.commit()
            return 422, body, False

        transition_transaction(
            db,
            tx,
            new_state="VALIDATED",
            reason_code="VALID",
            event_metadata={"stage": "business_validation"},
        )
        transition_transaction(
            db,
            tx,
            new_state="PROCESSING",
            reason_code="DISPATCHED",
            event_metadata={"simulation_mode": tx.simulation_mode, "admin_release": is_admin_release},
        )

        if tx.simulation_mode == "PROCESSING_FAILURE":
            reason = "Simulated processing failure."
            transition_transaction(
                db,
                tx,
                new_state="REJECTED",
                reason_code=ErrorCode.ERR_011.value,
                rejection_reason=reason,
                event_metadata={"stage": "processing", "code": ErrorCode.ERR_011.value},
            )
            body = error_response(
                ErrorCode.ERR_011.value,
                reason,
                request_id,
                details={"transaction": serialize_transaction(tx)},
            )
            _store_terminal_response(db, idem, status_code=422, body=body)
            db.commit()
            return 422, body, False

        transition_transaction(
            db,
            tx,
            new_state="COMMITTED",
            reason_code="COMMITTED",
            event_metadata={"stage": "processing", "admin_release": is_admin_release},
        )
        body = success_response(serialize_transaction(tx), request_id)
        _store_terminal_response(db, idem, status_code=201, body=body)
        db.commit()
        return 201, body, False
    except Exception:
        db.rollback()
        raise


def submit_transaction(
    db: Session,
    *,
    parsed: ParsedTransactionRequest,
    settings: Settings,
    request_id: str,
    dispatcher: TransactionDispatcher | None = None,
) -> tuple[int, dict[str, Any], bool]:
    """Orchestrate DB transaction 1 (accept) and DB transaction 2 (process via dispatcher)."""
    accept = accept_transaction(db, parsed)
    if accept.stored_response is not None:
        status_code, body = accept.stored_response
        return status_code, body, True

    active_dispatcher = dispatcher or InlineTransactionDispatcher()
    status_code, body, was_already_terminal = active_dispatcher.dispatch(
        db,
        accept.transaction_id,
        settings=settings,
        is_admin_release=False,
        request_id=request_id,
        raw_amount=parsed.raw_amount,
    )
    # For HOLD (202), replay reflects whether DB Txn 1 saw an existing key.
    # For terminal results (201/422), replay reflects whether DB Txn 2 saw an already-terminal row:
    # if a retry beats the initial acceptor between DB Txn 1 and DB Txn 2, exactly one request
    # (the one that actually committed the transition) is non-replayed and all others are replayed.
    is_replayed = accept.is_replay if status_code == 202 else was_already_terminal
    return status_code, body, is_replayed
