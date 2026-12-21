"""CLI script to verify all per-transaction SHA-256 ledger hash chains.

Usage (from `backend/`):
    python -m scripts.verify_ledger
Exit code 0 if every chain is intact; 1 if any tampering or mismatch is detected.
"""

import json
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.config import get_settings  # noqa: E402
from app.core.database import build_engine, create_session_factory  # noqa: E402
from app.services.ledger_service import verify_ledger  # noqa: E402


def main() -> int:
    settings = get_settings()
    engine = build_engine(settings.database_url, pool_size=1, max_overflow=0)
    try:
        with create_session_factory(engine)() as db:
            report = verify_ledger(db)
    finally:
        engine.dispose()

    print(json.dumps(report, indent=2, sort_keys=True))
    return 0 if report["valid"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
