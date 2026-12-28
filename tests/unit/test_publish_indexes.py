# ruff: noqa: INP001, S101, S105 -- Offline tests with made-up prices and secrets.
"""The index funds' fetch and the collector's two ways of starting it."""

import json
import sys
from datetime import datetime, timedelta
from pathlib import Path
from runpy import run_path
from threading import Event
from types import SimpleNamespace
from zoneinfo import ZoneInfo

import httpx
import pytest

SCRIPTS = Path(__file__).resolve().parents[2] / "scripts"
sys.path.insert(0, str(SCRIPTS))
import publish_indexes  # noqa: E402

session_module = run_path(str(SCRIPTS / "public_session.py"))
NAMESPACE = session_module["main"].__globals__
SECRET = "made-up-secret-value"


def snapshot(**changes: object):
    return {
        "dailyBar": {"c": 101.5, "t": "2026-12-28T05:00:00Z"},
        "prevDailyBar": {"c": 100, "t": "2026-12-24T05:00:00Z"},
        "latestTrade": {"t": "2026-12-28T16:27:04.187151712Z"},
    } | changes


ALL = publish_indexes.FUNDS + publish_indexes.OUTSIDE_FUNDS


def body(**changes: object):
    return {symbol: snapshot() for symbol in ALL} | changes


def collect(handler):
    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        return publish_indexes.collect(client)


def test_asks_for_every_fund_once_on_the_delayed_feed():
    asked = []

    def handler(request):
        asked.append((request.url.path, dict(request.url.params)))
        return httpx.Response(200, json=body())

    rows = collect(handler)
    assert asked == [
        ("/v2/stocks/snapshots", {"symbols": "SPY,QQQ,DIA,TLT,USO,GLD", "feed": "delayed_sip"}),
    ]
    assert rows[0] == {
        "symbol": "SPY",
        "price": 101.5,
        "previous": 100,
        "day": "2026-12-28",
        "as_of": "2026-12-28T16:27:04+00:00",
    }
    assert [row["symbol"] for row in rows] == ["SPY", "QQQ", "DIA", "TLT", "USO", "GLD"]


BAD_SNAPSHOTS = [
    None,
    "text",
    {},
    snapshot(dailyBar=None),
    snapshot(prevDailyBar={}),
    snapshot(latestTrade=None),
    snapshot(dailyBar={"c": 0, "t": "2026-12-28T05:00:00Z"}),
    snapshot(dailyBar={"c": "101", "t": "2026-12-28T05:00:00Z"}),
    snapshot(dailyBar={"c": True, "t": "2026-12-28T05:00:00Z"}),
    snapshot(dailyBar={"c": 101, "t": "soon"}),
    snapshot(dailyBar={"c": 101, "t": 5}),
    snapshot(prevDailyBar={"c": -1}),
    snapshot(latestTrade={"t": "soon"}),
    snapshot(latestTrade={"t": "2026-12-28T16:27:04"}),
    snapshot(latestTrade={"t": None}),
]


@pytest.mark.parametrize("bad", BAD_SNAPSHOTS)
def test_one_unreadable_fund_refuses_the_whole_answer(bad):
    assert collect(lambda _request: httpx.Response(200, json=body(QQQ=bad))) is None


@pytest.mark.parametrize(
    "reply",
    [
        httpx.Response(429),
        httpx.Response(500),
        httpx.Response(302, headers={"location": "https://example.test"}),
        httpx.Response(200, content=b'{"SPY": '),
        httpx.Response(200, json=[]),
        httpx.Response(200, json=None),
        httpx.Response(200, json={}),
        httpx.Response(200, json={"SPY": snapshot(), "QQQ": snapshot()}),
        httpx.Response(
            200,
            content=json.dumps(body()).replace("101.5", "NaN").encode(),
        ),
    ],
)
def test_a_damaged_answer_gives_nothing(reply):
    assert collect(lambda _request: reply) is None


