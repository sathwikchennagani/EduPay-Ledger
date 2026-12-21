"""CLI script to provision an ADMIN account safely (public registration always creates USER).

Usage (from `backend/`):
    python -m scripts.create_admin --email admin@example.com
Password is read from ADMIN_PASSWORD env var or interactively via getpass (never echoed).
"""

import argparse
import getpass
import os
import sys
import uuid
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from sqlalchemy import select  # noqa: E402
from sqlalchemy.orm import Session  # noqa: E402

from app.core.config import get_settings  # noqa: E402
from app.core.database import build_engine, create_session_factory  # noqa: E402
from app.core.security import hash_password  # noqa: E402
from app.models.user import User  # noqa: E402


def create_admin_user(db: Session, *, email: str, password: str) -> User:
    norm_email = email.strip().lower()
    if "@" not in norm_email or "." not in norm_email.split("@")[-1]:
        raise ValueError("Invalid email address.")
    if len(password) < 8:
        raise ValueError("Admin password must be at least 8 characters long.")

    existing = db.execute(select(User).where(User.email == norm_email)).scalar_one_or_none()
    if existing is not None:
        raise ValueError(f"User with email {norm_email!r} already exists.")

    admin = User(
        id=uuid.uuid4(),
        email=norm_email,
        password_hash=hash_password(password),
        role="ADMIN",
        is_active=True,
    )
    db.add(admin)
    db.commit()
    db.refresh(admin)
    return admin


def main() -> int:
    parser = argparse.ArgumentParser(description="Create an ADMIN user for the transaction simulator.")
    parser.add_argument("--email", required=True, help="Admin email address (stored lowercased).")
    args = parser.parse_args()

    password = os.environ.get("ADMIN_PASSWORD")
    if not password:
        password = getpass.getpass("Admin password (min 8 chars): ")
        confirm = getpass.getpass("Confirm admin password: ")
        if password != confirm:
            print("Error: passwords do not match.", file=sys.stderr)
            return 1

    settings = get_settings()
    engine = build_engine(settings.database_url, pool_size=1, max_overflow=0)
    try:
        with create_session_factory(engine)() as db:
            admin = create_admin_user(db, email=args.email, password=password)
            print(f"Created ADMIN user id={admin.id} email={admin.email}")
    except ValueError as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1
    finally:
        engine.dispose()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
