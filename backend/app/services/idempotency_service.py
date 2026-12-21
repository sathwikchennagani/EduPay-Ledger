"""Canonical request hashing and idempotency-key helpers."""

import hashlib
import json
from decimal import Decimal
from typing import Any

from app.services.validation_service import ParsedTransactionRequest


def normalize_decimal_for_hash(amount: Decimal) -> str:
    """Normalize equivalent amounts (10, 10.0, 10.00) without rounding or scientific notation."""
    if amount == 0:
        return "0"
    return format(amount.normalize(), "f")


def compute_request_hash(req: ParsedTransactionRequest) -> str:
    """SHA-256 over canonical JSON of all request body fields."""
    canonical: dict[str, Any] = {
        "amount": normalize_decimal_for_hash(req.amount),
        "client_txn_id": req.client_txn_id,
        "currency": req.currency.upper(),
        "description": req.description,
        "simulation_mode": req.simulation_mode,
        "user_id": str(req.user_id),
    }
    encoded = json.dumps(canonical, sort_keys=True, separators=(",", ":"), ensure_ascii=True).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()
