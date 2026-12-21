# ruff: noqa: INP001, PT009 -- Standard-library unittest; no test package required.
"""Check each private-detail rule in `.gitleaks.toml` against synthetic values.

The values are built from pieces so this file never holds a string the rules
would flag. CI sets STOCK_VISION_REQUIRE_GITLEAKS=1, so a missing binary fails
there instead of skipping.
"""

import json
import os
import subprocess
import sys
import tempfile
import tomllib
import unittest
from pathlib import Path
from runpy import run_path

ROOT = Path(__file__).resolve().parents[2]
runner = run_path(str(ROOT / "scripts/gitleaks.py"))
REQUIRED = os.environ.get("STOCK_VISION_REQUIRE_GITLEAKS") == "1"
RULE_IDS = {
    "sv-supabase-project-ref",
    "sv-hostless-token",
    "sv-hostless-project-id",
    "sv-database-url-with-password",
    "sv-writer-password",
    "sv-password-in-sql",
    "sv-scram-verifier",
    "sv-provider-secret-key",
    "sv-supabase-secret-key",
    "sv-owner-user-id",
    "sv-sp500-changes-value",
    "sv-ticker-list",
    "sv-private-data-file",
    "sv-reference-sql",
}
LETTERS = "qwertyuiopasdfghjklz"  # 20 distinct lowercase letters: a made-up project ref
UUID = "12345678-aaaa-4bbb-8ccc-1234567890ab"
HEX24 = "0123456789abcdef01234567"
SCRAM = "SCRAM-" + "SHA-256" + "$4096:" + "A1b2C3d4E5f6$G7h8I9j0K1l2M3n4O5p6:Q7r8S9t0U1v2W3x4Y5z6"
TICKERS = ", ".join(f"{a}{b}{c}" for a in "ABCDE" for b in "FGHIJ" for c in "KLM")

CASES = {
    "sv-supabase-project-ref": ("notes.md", f"url: https://{LETTERS}.supabase.co/rest\n"),
    "sv-hostless-token": ("notes.md", "key = hlk_" + "Ab1" * 8 + "\n"),
    "sv-hostless-project-id": ("notes.md", f'projectId: "{HEX24}"\n'),
    "sv-database-url-with-password": (
        "notes.md",
        "dsn = postgresql://stock_vision_writer:" + "hunter" + "22xyz@db.example.net:5432/x\n",
    ),
    "sv-writer-password": ("notes.md", "STOCK_VISION_WRITER_PASSWORD=" + "hunter" + "22xyz\n"),
    "sv-password-in-sql": ("m.sql", "alter role w login password '" + "hunter" + "22xyz';\n"),
    "sv-scram-verifier": (
        "m.sql",
        SCRAM + "\n",
    ),
    "sv-provider-secret-key": ("notes.md", "PUBLIC_SECRET_KEY=" + "Zz9" * 8 + "\n"),
    "sv-supabase-secret-key": ("notes.md", "key: sb_secret_" + "Zz9" * 8 + "\n"),
    "sv-owner-user-id": ("notes.md", f"owner_user_id = '{UUID}'\n"),
    "sv-sp500-changes-value": ("notes.md", "STOCK_VISION_SP500_" + 'CHANGES={"2026":[]}\n'),
    "sv-ticker-list": ("notes.md", TICKERS + "\n"),
    "sv-private-data-file": ("SP500-2026-12-21.txt", "anything\n"),
    "sv-reference-sql": (
        "names.sql",
        "insert into private_prices.reference (symbol, name, sector, as_of) values\n" + "('AAA',",
    ),
}
SAFE = {
    "ci.md": "STOCK_VISION_TEST_DATABASE_URL: postgresql://postgres:ci-only@localhost:5432/postgres\n",
    "env.md": "STOCK_VISION_PUBLISH_DSN is set on the worker; its password stays private.\n",
    "uuid.md": "owner_user_id = '00000000-0000-4000-8000-000000000001'\n",
    "ticker.md": "The sample has six fictional companies: AAA, BBB, CCC.\n",
    "ref.md": "https://your-project-ref.supabase.co is the shape of the URL.\n",
}


def _scan(directory):
    binary = runner["ensure_binary"]()
    report = Path(directory, "report.json")
    scan_dir = Path(directory, "scan")
    command = [binary, "dir", "--no-banner", "--redact", "-c", str(ROOT / ".gitleaks.toml")]
    command += ["-r", str(report), str(scan_dir)]
    result = subprocess.run(command, capture_output=True, text=True, check=False)  # noqa: S603
    return result, report


class GitleaksRuleTests(unittest.TestCase):
    def test_config_defines_every_rule(self):
        config = tomllib.loads((ROOT / ".gitleaks.toml").read_text(encoding="utf-8"))
        self.assertTrue(config["extend"]["useDefault"])
        self.assertEqual({rule["id"] for rule in config["rules"]}, RULE_IDS)
        self.assertEqual(set(CASES), RULE_IDS)

    def test_pinned_checksums_cover_each_platform(self):
        for key, digest in runner["CHECKSUMS"].items():
            with self.subTest(platform=key):
                self.assertRegex(digest, r"^[0-9a-f]{64}$")

    def test_each_rule_fires_on_a_synthetic_value(self):
        try:
            runner["ensure_binary"]()
        except SystemExit as error:
            if REQUIRED:
                raise
            self.skipTest(str(error))

        with tempfile.TemporaryDirectory() as tmp:
            scan_dir = Path(tmp, "scan")
            for rule_id, (name, text) in CASES.items():
                folder = scan_dir / rule_id
                folder.mkdir(parents=True)
                (folder / name).write_text(text, encoding="utf-8")
            result, report = _scan(tmp)
            self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
            findings = json.loads(report.read_text(encoding="utf-8"))
            for rule_id in RULE_IDS:
                with self.subTest(rule=rule_id):
                    hits = [f for f in findings if f["RuleID"] == rule_id]
                    self.assertTrue(hits, f"{rule_id} did not fire")
                    self.assertTrue(all(rule_id in f["File"] for f in hits))

    def test_placeholders_and_synthetic_values_pass(self):
        try:
            runner["ensure_binary"]()
        except SystemExit as error:
            if REQUIRED:
                raise
            self.skipTest(str(error))
        with tempfile.TemporaryDirectory() as tmp:
            scan_dir = Path(tmp, "scan")
            scan_dir.mkdir()
            for name, text in SAFE.items():
                (scan_dir / name).write_text(text, encoding="utf-8")
            result, _ = _scan(tmp)
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_output_never_repeats_a_private_value(self):
        try:
            runner["ensure_binary"]()
        except SystemExit as error:
            if REQUIRED:
                raise
            self.skipTest(str(error))
        marker = "hunter" + "22xyz"  # synthetic value written to a throwaway file
        line = f"postgresql://stock_vision_writer.{LETTERS}:{marker}@db.example.net:5432/x\n"
        with tempfile.TemporaryDirectory() as tmp:
            Path(tmp, "notes.md").write_text(line, encoding="utf-8")
            result = subprocess.run(  # noqa: S603
                [sys.executable, str(ROOT / "scripts/gitleaks.py"), "dir", tmp],
                capture_output=True,
                text=True,
                check=False,
            )
        shown = result.stdout + result.stderr
        self.assertEqual(result.returncode, 1, shown)
        self.assertIn("sv-supabase-project-ref", shown)
        for private in (marker, LETTERS, "stock_vision_writer"):
            self.assertNotIn(private, shown)


if __name__ == "__main__":
    unittest.main()
