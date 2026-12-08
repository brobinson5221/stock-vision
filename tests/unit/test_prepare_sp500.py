# ruff: noqa: INP001, S101 -- Offline manifest fixtures.
from hashlib import sha256
from pathlib import Path
from runpy import run_path

import pytest

module = run_path(str(Path(__file__).resolve().parents[2] / "scripts/prepare_sp500.py"))
HEADER = 'iShares Core S&P 500 ETF\nFund Holdings as of,"Dec 07, 2026"\n\nTicker,Type\n'
ROWS = (
    "ZZZ,EQUITY\nABC B,EQUITY\nABC.A,EQUITY\nCASH,CASH\nZZZ/WS,WARRANT\nHOLX,EQUITY\nSMDS,EQUITY\n"
)
MANIFEST = b"ABC-A\r\nABC-B\r\nZZZ\r\n"


def test_preparation_and_collector_pin_the_same_universe():
    runner = run_path(str(Path(__file__).resolve().parents[2] / "scripts/public_session.py"))
    assert runner["SP500_SIZE"] == module["EXPECTED_COUNT"]
    assert runner["SP500_SHA256"] == module["EXPECTED_SHA256"]


@pytest.fixture
def holdings(tmp_path, monkeypatch):
    globals_ = module["main"].__globals__
    monkeypatch.setitem(globals_, "EXPECTED_COUNT", 3)
    monkeypatch.setitem(globals_, "EXPECTED_SHA256", sha256(MANIFEST).hexdigest())
    source = tmp_path / "IVV.csv"
    source.write_text(HEADER + ROWS, encoding="utf-8-sig")
    return source


def test_writes_canonical_manifest_without_overwriting(holdings, tmp_path, capsys):
    output = tmp_path / "manifest.txt"
    args = [str(holdings), str(output)]
    assert module["main"](args) == 0
    assert output.read_bytes() == MANIFEST
    assert sha256(MANIFEST).hexdigest() in capsys.readouterr().out
    output.write_bytes(b"previous")
    assert module["main"](args) == 1
    assert output.read_bytes() == b"previous"


def test_partial_write_does_not_publish(holdings, tmp_path, monkeypatch):
    output = tmp_path / "manifest.txt"
    write_bytes = Path.write_bytes

    def fail_write(path, data):
        write_bytes(path, data[:2])
        message = "simulated write failure"
        raise OSError(message)

    with monkeypatch.context() as patch:
        patch.setattr(Path, "write_bytes", fail_write)
        assert module["main"]([str(holdings), str(output)]) == 1
    assert not output.exists()
    assert module["main"]([str(holdings), str(output)]) == 0


@pytest.mark.parametrize(
    "changes",
    [
        ("Dec 07", "Dec 08"),
        ("ZZZ,EQUITY", "ABC.B,EQUITY"),
        ("ZZZ,EQUITY", "NEW,EQUITY"),
        ("ZZZ,EQUITY", "ZZZ/WS,EQUITY"),
        ("ZZZ,EQUITY", "ZZZ,EQUITY\nNEW,EQUITY,extra"),
    ],
)
def test_rejects_unpinned_holdings_without_creating_output(holdings, tmp_path, changes):
    holdings.write_text((HEADER + ROWS).replace(*changes), encoding="utf-8")
    output = tmp_path / "manifest.txt"
    assert module["main"]([str(holdings), str(output)]) == 1
    assert not output.exists()