@pytest.mark.parametrize("bad", BAD_SNAPSHOTS)
@pytest.mark.parametrize("symbol", publish_indexes.OUTSIDE_FUNDS)
def test_an_unreadable_outside_fund_is_left_out_alone(symbol, bad):
    rows = collect(lambda _request: httpx.Response(200, json=body(**{symbol: bad})))
    assert [row["symbol"] for row in rows] == [name for name in ALL if name != symbol]


def test_an_answer_with_no_outside_funds_keeps_the_index_funds():
    answer = {symbol: snapshot() for symbol in publish_indexes.FUNDS}
    rows = collect(lambda _request: httpx.Response(200, json=answer))
    assert [row["symbol"] for row in rows] == list(publish_indexes.FUNDS)


def run_with(monkeypatch, answer, words):
    """Run one fetch against a database that answers each write with the next word."""
    client = httpx.Client
    monkeypatch.setattr(
        publish_indexes.httpx,
        "Client",
        lambda **kw: client(
            transport=httpx.MockTransport(lambda _request: httpx.Response(200, json=answer)),
            **kw,
        ),
    )
    sent, replies = [], iter(words)

    def publish(rows):
        sent.append([row["symbol"] for row in rows])
        return next(replies)

    result = publish_indexes.run("id", "secret", SimpleNamespace(publish_indexes=publish))
    return result, sent


@pytest.mark.parametrize(
    ("words", "result", "writes"),
    [
        (["published"], "published", 1),
        # Before the migration the database takes only the index funds.
        (["rejected", "published"], "published_without_outside", 2),
        (["rejected", "rejected"], "rejected", 2),
        (["rejected", "timeout"], "timeout", 2),
        # Only a refusal is worth a second try.
        (["timeout"], "timeout", 1),
        (["unavailable"], "unavailable", 1),
    ],
)
def test_run_falls_back_to_the_index_funds_only_when_refused(monkeypatch, words, result, writes):
    found, sent = run_with(monkeypatch, body(), words)
    assert found == result
    assert sent == [list(ALL), list(publish_indexes.FUNDS)][:writes]


def test_a_refusal_of_the_index_funds_alone_is_not_retried(monkeypatch):
    answer = {symbol: snapshot() for symbol in publish_indexes.FUNDS}
    assert run_with(monkeypatch, answer, ["rejected"]) == (
        "rejected",
        [list(publish_indexes.FUNDS)],
    )


def test_a_timeout_gives_nothing():
    def handler(request):
        message = "slow"
        raise httpx.ReadTimeout(message, request=request)

    assert collect(handler) is None


@pytest.mark.parametrize(
    ("response", "word", "stored"),
    [
        (httpx.Response(200, json=body()), "published", 6),
        (httpx.Response(401), "key_refused", 0),
        (httpx.Response(403), "key_refused", 0),
        (httpx.Response(500), "bad_answer", 0),
    ],
)
def test_run_writes_only_a_complete_answer(monkeypatch, response, word, stored):
    client = httpx.Client
    sent = []

    def handler(request):
        assert request.headers["APCA-API-KEY-ID"] == "id"
        return response

    monkeypatch.setattr(
        publish_indexes.httpx,
        "Client",
        lambda **kw: client(transport=httpx.MockTransport(handler), **kw),
    )
    publisher = SimpleNamespace(publish_indexes=lambda rows: sent.extend(rows) or "published")
    assert publish_indexes.run("id", "secret", publisher) == word
    assert len(sent) == stored


def switch_on(monkeypatch, **changes: str):
    settings = {
        "ALPACA_API_KEY_ID": "id",
        "ALPACA_API_SECRET_KEY": SECRET,
        "STOCK_VISION_INDEXES": "on",
    } | changes
    for name, value in settings.items():
        monkeypatch.setenv(name, value)


@pytest.mark.parametrize(
    "missing",
    ["ALPACA_API_KEY_ID", "ALPACA_API_SECRET_KEY", "STOCK_VISION_INDEXES"],
)
def test_does_nothing_until_switched_on_with_both_keys(monkeypatch, missing):
    switch_on(monkeypatch, **{missing: " "})
    assert session_module["load_index_fetch"](object()) is None
    extra = {}
    session_module["add_index_fetch"](extra, object())
    assert extra == {}
    session_module["load_closing_indexes"](object(), datetime(2099, 1, 1, tzinfo=ZoneInfo("UTC")))


