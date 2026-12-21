"""Unit tests for interactive prompting in scripts.create_admin."""

import builtins
import getpass

import pytest

from scripts.create_admin import _prompt_credentials


def test_prompt_credentials_reads_email_and_password_interactively(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("ADMIN_PASSWORD", raising=False)
    monkeypatch.setattr(builtins, "input", lambda _prompt: "  admin@college.edu  ")
    answers = iter(["StrongAdmin!123", "StrongAdmin!123"])
    monkeypatch.setattr(getpass, "getpass", lambda _prompt: next(answers))

    email, password = _prompt_credentials(None)
    assert email == "admin@college.edu"
    assert password == "StrongAdmin!123"


def test_prompt_credentials_rejects_blank_email_and_mismatched_passwords(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv("ADMIN_PASSWORD", raising=False)
    monkeypatch.setattr(builtins, "input", lambda _prompt: "   ")
    with pytest.raises(ValueError, match="email"):
        _prompt_credentials(None)

    answers = iter(["StrongAdmin!123", "DifferentPass!456"])
    monkeypatch.setattr(getpass, "getpass", lambda _prompt: next(answers))
    with pytest.raises(ValueError, match="match"):
        _prompt_credentials("admin@college.edu")
