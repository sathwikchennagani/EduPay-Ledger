"""Structural (HTTP 400/403) and business-rule (HTTP 422) transaction validation.

Structural errors never create a transaction and never consume the idempotency key.
Business rejections are persisted as REJECTED transactions bound to the idempotency key.
"""

import json
import re
import uuid
from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal, InvalidOperation
from typing import Any

from app.core.config import Settings
from app.exceptions.codes import AppError, ErrorCode

_IDEM_KEY_RE = re.compile(r"^[A-Za-z0-9._:-]{8,128}$")
_CLIENT_TXN_ID_RE = re.compile(r"^TXN-(\d{8})-([A-Z0-9]{8})$")
_DECIMAL_STR_RE = re.compile(r"^-?\d+(?:\.\d+)?$")
_CURRENCY_CODE_RE = re.compile(r"^[A-Za-z]{3}$")

_ALLOWED_FIELDS = frozenset(
    {"client_txn_id", "user_id", "amount", "currency", "description", "simulation_mode"}
)
_REQUIRED_FIELDS = frozenset({"client_txn_id", "user_id", "amount", "currency", "simulation_mode"})
_ALLOWED_SIMULATION_MODES = frozenset({"SUCCESS", "PROCESSING_FAILURE", "HOLD"})


@dataclass(frozen=True)
class ParsedTransactionRequest:
    idempotency_key: str
    client_txn_id: str
    user_id: uuid.UUID
    amount: Decimal
    raw_amount: str
    amount_fractional_digits: int
    currency: str  # uppercased 3-char string (may still be unsupported -> ERR_009)
    description: str | None
    simulation_mode: str


def _reject_json_constant(token: str) -> Any:
    raise AppError(
        ErrorCode.ERR_002,
        f"Invalid JSON numeric constant: {token}.",
        http_status=400,
    )


def parse_raw_json_object(raw_body: bytes) -> dict[str, Any]:
    """Parse raw JSON strictly, rejecting NaN/Infinity and non-object payloads as ERR_002."""
    if not raw_body or not raw_body.strip():
        raise AppError(ErrorCode.ERR_001, "Request body is required.", http_status=400)
    try:
        parsed = json.loads(raw_body.decode("utf-8"), parse_constant=_reject_json_constant)
    except AppError:
        raise
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise AppError(ErrorCode.ERR_002, "Malformed JSON request body.", http_status=400) from exc

    if not isinstance(parsed, dict):
        raise AppError(ErrorCode.ERR_002, "Request body must be a JSON object.", http_status=400)
    return parsed


def validate_idempotency_key(header_value: str | None) -> str:
    if header_value is None or not header_value.strip():
        raise AppError(ErrorCode.ERR_001, "Idempotency-Key header is required.", http_status=400)
    key = header_value.strip()
    if not _IDEM_KEY_RE.match(key):
        raise AppError(
            ErrorCode.ERR_002,
            "Idempotency-Key must be 8 to 128 safe characters (A-Z, a-z, 0-9, '.', '_', ':', '-').",
            http_status=400,
        )
    return key


def _parse_amount_string(value: Any) -> tuple[Decimal, str, int]:
    if not isinstance(value, str):
        raise AppError(
            ErrorCode.ERR_002,
            "amount must be provided as a decimal string (JSON numbers are rejected).",
            http_status=400,
        )
    if not _DECIMAL_STR_RE.match(value):
        raise AppError(
            ErrorCode.ERR_002,
            "amount must be a plain decimal string without whitespace, commas, or exponents.",
            http_status=400,
        )
    unsigned = value.lstrip("-")
    if "." in unsigned:
        int_part, frac_part = unsigned.split(".", 1)
    else:
        int_part, frac_part = unsigned, ""

    # PostgreSQL column is NUMERIC(20,6): at most 14 integer digits and 6 fractional digits.
    int_digits = int_part.lstrip("0")
    if len(int_digits) > 14 or len(frac_part) > 6:
        raise AppError(
            ErrorCode.ERR_002,
            "amount exceeds NUMERIC(20,6) precision (max 14 integer digits and 6 decimal places).",
            http_status=400,
        )
    try:
        dec = Decimal(value)
    except InvalidOperation as exc:
        raise AppError(ErrorCode.ERR_002, "Malformed decimal amount.", http_status=400) from exc

    if not dec.is_finite():
        raise AppError(ErrorCode.ERR_002, "amount must be a finite decimal.", http_status=400)
    return dec, value, len(frac_part)


