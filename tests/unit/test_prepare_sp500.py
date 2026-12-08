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


@pytest.mark.parametrize(
    "changes",
    [
        ("Dec 07", "Dec 08"),
        ("ZZZ,EQUITY", "ABC.B,EQUITY"),
        ("ZZZ,EQUITY", "NEW,EQUITY"),
        ("ZZZ,EQUITY", "ZZZ/WS,EQUITY"),
    ],
)
def test_rejects_unpinned_holdings_without_creating_output(holdings, tmp_path, changes):
    holdings.write_text((HEADER + ROWS).replace(*changes), encoding="utf-8")
    output = tmp_path / "manifest.txt"
    assert module["main"]([str(holdings), str(output)]) == 1
    assert not output.exists()
