# ruff: noqa: INP001, S101 -- Offline tests for the private fundamentals job.
import sys
from datetime import date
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


NEW = ("price_to_sales", "price_to_book", "return_on_equity", "quick_ratio", "payout_ratio")
TODAY = date(2027, 1, 2)
PAYER = {
    "psTTM": 3.5,
    "pbQuarterly": 4.0,
    "roeTTM": -12.5,
    "quickRatioQuarterly": 0,
    "payoutRatioTTM": 45.0,
    "dividendGrowthRate5Y": -3.0,
    "dividendYieldIndicatedAnnual": 2.0,
    "epsTTM": 5.0,
    "totalDebt/totalEquityQuarterly": 1.5,
}


def row_of(metric, series=None):
    return publish_fundamentals.to_row("AAA", metric, series, today=TODAY)


def book(*periods):
    return {"quarterly": {"bookValue": [{"period": period, "v": 1.0} for period in periods]}}


def annual(sales=(), profit=()):
    def entries(pairs):
        return [{"period": period, "v": value} for period, value in pairs]

    return {"annual": {"salesPerShare": entries(sales), "eps": entries(profit)}}


def test_value_quality_and_dividend_figures_are_stored_as_finnhub_gives_them():
    row = row_of(PAYER)
    assert [row[key] for key in (*NEW, "dividend_growth")] == [3.5, 4.0, -12.5, 0, 45.0, -3.0]


@pytest.mark.parametrize(
    ("name", "column", "value"),
    [
        ("psTTM", "price_to_sales", 0),
        ("psTTM", "price_to_sales", -1.0),
        ("pbQuarterly", "price_to_book", 0),
        ("pbQuarterly", "price_to_book", -2.0),
        ("quickRatioQuarterly", "quick_ratio", -0.1),
        ("payoutRatioTTM", "payout_ratio", -5.0),
        *[
            (name, column, bad)
            for name, column in (
                ("psTTM", "price_to_sales"),
                ("roeTTM", "return_on_equity"),
                ("dividendGrowthRate5Y", "dividend_growth"),
            )
            for bad in (None, "3", True, [], {}, float("nan"), float("inf"), -float("inf"), 1e15)
        ],
    ],
)
def test_impossible_or_unreadable_ratios_are_left_empty(name, column, value):
    assert row_of(PAYER | {name: value})[column] is None


@pytest.mark.parametrize(
    ("changes", "payout", "growth"),
    [
        ({"dividendYieldIndicatedAnnual": 0}, None, None),
        ({"dividendYieldIndicatedAnnual": None}, None, None),
        ({"dividendYieldIndicatedAnnual": -1.0}, None, None),
        ({"epsTTM": -2.0}, None, -3.0),
        ({"epsTTM": 0}, None, -3.0),
        ({"epsTTM": None}, None, -3.0),
        ({"payoutRatioTTM": 0}, 0, -3.0),
        ({"payoutRatioTTM": 250.0}, 250.0, -3.0),
    ],
)
def test_payout_and_growth_need_a_dividend_and_payout_a_profit(changes, payout, growth):
    row = row_of(PAYER | changes)
    assert (row["payout_ratio"], row["dividend_growth"]) == (payout, growth)


@pytest.mark.parametrize(
    ("series", "kept"),
    [
        (None, True),
        ({}, True),
        (book(), True),
        (book("2026-09-30"), True),
        (book("2025-11-28"), True),  # 400 days before TODAY.
        (book("2025-11-27"), False),
        (book("2016-06-30", "2016-03-31"), False),
        (book("2016-06-30", "2026-09-30"), True),  # Order in the reply does not matter.
        (book("not a date"), True),
        ({"quarterly": {"bookValue": None}}, True),
        ({"quarterly": None}, True),
        ([], True),
        ("series", True),
    ],
)
def test_figures_from_an_old_book_value_are_dropped(series, kept):
    row = row_of(PAYER, series)
    values = [row[key] for key in ("price_to_book", "return_on_equity", "debt_to_equity")]
    assert values == ([4.0, -12.5, 1.5] if kept else [None, None, None])
    # The rest does not come from the book value.
    assert (row["price_to_sales"], row["quick_ratio"]) == (3.5, 0)


