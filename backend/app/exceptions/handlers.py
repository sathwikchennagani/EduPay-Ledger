"""FastAPI exception handlers enforcing the standard JSON response envelope."""

import logging
import uuid
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy.exc import OperationalError
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.exceptions.codes import AppError, ErrorCode
from app.schemas.envelope import error_response

logger = logging.getLogger(__name__)


def get_request_id(request: Request) -> str:
    req_id = getattr(request.state, "request_id", None)
    if not req_id:
        req_id = str(uuid.uuid4())
        request.state.request_id = req_id
    return req_id


def _map_validation_error(exc: RequestValidationError) -> tuple[ErrorCode, str, list[dict[str, Any]]]:
    errors = exc.errors()
    cleaned: list[dict[str, Any]] = []
    has_missing = False
    for err in errors:
        err_type = err.get("type", "")
        if err_type == "missing":
            has_missing = True
        cleaned.append(
            {
                "loc": [str(part) for part in err.get("loc", ())],
                "msg": err.get("msg", "Invalid value"),
                "type": err_type,
            }
        )
    if has_missing and all(e.get("type") == "missing" for e in errors):
        return ErrorCode.ERR_001, "Required field or header is missing.", cleaned
    return ErrorCode.ERR_002, "Request contains malformed fields or JSON.", cleaned


def register_exception_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def app_error_handler(request: Request, exc: AppError) -> JSONResponse:
        request_id = get_request_id(request)
        return JSONResponse(
            status_code=exc.http_status,
            content=error_response(exc.code.value, exc.message, request_id, exc.details),
            headers={"X-Request-ID": request_id},
        )

    @app.exception_handler(RequestValidationError)
    async def validation_error_handler(request: Request, exc: RequestValidationError) -> JSONResponse:
        request_id = get_request_id(request)
        code, message, details = _map_validation_error(exc)
        return JSONResponse(
            status_code=400,
            content=error_response(code.value, message, request_id, details),
            headers={"X-Request-ID": request_id},
        )

    @app.exception_handler(StarletteHTTPException)
    async def http_exception_handler(request: Request, exc: StarletteHTTPException) -> JSONResponse:
        request_id = get_request_id(request)
        code = ErrorCode.RES_001 if exc.status_code == 404 else ErrorCode.ERR_002
        if exc.status_code == 401:
            code = ErrorCode.AUTH_001
        elif exc.status_code == 403:
            code = ErrorCode.PERM_001
        elif exc.status_code == 429:
            code = ErrorCode.AUTH_005
        message = str(exc.detail) if exc.detail else "Request failed."
        return JSONResponse(
            status_code=exc.status_code,
            content=error_response(code.value, message, request_id),
            headers={"X-Request-ID": request_id},
        )

    @app.exception_handler(OperationalError)
    async def db_operational_error_handler(request: Request, exc: OperationalError) -> JSONResponse:
        request_id = get_request_id(request)
        logger.error("Database operational error [request_id=%s]: %s", request_id, exc.__class__.__name__)
        return JSONResponse(
            status_code=503,
            content=error_response(
                ErrorCode.SYS_002.value,
                "Database is temporarily unavailable.",
                request_id,
            ),
            headers={"X-Request-ID": request_id},
        )

    @app.exception_handler(Exception)
    async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
        request_id = get_request_id(request)
        logger.exception("Unhandled error [request_id=%s]", request_id)
        return JSONResponse(
            status_code=500,
            content=error_response(
                ErrorCode.SYS_001.value,
                "An unexpected internal error occurred.",
                request_id,
            ),
            headers={"X-Request-ID": request_id},
        )