def validate_structural_request(
    *,
    idempotency_key_header: str | None,
    payload: dict[str, Any],
    authenticated_user_id: uuid.UUID,
) -> ParsedTransactionRequest:
    """Validate header, schema structure, unknown fields, formats, and user_id ownership."""
    idem_key = validate_idempotency_key(idempotency_key_header)

    unknown = sorted(set(payload.keys()) - _ALLOWED_FIELDS)
    if unknown:
        raise AppError(
            ErrorCode.ERR_002,
            "Request contains unknown fields.",
            http_status=400,
            details={"unknown_fields": unknown},
        )

    missing = sorted(f for f in _REQUIRED_FIELDS if f not in payload or payload[f] is None)
    if missing:
        raise AppError(
            ErrorCode.ERR_001,
            "Required field(s) missing.",
            http_status=400,
            details={"missing_fields": missing},
        )

    client_txn_id = payload["client_txn_id"]
    if not isinstance(client_txn_id, str):
        raise AppError(ErrorCode.ERR_003, "client_txn_id must be a string.", http_status=400)
    match = _CLIENT_TXN_ID_RE.match(client_txn_id)
    if not match:
        raise AppError(
            ErrorCode.ERR_003,
            "client_txn_id must match TXN-YYYYMMDD-XXXXXXXX (uppercase alphanumeric suffix).",
            http_status=400,
        )
    try:
        datetime.strptime(match.group(1), "%Y%m%d")
    except ValueError as exc:
        raise AppError(
            ErrorCode.ERR_003,
            "client_txn_id contains an invalid calendar date.",
            http_status=400,
        ) from exc

    raw_user_id = payload["user_id"]
    if not isinstance(raw_user_id, str):
        raise AppError(ErrorCode.ERR_002, "user_id must be a UUID string.", http_status=400)
    try:
        body_user_id = uuid.UUID(raw_user_id)
    except ValueError as exc:
        raise AppError(ErrorCode.ERR_002, "user_id is not a valid UUID.", http_status=400) from exc

    # Never trust body user_id as identity; even ADMIN must submit with their own subject.
    if body_user_id != authenticated_user_id:
        raise AppError(
            ErrorCode.ERR_004,
            "user_id does not match the authenticated user.",
            http_status=403,
        )

    amount, raw_amount, frac_digits = _parse_amount_string(payload["amount"])

    raw_currency = payload["currency"]
    if not isinstance(raw_currency, str) or not _CURRENCY_CODE_RE.match(raw_currency.strip()):
        raise AppError(
            ErrorCode.ERR_002,
            "currency must be a 3-letter alphabetic code.",
            http_status=400,
        )
    currency = raw_currency.strip().upper()

    description = payload.get("description", None)
    if description is not None:
        if not isinstance(description, str) or len(description) > 500:
            raise AppError(
                ErrorCode.ERR_002,
                "description must be a string up to 500 characters or null.",
                http_status=400,
            )

    simulation_mode = payload["simulation_mode"]
    if not isinstance(simulation_mode, str) or simulation_mode not in _ALLOWED_SIMULATION_MODES:
        raise AppError(
            ErrorCode.ERR_002,
            "simulation_mode must be one of SUCCESS, PROCESSING_FAILURE, or HOLD.",
            http_status=400,
        )

    return ParsedTransactionRequest(
        idempotency_key=idem_key,
        client_txn_id=client_txn_id,
        user_id=body_user_id,
        amount=amount,
        raw_amount=raw_amount,
        amount_fractional_digits=frac_digits,
        currency=currency,
        description=description,
        simulation_mode=simulation_mode,
    )


def validate_business_rules(
    *,
    amount: Decimal,
    raw_amount: str | None = None,
    currency: str,
    settings: Settings,
) -> tuple[ErrorCode, str] | None:
    """Return (ErrorCode, reason) for the first violated business rule, or None if valid."""
    if amount <= Decimal("0"):
        return ErrorCode.ERR_007, "Amount must be greater than zero."

    if raw_amount is not None:
        frac_digits = len(raw_amount.split(".", 1)[1]) if "." in raw_amount else 0
    else:
        # Fallback when re-validating a held transaction loaded from PostgreSQL NUMERIC(20,6).
        stripped = format(amount.normalize(), "f")
        frac_digits = len(stripped.split(".", 1)[1]) if "." in stripped else 0
    if frac_digits > 2:
        return ErrorCode.ERR_008, "Amount must not have more than 2 decimal places."

    limit = settings.currency_limits.get(currency)
    if limit is None:
        return ErrorCode.ERR_009, f"Unsupported currency: {currency}."

    if amount > limit:
        return ErrorCode.ERR_010, f"Amount exceeds the configured {currency} limit of {format_money(limit)}."

    return None


def format_money(amount: Decimal) -> str:
    """Format Decimal as a lossless JSON string with at least 2 decimal places (no floats)."""
    if amount == 0:
        return "0.00"
    plain = format(amount.normalize(), "f")
    if "." not in plain:
        return f"{plain}.00"
    whole, frac = plain.split(".", 1)
    if len(frac) < 2:
        frac = frac.ljust(2, "0")
    return f"{whole}.{frac}"
