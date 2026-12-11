# ruff: noqa: INP001, S101 -- Standalone script tests.
import base64
import sys
from pathlib import Path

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


def test_output_sql_never_holds_the_password(capsys, monkeypatch):
    monkeypatch.setattr(writer_password.secrets, "token_urlsafe", lambda _n: "plain-secret")
    writer_password.main()
    sql, password = capsys.readouterr().out.split("Put this password", 1)
    assert "plain-secret" not in sql
    assert "SCRAM-SHA-256$4096:" in sql
    assert password.strip().endswith("plain-secret")
