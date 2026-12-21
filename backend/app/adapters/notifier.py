"""Notifier interface with a local logging implementation.

Future AWS readiness (documented in docs/aws.md):
    SNS can implement Notifier without modifying anomaly detection logic.
"""

import logging
from abc import ABC, abstractmethod
from typing import Any

logger = logging.getLogger("ledger.notifier")


class Notifier(ABC):
    @abstractmethod
    def notify(self, *, rule_code: str, severity: str, user_id: str, details: dict[str, Any]) -> None:
        """Emit an anomaly alert notification."""


class LoggingNotifier(Notifier):
    """Local-only notifier that logs structured alert details without secrets."""

    def notify(self, *, rule_code: str, severity: str, user_id: str, details: dict[str, Any]) -> None:
        logger.warning(
            "ANOMALY_ALERT rule=%s severity=%s user_id=%s details=%s",
            rule_code,
            severity,
            user_id,
            details,
        )
