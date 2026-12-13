# ruff: noqa: INP001, S101 -- Standalone script tests.
import base64
import sys
import warnings
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
import writer_password

# PostgreSQL 16 stored this verifier for ALTER ROLE ... PASSWORD 'known-test-password'.
POSTGRES_VERIFIER = (
    "SCRAM-SHA-256$4096:HAAzgeGnX16AP+YBELUS4A==$"
    "8HVPV0R9ADNLj5efmBDrpehVHJb2NA6Vme7dOM4Y5x4=:1OxCZSuUcc7wfIe75csAm0PX4ObSIttQkbJURoNlvUw="
)


def test_verifier_matches_postgres():
    salt = base64.b64decode(POSTGRES_VERIFIER.split("$")[1].split(":")[1])
    assert writer_password.scram_verifier("known-test-password", salt) == POSTGRES_VERIFIER


def run_main(monkeypatch, *entries):
    typed = iter(entries)
    monkeypatch.setattr(writer_password.getpass, "getpass", lambda _prompt: next(typed))
    writer_password.main()


def test_output_never_holds_the_password(capsys, monkeypatch):
    password = "typed-secret_" * 3
    run_main(monkeypatch, password, password)
    output = capsys.readouterr()
    assert "SCRAM-SHA-256$4096:" in output.out
    assert password not in output.out + output.err


@pytest.mark.parametrize(
    "entries",
    [("too-short",), ("needs@escaping" * 3,), ("a" * 32, "b" * 32)],
)
def test_bad_entry_prints_no_sql(capsys, monkeypatch, entries):
    with pytest.raises(SystemExit) as stopped:
        run_main(monkeypatch, *entries)
    assert entries[0] not in str(stopped.value)
    assert capsys.readouterr().out == ""


def test_echoing_terminal_aborts_before_reading(capsys, monkeypatch):
    def echoing(_prompt):
        warnings.warn("echo on", writer_password.getpass.GetPassWarning, stacklevel=2)
        return "a" * 32

    monkeypatch.setattr(writer_password.getpass, "getpass", echoing)
    with pytest.raises(SystemExit):
        writer_password.main()
    assert capsys.readouterr().out == ""