def test_years_are_merged_oldest_first_and_only_the_last_five_kept():
    ends = [f"{year}-12-31" for year in range(2026, 2016, -1)]
    series = annual(
        sales=[(end, index) for index, end in enumerate(ends)],
        profit=[(end, -index) for index, end in enumerate(ends)],
    )
    assert row_of({}, series)["yearly"] == [
        [f"{year}-12-31", 2026 - year, year - 2026] for year in range(2022, 2027)
    ]


def test_a_year_with_one_figure_keeps_the_other_empty():
    series = annual(
        sales=[("2025-12-31", 10.0), ("2024-12-31", "?")],
        profit=[("2024-12-31", 1.0), ("2023-12-31", float("nan"))],
    )
    assert row_of({}, series)["yearly"] == [
        ["2023-12-31", None, None],
        ["2024-12-31", None, 1.0],
        ["2025-12-31", 10.0, None],
    ]


@pytest.mark.parametrize(
    "series",
    [
        None,
        {},
        [],
        "x",
        {"annual": None},
        {"annual": {"salesPerShare": 3}},
        {"annual": {"salesPerShare": [None, 1, "x", {}, {"period": 2025, "v": 1}]}},
        annual(sales=[("2025-12-31", 1.0)]),  # One year shows no trend.
        annual(sales=[("2019-12-31", 1.0), ("2018-12-31", 2.0)]),  # Stopped long ago.
        annual(sales=[("2028-12-31", 1.0), ("2029-12-31", 2.0)]),  # Not over yet.
    ],
)
def test_no_trend_without_two_recent_years(series):
    assert row_of({}, series)["yearly"] is None


def test_the_series_reaches_the_published_row():
    body = {
        "metric": PAYER | {"marketCapitalization": 1.0, "peTTM": 2.0},
        "series": book("2016-06-30"),
    }
    rows = run(lambda _request: httpx.Response(200, json=body))
    assert rows is not None
    assert (rows[0]["price_to_book"], rows[0]["price_to_sales"], rows[0]["yearly"]) == (
        None,
        3.5,
        None,
    )


@pytest.mark.parametrize("body", [[], "x", 1, {"metric": None}, {"metric": []}, {"series": {}}])
def test_a_reply_without_metrics_counts_as_unanswered(body):
    assert run(lambda _request: httpx.Response(200, json=body)) is None


class FakePublisher:
    def __init__(self, *results):
        self.results = list(results)
        self.sent = []

    def snapshot_symbols(self):
        return ["AAA"]

    def publish_fundamentals(self, rows):
        self.sent.append(rows)
        return self.results.pop(0)


def publish_with(monkeypatch, *results):
    row = publish_fundamentals.to_row("AAA", PAYER, today=TODAY)
    monkeypatch.setattr(publish_fundamentals, "collect", lambda *_, **__: [row])
    publisher = FakePublisher(*results)
    return publish_fundamentals.run("key", publisher), publisher.sent


@pytest.mark.parametrize("result", ["published", "timeout", "connection", "failed"])
def test_only_a_rejection_sends_the_old_columns(monkeypatch, result):
    word, sent = publish_with(monkeypatch, result)
    assert (word, len(sent)) == (result, 1)


@pytest.mark.parametrize("second", ["published", "rejected"])
def test_an_older_database_still_gets_the_daily_numbers(monkeypatch, capsys, second):
    word, sent = publish_with(monkeypatch, "rejected", second)
    assert word == second
    assert list(sent[1][0]) == [
        "symbol",
        "market_cap",
        "pe_ratio",
        "eps",
        "dividend_yield",
        "week52_high",
        "week52_low",
        "revenue_growth",
        "net_margin",
        "debt_to_equity",
    ]
    assert {key: sent[0][0][key] for key in sent[1][0]} == sent[1][0]
    out = capsys.readouterr().out
    assert "fundamentals_fallback" in out
    assert "AAA" not in out