def test_does_nothing_without_private_storage(monkeypatch):
    switch_on(monkeypatch)
    assert session_module["load_index_fetch"](None) is None


def test_a_sweep_keeps_its_own_work_and_never_waits_for_the_fetch(monkeypatch):
    switch_on(monkeypatch)
    release, done, order = Event(), Event(), []

    def run(*_args: object):
        release.wait(5)
        done.set()
        return "published"

    monkeypatch.setattr(publish_indexes, "run", run)
    extra = {"after": lambda report, bars: order.append((report, bars))}
    session_module["add_index_fetch"](extra, object())
    extra["after"]("report", "bars")
    assert order == [("report", "bars")]
    assert not done.is_set()
    release.set()
    assert done.wait(5)


def test_a_crash_is_reported_without_its_message(monkeypatch, capsys):
    switch_on(monkeypatch)

    def run(*_args: object):
        raise RuntimeError(SECRET)

    monkeypatch.setattr(publish_indexes, "run", run)
    session_module["load_index_fetch"](object())()
    out = capsys.readouterr().out
    assert json.loads(out) == {"indexes": "error"}
    assert SECRET not in out


@pytest.mark.parametrize(("minutes_after_close", "waited"), [(0, 16), (10, 6), (20, 0)])
def test_the_closing_fetch_waits_for_the_delayed_feed(monkeypatch, minutes_after_close, waited):
    switch_on(monkeypatch)
    closed = datetime(2026, 12, 28, 16, tzinfo=ZoneInfo("America/New_York"))
    start = clock = closed + timedelta(minutes=minutes_after_close)
    fetched = []

    def sleep(seconds):
        nonlocal clock
        clock += timedelta(seconds=seconds)

    monkeypatch.setitem(NAMESPACE, "now", lambda: clock)
    monkeypatch.setitem(NAMESPACE, "sleep", sleep)
    monkeypatch.setattr(publish_indexes, "run", lambda *_: fetched.append(clock) or "published")
    session_module["load_closing_indexes"](object(), closed)
    assert fetched == [start + timedelta(minutes=waited)]


@pytest.mark.parametrize(
    ("started", "closes"),
    [
        pytest.param("2026-12-23T09:00", "2026-12-23T16:00", id="full-day"),
        pytest.param("2026-12-23T12:00", "2026-12-23T16:00", id="restart-mid-session"),
        pytest.param("2026-12-24T09:00", "2026-12-24T13:00", id="early-close"),
        pytest.param("2026-12-25T09:00", None, id="holiday"),
    ],
)
def test_each_session_starts_its_own_closing_fetch(monkeypatch, tmp_path, started, closes):
    class NextDayError(Exception):
        pass

    eastern = ZoneInfo("America/New_York")
    current = datetime.fromisoformat(started).replace(tzinfo=eastern)
    day = current.date()
    asked, called = [], Event()

    def sleep(seconds):
        nonlocal current
        current += timedelta(seconds=seconds)
        if current.date() != day:
            raise NextDayError

    def load(_publisher, closed):
        asked.append(closed.astimezone(eastern).strftime("%Y-%m-%dT%H:%M"))
        called.set()

    monkeypatch.setitem(NAMESPACE, "now", lambda: current.astimezone(ZoneInfo("UTC")))
    monkeypatch.setitem(NAMESPACE, "sleep", sleep)
    monkeypatch.setitem(NAMESPACE, "run_pilot", lambda *_a, **_k: 0)
    monkeypatch.setitem(NAMESPACE, "load_closing_indexes", load)
    with pytest.raises(NextDayError):
        session_module["run_market_days"](tmp_path / "symbols.txt", b"AAPL\r\n")
    assert called.wait(5 if closes else 0.1) is bool(closes)
    assert asked == ([closes] if closes else [])
