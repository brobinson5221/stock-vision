# ruff: noqa: INP001, S101 -- Offline list fixtures with synthetic symbols.
import json
import sys
from hashlib import sha256
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
import load_reference

BASE = ["AAA", "BB-B", "CCC"]
CHANGE = [{"effective_session": "2026-12-21", "add": ["DDD"], "remove": ["CCC"]}]
CSV = (
    "Symbol,Security,GICS Sector\n"
    "AAA,Aaa's Co,Energy\n"
    "BB.B,Bee,Financials\n"
    "CCC,Cee,Utilities\n"
    "DDD,Dee,Materials\n"
)


def pin(symbols):
    return sha256(load_reference.session.pilot_manifest(symbols)).hexdigest()


@pytest.fixture
def run(tmp_path, monkeypatch):
    collector = load_reference.session
    monkeypatch.setattr(collector, "SP500_SIZE", len(BASE))
    monkeypatch.setattr(collector, "SP500_SHA256", pin(BASE))
    monkeypatch.setattr(collector, "SP500_CHANGE_PINS", {"2026-12-21": pin(["AAA", "BB-B", "DDD"])})
    for name in (collector.SP500_ENV, collector.SP500_CHANGES_ENV):
        monkeypatch.setenv(name, "")

    def load(session, *, csv_text=CSV, changes=CHANGE):
        (tmp_path / "list.csv").write_text(csv_text, encoding="utf-8")
        (tmp_path / "base.txt").write_text("\r\n".join(BASE) + "\r\n", encoding="utf-8")
        (tmp_path / "changes.json").write_text(json.dumps(changes), encoding="utf-8")
        output = tmp_path / "reference.sql"
        output.unlink(missing_ok=True)
        status = load_reference.main(
            [
                str(tmp_path / "list.csv"),
                str(tmp_path / "base.txt"),
                str(output),
                "--changes",
                str(tmp_path / "changes.json"),
                "--session",
                session,
                "--as-of",
                "2026-12-10",
            ],
        )
        return status, output.read_text(encoding="utf-8") if output.exists() else None

    return load


def test_writes_the_session_list_with_quotes_and_class_tickers(run):
    status, sql = run("2026-12-14")
    assert status == 0
    assert sql == (
        "insert into private_prices.reference (symbol, name, sector, as_of) values\n"
        "('AAA','Aaa''s Co','Energy',date '2026-12-10'),\n"
        "('BB-B','Bee','Financials',date '2026-12-10'),\n"
        "('CCC','Cee','Utilities',date '2026-12-10')\n"
        "on conflict (symbol) do update\n"
        "set name = excluded.name, sector = excluded.sector, as_of = excluded.as_of\n"
        "where reference.as_of <= excluded.as_of;\n"
    )


def test_applies_a_change_from_its_effective_session(run):
    status, sql = run("2026-12-21")
    assert status == 0
    assert "'DDD'" in sql
    assert "'CCC'" not in sql


@pytest.mark.parametrize(
    "options",
    [
        {"changes": []},  # A same-size rebalance without its notice fails the pin.
        {"csv_text": CSV.replace("DDD,Dee,Materials\n", "")},
        {"csv_text": CSV.replace("Dee", " ")},
        {"csv_text": CSV.replace("Materials", "M" * 101)},
        {"csv_text": CSV + "BB B,Other,Energy\nDDD,Twice,Energy\n"},
        {"csv_text": CSV.replace("GICS Sector", "Sector")},
    ],
)
def test_bad_input_writes_nothing_and_names_no_ticker(run, capsys, options):
    status, sql = run("2026-12-21", **options)
    assert (status, sql) == (1, None)
    assert "DDD" not in capsys.readouterr().err


def test_never_overwrites_an_existing_file(run, tmp_path):
    run("2026-12-14")
    args = [str(tmp_path / name) for name in ("list.csv", "base.txt", "reference.sql")]
    (tmp_path / "reference.sql").write_text("keep", encoding="utf-8")
    options = ["--changes", str(tmp_path / "changes.json")]
    options += ["--session", "2026-12-14", "--as-of", "2026-12-10"]
    assert load_reference.main(args + options) == 1
    assert (tmp_path / "reference.sql").read_text(encoding="utf-8") == "keep"


def test_refuses_a_row_with_an_unquoted_comma(run):
    status, sql = run("2026-12-14", csv_text=CSV.replace("CCC,Cee,", "CCC,Cee, Inc.,"))
    assert (status, sql) == (1, None)


def test_prints_the_universe_checksum(run, capsys):
    run("2026-12-14")
    expected = load_reference.session.SP500_SHA256
    assert capsys.readouterr().out.endswith(f"Wrote 3 rows for universe_sha256 {expected}.\n")


def test_keeps_non_ascii_names_and_reads_a_spaced_class_ticker(run):
    csv_text = CSV.replace("BB.B,Bee", "BB B,Bé Ünd Co")
    status, sql = run("2026-12-14", csv_text=csv_text)
    assert status == 0
    assert "('BB-B','Bé Ünd Co','Financials'," in sql
