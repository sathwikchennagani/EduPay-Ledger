"""Canonical error and business rejection codes."""

from enum import Enum
from typing import Any


class ErrorCode(str, Enum):
    # Structural errors (no transaction created, idempotency key NOT consumed)
    ERR_001 = "ERR_001"  # Required field or header missing
    ERR_002 = "ERR_002"  # Malformed value or JSON (NaN, Infinity, unknown field, excess digits)
    ERR_003 = "ERR_003"  # Invalid client_txn_id format
    ERR_004 = "ERR_004"  # user_id does not match authenticated user (403)
    ERR_005 = "ERR_005"  # Idempotency key reused with different payload (409)
    ERR_006 = "ERR_006"  # client_txn_id already used under another key (409)

    # Business rejections (saved as REJECTED, bound to idempotency key, HTTP 422)
    ERR_007 = "ERR_007"  # Amount not positive
    ERR_008 = "ERR_008"  # More than 2 decimal places
    ERR_009 = "ERR_009"  # Unsupported currency
    ERR_010 = "ERR_010"  # Amount above currency limit
    ERR_011 = "ERR_011"  # Simulated processing failure

    # Authentication, authorization, resource, and system errors
    AUTH_001 = "AUTH_001"  # Missing or invalid token
    AUTH_002 = "AUTH_002"  # Expired token
    AUTH_003 = "AUTH_003"  # Invalid credentials
    AUTH_004 = "AUTH_004"  # Account inactive
    AUTH_005 = "AUTH_005"  # Login rate limit exceeded
    PERM_001 = "PERM_001"  # Insufficient role/permissions
    RES_001 = "RES_001"  # Resource not found (or owned by another user)
    RES_002 = "RES_002"  # Email already registered
    SYS_001 = "SYS_001"  # Unexpected internal server error
    SYS_002 = "SYS_002"  # Database/service unavailable


class AppError(Exception):
    """Structured domain/API error rendered in the standard response envelope."""

    def __init__(
        self,
        code: ErrorCode,
        message: str,
        http_status: int = 400,
        details: dict[str, Any] | list[Any] | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.http_status = http_status
        self.details = details
