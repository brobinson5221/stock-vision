# ruff: noqa: INP001, S101 -- Offline membership fixtures.
import json
from pathlib import Path
from runpy import run_path

import pytest

module = run_path(str(Path(__file__).resolve().parents[2] / "scripts/refresh_sp500.py"))
main = module["main"]
SOURCE_DATE = "2026-12-09"
NEXT_DATE = "2026-12-10"
SYMBOLS = [f"S{number:03}" for number in range(498)] + ["ABC A", "ABC.B", "ZZZ"]
DECLARED_COUNT = len(SYMBOLS)


def write_candidate(path, symbols=SYMBOLS, source_date=SOURCE_DATE, count=DECLARED_COUNT):
    path.write_text(
        json.dumps({"source_date": source_date, "symbol_count": count, "symbols": symbols}),
        encoding="utf-8",
    )


@pytest.fixture
def inputs(tmp_path):
    candidate = tmp_path / "candidate.json"
    provider = tmp_path / "provider.txt"
    output = tmp_path / "verified.json"
    write_candidate(candidate)
    provider_symbols = [*SYMBOLS[:498], "ABC-A", "ABC-B", "ZZZ", "NEW"]
    provider.write_text("\n".join(provider_symbols), encoding="utf-8")
    return candidate, provider, output


def run(inputs, day=SOURCE_DATE):
    return main([*(str(path) for path in inputs), "--source-date", day])


def test_publish_unchanged_and_rebalance(inputs, capsys):
    candidate, _, output = inputs
    assert run(inputs) == 0
    first = json.loads(output.read_bytes())
    assert first["symbols"][:2] == ["ABC-A", "ABC-B"]
    assert json.loads(capsys.readouterr().out) == {
        "result": "updated",
        "source_date": SOURCE_DATE,
        "symbol_count": len(SYMBOLS),
        "sha256": first["sha256"],
    }

    write_candidate(candidate, SYMBOLS[::-1], NEXT_DATE)
    assert run(inputs, NEXT_DATE) == 0
    unchanged = json.loads(capsys.readouterr().out)
    assert unchanged["result"] == "unchanged"
    assert unchanged["source_date"] == NEXT_DATE
    assert unchanged["sha256"] == first["sha256"]
    assert json.loads(output.read_bytes())["source_date"] == NEXT_DATE

    write_candidate(candidate, [*SYMBOLS[:-1], "NEW"], NEXT_DATE)
    assert run(inputs, NEXT_DATE) == 0
    assert json.loads(capsys.readouterr().out)["result"] == "updated"
    changed = json.loads(output.read_bytes())
    assert changed["sha256"] != first["sha256"]
    assert set(changed["symbols"]) - set(first["symbols"]) == {"NEW"}
    assert set(first["symbols"]) - set(changed["symbols"]) == {"ZZZ"}


@pytest.mark.parametrize(
    ("symbols", "source_date"),
    [
        (SYMBOLS, SOURCE_DATE),
        (SYMBOLS, "2026-12-11"),
        (SYMBOLS[:-1], NEXT_DATE),
        ([*SYMBOLS[:-1], "ABC-A"], NEXT_DATE),
        ([*SYMBOLS[:-1], "NO-MAPPING"], NEXT_DATE),
        ([*SYMBOLS[:-1], "BAD/TICKER"], NEXT_DATE),
    ],
)
def test_invalid_refresh_retains_published_list(inputs, capsys, symbols, source_date):
    candidate, _, output = inputs
    assert run(inputs) == 0
    previous = output.read_bytes()
    capsys.readouterr()
    write_candidate(candidate, symbols, source_date)
    assert run(inputs, NEXT_DATE) == 0
    report = json.loads(capsys.readouterr().out)
    assert report["result"] == "fallback"
    assert report["source_date"] == SOURCE_DATE
    assert report["sha256"] == json.loads(previous)["sha256"]
    assert output.read_bytes() == previous


def test_fallback_after_failed_replacement(inputs, capsys, monkeypatch):
    candidate, _, output = inputs
    assert run(inputs) == 0
    previous = output.read_bytes()
    capsys.readouterr()
    write_candidate(candidate, [*SYMBOLS[:-1], "NEW"], NEXT_DATE)

    def fail_replace(*_):
        message = "simulated write failure"
        raise OSError(message)

    monkeypatch.setattr(Path, "replace", fail_replace)
    assert run(inputs, NEXT_DATE) == 0
    assert json.loads(capsys.readouterr().out)["result"] == "fallback"
    assert output.read_bytes() == previous


def test_rejects_duplicate_count_field(inputs, capsys):
    candidate, _, output = inputs
    payload = candidate.read_text(encoding="utf-8")
    candidate.write_text('{"symbol_count": 500, ' + payload[1:], encoding="utf-8")
    assert run(inputs) == 1
    assert json.loads(capsys.readouterr().out)["result"] == "unavailable"
    assert not output.exists()


def test_older_requested_date_cannot_replace_verified_list(inputs, capsys):
    candidate, _, output = inputs
    write_candidate(candidate, SYMBOLS, NEXT_DATE)
    assert run(inputs, NEXT_DATE) == 0
    previous = output.read_bytes()
    capsys.readouterr()

    write_candidate(candidate)
    assert run(inputs) == 0
    assert json.loads(capsys.readouterr().out)["result"] == "fallback"
    assert output.read_bytes() == previous


def test_unavailable_if_saved_membership_is_corrupt_and_input_missing(inputs, capsys):
    candidate, _, output = inputs
    assert run(inputs) == 0
    capsys.readouterr()
    output.write_bytes(output.read_bytes().replace(b"ZZZ", b"NEW"))
    candidate.unlink()
    assert run(inputs, NEXT_DATE) == 1
    assert json.loads(capsys.readouterr().out) == {"result": "unavailable"}
