# ruff: noqa: INP001, S101 -- Offline checks with made-up data.
"""Exact edges that breaking the code on purpose showed no other test was watching."""

import json
import sys
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from runpy import run_path

import httpx
import pytest

SCRIPTS = Path(__file__).resolve().parents[2] / "scripts"
sys.path.insert(0, str(SCRIPTS))
import publish_earnings  # noqa: E402
import publish_fundamentals  # noqa: E402
import publish_news  # noqa: E402
import publish_snapshot  # noqa: E402

session_module = run_path(str(SCRIPTS / "public_session.py"))
SYMBOLS = [f"S{number}" for number in range(10)]
TODAY = date(2026, 12, 2)
STORY = {"headline": "h", "source": "s", "url": "https://example.test/a", "datetime": 1}


def finnhub(answer):
    return httpx.Client(transport=httpx.MockTransport(answer))


@pytest.mark.parametrize(
    ("answered", "valued", "kept"),
    [(9, 5, True), (8, 5, False), (9, 4, False)],
)
def test_fundamentals_need_nine_in_ten_answered_and_half_with_values(answered, valued, kept):
    def answer(request):
        number = int(request.url.params["symbol"][1:])
        if number >= answered:
            return httpx.Response(500)
        figures = {"marketCapitalization": 5, "peTTM": 5} if number < valued else {}
        return httpx.Response(200, json={"metric": figures})

    with finnhub(answer) as client:
        rows = publish_fundamentals.collect(client, SYMBOLS, sleep=lambda _: None)
    assert (rows is not None) is kept


@pytest.mark.parametrize(
    ("answered", "with_news", "kept"),
    [(9, 5, True), (8, 5, False), (9, 4, False)],
)
def test_news_needs_nine_in_ten_answered_and_half_with_stories(answered, with_news, kept):
    def answer(request):
        number = int(request.url.params["symbol"][1:])
        if number >= answered:
            return httpx.Response(500)
        return httpx.Response(200, json=[STORY] if number < with_news else [])

    with finnhub(answer) as client:
        rows = publish_news.collect(client, SYMBOLS, TODAY, sleep=lambda _: None)
    assert (rows is not None) is kept


@pytest.mark.parametrize(
    ("module", "args"),
    [(publish_fundamentals, ()), (publish_news, (TODAY,)), (publish_earnings, (TODAY,))],
)
def test_the_key_is_never_sent_through_a_redirect_or_a_proxy(monkeypatch, module, args):
    seen = {}

    def client(**options: object):
        seen.update(options)
        raise PermissionError

    monkeypatch.setattr(module.httpx, "Client", client)
    publisher = type("Stored", (), {"snapshot_symbols": lambda _self: ["AAA"]})()
    with pytest.raises(PermissionError):
        module.run("made-up", publisher, *args)
    assert seen["follow_redirects"] is False
    assert seen["trust_env"] is False


@pytest.mark.parametrize(
    "dsn",
    ["https://user@host/db", "postgresql://host/db", "postgresql://user@/db", "host=x user=y"],
)
def test_a_connection_string_without_scheme_user_or_host_is_refused(dsn):
    with pytest.raises(ValueError, match="postgresql://"):
        publish_snapshot.connector(dsn, None)


@pytest.mark.parametrize(
    "write",
    ["publish_fundamentals", "publish_news", "publish_earnings", "publish"],
)
def test_a_figure_that_is_not_a_number_never_reaches_the_database(write):
    sent = []
    publisher = publish_snapshot.Publisher(lambda _timeout: sent.append(1))
    rows = [{"symbol": "AAA", "close": float("nan")}]
    value = {"cutoff": "2026-12-02T15:00:00+00:00", "rows": rows} if write == "publish" else rows
    with pytest.raises(ValueError, match="JSON"):
        getattr(publisher, write)(value)
    assert not sent


@pytest.mark.parametrize(("fresh", "status"), [(19, "passed"), (18, "low_coverage")])
def test_a_sweep_passes_with_exactly_95_percent_fresh_bars_five_minutes_old(fresh, status):
    cutoff = datetime(2026, 12, 2, 15, tzinfo=UTC)
    started = cutoff + timedelta(seconds=30)
    # Each fresh bar ended exactly five minutes before the sweep finished.
    finished = cutoff + timedelta(minutes=4)
    start = finished - timedelta(minutes=6)
    symbols = {f"S{number}" for number in range(20)}
    bars = {
        symbol: {"bar_start": start.isoformat()} if int(symbol[1:]) < fresh else None
        for symbol in symbols
    }
    report = session_module["measure"](
        {"cutoff": cutoff.isoformat(), "bars": bars},
        started,
        finished,
        cutoff - timedelta(hours=1),
        symbols,
    )
    assert report["status"] == status
    assert report["fresh"] == fresh


@pytest.mark.parametrize(
    "change",
    [
        {"add": "DDD", "remove": ["AAA"]},
        {"add": ["ddd"], "remove": ["AAA"]},
        {"add": ["AAA"], "remove": ["BBB"]},
        {"add": ["DDD"], "remove": ["ZZZ"]},
        {"add": ["DDD", "DDD"], "remove": ["AAA"]},
    ],
)
def test_a_bad_sp500_change_is_refused(change):
    text = json.dumps([{"effective_session": "2026-12-02", **change}])
    with pytest.raises((TypeError, ValueError)):
        session_module["apply_sp500_changes"](["AAA", "BBB"], text, TODAY)


def test_a_change_may_remove_every_member_it_replaces():
    change = {"effective_session": "2026-12-02", "add": ["CCC"], "remove": ["AAA"]}
    result = session_module["apply_sp500_changes"](["AAA"], json.dumps([change]), TODAY)
    assert list(result) == ["CCC"]
