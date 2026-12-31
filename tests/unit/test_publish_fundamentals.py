# ruff: noqa: INP001, S101 -- Offline tests for the private fundamentals job.
import sys
from pathlib import Path

import httpx
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
import publish_fundamentals

FULL = {"marketCapitalization": 2.5, "peTTM": -4.0, "52WeekHigh": 0}


def client(handler):
    return httpx.Client(transport=httpx.MockTransport(handler))


def run(handler, symbols=("BBB", "AAA"), waits=None):
    with client(handler) as http:
        return publish_fundamentals.collect(http, symbols, ([] if waits is None else waits).append)


THROTTLE_WAIT = 60


def test_maps_units_and_drops_unusable_values(capsys):
    rows = run(lambda _request: httpx.Response(200, json={"metric": FULL}))
    assert [row["symbol"] for row in rows] == ["AAA", "BBB"]
    assert (rows[0]["market_cap"], rows[0]["pe_ratio"]) == (2_500_000, -4.0)
    assert rows[0]["week52_high"] is None
    assert rows[0]["eps"] is None
    assert "AAA" not in capsys.readouterr().out


@pytest.mark.parametrize(
    "metric",
    [
        {},
        {"marketCapitalization": 1.0},
        {"peTTM": 1.0},
        {"peTTM": "1", "marketCapitalization": True},
    ],
)
def test_keeps_stored_values_when_too_little_comes_back(metric):
    assert run(lambda _request: httpx.Response(200, json={"metric": metric})) is None


def test_failed_symbols_block_publishing():
    def handler(request):
        if request.url.params["symbol"] == "AAA":
            return httpx.Response(500)
        return httpx.Response(200, json={"metric": FULL})

    assert run(handler) is None


def test_retries_once_after_throttling():
    replies = iter([httpx.Response(429), httpx.Response(200, json={"metric": FULL})])
    waits = []
    assert run(lambda _request: next(replies), ("AAA",), waits)
    assert THROTTLE_WAIT in waits


@pytest.mark.parametrize("status", [401, 403])
def test_refused_key_stops_at_once(status):
    calls = []

    def handler(request):
        calls.append(request)
        return httpx.Response(status)

    with pytest.raises(PermissionError):
        run(handler)
    assert len(calls) == 1


def test_an_unanswered_symbol_is_left_out_so_its_stored_row_stays():
    symbols = [f"S{index:02}" for index in range(20)]

    def handler(request):
        if request.url.params["symbol"] == "S00":
            return httpx.Response(500)
        return httpx.Response(200, json={"metric": FULL})

    assert [row["symbol"] for row in run(handler, symbols)] == symbols[1:]


def test_deadline_stops_the_fetch():
    ticks = iter([0, 100])
    with client(lambda _request: httpx.Response(200, json={"metric": FULL})) as http:
        rows = publish_fundamentals.collect(
            http,
            ("AAA", "BBB"),
            [].append,
            deadline=50,
            clock=lambda: next(ticks),
        )
    assert rows is None


GROWTH = "revenueGrowthTTMYoy"
MARGIN = "netProfitMarginTTM"
DEBT = "totalDebt/totalEquityQuarterly"


@pytest.mark.parametrize(
    ("name", "column", "value", "stored"),
    [
        (GROWTH, "revenue_growth", 12.5, 12.5),
        (GROWTH, "revenue_growth", -100.0, -100.0),
        (GROWTH, "revenue_growth", 0, 0),
        (GROWTH, "revenue_growth", 4200.0, 4200.0),
        (MARGIN, "net_margin", -350.0, -350.0),
        (MARGIN, "net_margin", 0, 0),
        (DEBT, "debt_to_equity", 1.4, 1.4),
        (DEBT, "debt_to_equity", 0, 0),
        (DEBT, "debt_to_equity", -0.01, None),
        (DEBT, "debt_to_equity", -12.0, None),
        (GROWTH, "revenue_growth", "12", None),
        (MARGIN, "net_margin", True, None),
        (MARGIN, "net_margin", float("nan"), None),
        (DEBT, "debt_to_equity", float("inf"), None),
        (GROWTH, "revenue_growth", 1e15, None),
        (GROWTH, "revenue_growth", None, None),
        (GROWTH, "revenue_growth", [], None),
    ],
)
def test_growth_margin_and_debt_values(name, column, value, stored):
    assert publish_fundamentals.to_row("AAA", {name: value})[column] == stored


def test_missing_company_figures_are_null_and_never_block_a_publish():
    rows = run(
        lambda _request: httpx.Response(
            200,
            json={"metric": {"marketCapitalization": 1.0, "peTTM": 2.0}},
        ),
    )
    assert rows is not None
    assert [rows[0][key] for key in ("revenue_growth", "net_margin", "debt_to_equity")] == [
        None,
        None,
        None,
    ]
