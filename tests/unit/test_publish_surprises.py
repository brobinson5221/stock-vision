# ruff: noqa: INP001, S101 -- Offline tests for the private earnings surprises job.
import sys
from datetime import date, timedelta
from pathlib import Path

import httpx
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
import publish_surprises

MONDAY = date(2026, 12, 28)
THROTTLE_WAIT = 60
KEPT = 4


def quarter(period="2026-09-30", actual=1.5, estimate: object = 1.25, **changes: object):
    return {"period": period, "actual": actual, "estimate": estimate, "symbol": "X"} | changes


def run(handler, symbols=("BBB", "AAA"), waits=None, deadline=None):
    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        record = ([] if waits is None else waits).append
        return publish_surprises.collect(client, symbols, record, deadline)


def test_keeps_the_newest_four_quarters_and_names_no_ticker(capsys):
    seen = []

    def handler(request):
        seen.append(request.url.params["symbol"])
        months = ["2025-09-30", "2026-09-30", "2025-12-31", "2026-03-31", "2026-06-30"]
        return httpx.Response(200, json=[quarter(period) for period in months])

    rows = run(handler, ("BBB", "AA.B"))
    assert [row["symbol"] for row in rows] == ["AA.B", "BBB"]
    assert seen == ["AA.B", "BBB"]
    periods = [item["period"] for item in rows[0]["items"]]
    assert periods == ["2026-09-30", "2026-06-30", "2026-03-31", "2025-12-31"]
    assert len(periods) == KEPT
    assert rows[0]["items"][0] == {"period": "2026-09-30", "actual": 1.5, "estimate": 1.25}
    assert "BBB" not in capsys.readouterr().out


def test_a_repeated_quarter_is_kept_once():
    reply = [quarter(actual=2), quarter(actual=3)]
    (row,) = run(lambda _request: httpx.Response(200, json=reply), ("AAA",))
    assert len(row["items"]) == 1


@pytest.mark.parametrize(
    "bad",
    [
        "text",
        None,
        quarter(actual=None),
        quarter(estimate=None),
        quarter(estimate="1.25"),
        quarter(actual=True),
        quarter(actual=1e300),
        quarter(period=None),
        quarter(period="Q3"),
        quarter(period="2026-13-01"),
    ],
)
def test_skips_a_quarter_it_cannot_show(bad):
    assert publish_surprises.to_item(bad) is None


def test_keeps_a_loss_and_a_zero_estimate():
    assert publish_surprises.to_item(quarter(actual=-0.5, estimate=0)) == {
        "period": "2026-09-30",
        "actual": -0.5,
        "estimate": 0,
    }


@pytest.mark.parametrize(
    "reply",
    [httpx.Response(500), httpx.Response(200, json=[]), httpx.Response(200, json={"error": "x"})],
)
def test_keeps_stored_quarters_when_too_little_comes_back(reply):
    assert run(lambda _request: reply) is None


def test_refused_key_stops_at_once():
    with pytest.raises(PermissionError):
        run(lambda _request: httpx.Response(401))


def test_retries_once_after_throttling():
    replies = iter([httpx.Response(429), httpx.Response(200, json=[quarter()])])
    waits = []
    assert run(lambda _request: next(replies), ("AAA",), waits)
    assert THROTTLE_WAIT in waits


def test_a_dropped_connection_is_tried_once_more():
    calls = []

    def handler(request):
        calls.append(request)
        if len(calls) == 1:
            message = "dropped"
            raise httpx.ConnectError(message, request=request)
        return httpx.Response(200, json=[quarter()])

    assert run(handler, ("AAA",))


@pytest.mark.parametrize(("failed", "published"), [(1, True), (2, False)])
def test_nine_in_ten_tickers_must_answer(failed, published):
    symbols = [f"S{number}" for number in range(10)]

    def handler(request):
        if request.url.params["symbol"] in symbols[:failed]:
            return httpx.Response(500)
        return httpx.Response(200, json=[quarter()])

    assert (run(handler, symbols) is not None) is published


@pytest.mark.parametrize(("empty", "published"), [(5, True), (6, False)])
def test_half_the_tickers_must_have_a_quarter(empty, published):
    symbols = [f"S{number}" for number in range(10)]

    def handler(request):
        bare = request.url.params["symbol"] in symbols[:empty]
        return httpx.Response(200, json=[] if bare else [quarter()])

    assert (run(handler, symbols) is not None) is published


def test_stops_asking_at_the_deadline():
    def handler(_request):
        pytest.fail("asked after the deadline")

    assert run(handler, deadline=0) is None


def test_the_weekdays_split_the_list_into_five_parts_that_cover_it():
    symbols = [f"SYN{number:03d}" for number in range(503)]
    parts = [publish_surprises.due(symbols, MONDAY + timedelta(days=day)) for day in range(5)]
    assert sorted(symbol for part in parts for symbol in part) == symbols
    assert {len(part) for part in parts} == {100, 101}
    assert publish_surprises.due(symbols, MONDAY + timedelta(days=7)) == parts[0]


@pytest.mark.parametrize(("day", "asked"), [(MONDAY, ["S0", "S5"]), (None, list("0123456"))])
def test_a_collector_run_asks_for_the_days_part_and_a_hand_run_for_all(monkeypatch, day, asked):
    seen = []
    symbols = [f"S{number}" for number in range(7)]

    def collect(_client, chosen, deadline=None):
        seen.extend(chosen)
        assert deadline is None

    monkeypatch.setattr(publish_surprises, "collect", collect)
    publisher = type("P", (), {"snapshot_symbols": lambda _self: symbols[::-1]})()
    assert publish_surprises.run("key", publisher, day) == "too_little_data"
    assert seen == (asked if day else symbols)


def test_a_list_too_short_for_the_weekday_asks_nothing():
    publisher = type("P", (), {"snapshot_symbols": lambda _self: ["AAA"]})()
    assert publish_surprises.run("key", publisher, MONDAY + timedelta(days=4)) == "nothing_due"
