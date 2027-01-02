# ruff: noqa: INP001, S101, S105 -- Offline tests with made-up prices and secrets.
"""The pre-market fetch and the collector thread that runs it."""

import json
import sys
from datetime import date, datetime, timedelta
from pathlib import Path
from runpy import run_path
from threading import Event
from zoneinfo import ZoneInfo

import httpx
import pytest

SCRIPTS = Path(__file__).resolve().parents[2] / "scripts"
sys.path.insert(0, str(SCRIPTS))
import publish_premarket  # noqa: E402

session_module = run_path(str(SCRIPTS / "public_session.py"))
NAMESPACE = session_module["main"].__globals__
SECRET = "made-up-secret-value"
EASTERN = ZoneInfo("America/New_York")
DAY, PREVIOUS = "2027-01-04", "2026-12-31"
OPENED = datetime(2027, 1, 4, 9, 30, tzinfo=EASTERN)


def snapshot(**changes: object):
    # 13:14 UTC is 8:14 AM Eastern.
    return {
        "minuteBar": {"c": 103, "t": "2027-01-04T13:14:00Z"},
        "dailyBar": {"c": 100, "t": "2026-12-31T05:00:00Z"},
        "prevDailyBar": {"c": 90, "t": "2026-12-30T05:00:00Z"},
    } | changes


def row(value, symbol="AAA"):
    return publish_premarket.to_row(symbol, value, DAY, PREVIOUS)


def test_a_row_is_the_minute_bar_beside_the_previous_close():
    assert row(snapshot()) == {
        "symbol": "AAA",
        "price": 103,
        "previous": 100,
        "as_of": "2027-01-04T08:14:00-05:00",
    }


@pytest.mark.parametrize(
    ("stamp", "kept"),
    [
        ("2027-01-04T08:59:00Z", False),  # 3:59 AM Eastern
        ("2027-01-04T09:00:00Z", True),  # 4:00 AM
        ("2027-01-04T14:29:00Z", True),  # 9:29 AM
        ("2027-01-04T14:30:00Z", False),  # the open
        ("2027-01-04T18:00:00Z", False),  # midday
        ("2027-01-01T00:59:00Z", False),  # an earlier day's evening
        ("2027-01-03T13:00:00Z", False),  # yesterday morning
        ("2027-01-05T13:00:00Z", False),  # a later day
    ],
)
def test_only_todays_pre_market_minutes_count(stamp, kept):
    assert (row(snapshot(minuteBar={"c": 103, "t": stamp})) is not None) is kept


@pytest.mark.parametrize(
    ("stamp", "kept"),
    [
        ("2027-07-06T07:59:00Z", False),  # 3:59 AM in summer time
        ("2027-07-06T08:00:00Z", True),
        ("2027-07-06T13:29:00Z", True),
        ("2027-07-06T13:30:00Z", False),
    ],
)
def test_the_window_follows_eastern_summer_time(stamp, kept):
    value = snapshot(
        minuteBar={"c": 103, "t": stamp},
        dailyBar={"c": 100, "t": "2027-07-02T04:00:00Z"},
    )
    assert (publish_premarket.to_row("AAA", value, "2027-07-06", "2027-07-02") is not None) is kept


def test_a_daily_bar_already_dated_today_leaves_the_one_before_as_the_previous():
    value = snapshot(
        dailyBar={"c": 104, "t": "2027-01-04T05:00:00Z"},
        prevDailyBar={"c": 100, "t": "2026-12-31T05:00:00Z"},
    )
    assert row(value)["previous"] == value["prevDailyBar"]["c"]


@pytest.mark.parametrize(
    "value",
    [
        None,
        "text",
        [],
        {},
        snapshot(minuteBar=None),
        snapshot(minuteBar={}),
        snapshot(minuteBar={"c": 103}),
        snapshot(minuteBar={"c": 103, "t": "soon"}),
        snapshot(minuteBar={"c": 103, "t": 5}),
        snapshot(minuteBar={"c": 0, "t": "2027-01-04T13:14:00Z"}),
        snapshot(minuteBar={"c": -1, "t": "2027-01-04T13:14:00Z"}),
        snapshot(minuteBar={"c": "103", "t": "2027-01-04T13:14:00Z"}),
        snapshot(minuteBar={"c": True, "t": "2027-01-04T13:14:00Z"}),
        snapshot(minuteBar={"c": float("nan"), "t": "2027-01-04T13:14:00Z"}),
        snapshot(minuteBar={"c": float("inf"), "t": "2027-01-04T13:14:00Z"}),
        snapshot(dailyBar={"c": 0, "t": "2026-12-31T05:00:00Z"}),
        snapshot(dailyBar={"c": "100", "t": "2026-12-31T05:00:00Z"}),
        snapshot(dailyBar={"t": "2026-12-31T05:00:00Z"}),
        snapshot(dailyBar={"c": 100, "t": 5}),
        # Neither daily bar is the previous session's: an old close would mislead.
        snapshot(dailyBar={"c": 100, "t": "2026-12-30T05:00:00Z"}),
        snapshot(dailyBar=None, prevDailyBar=None),
    ],
)
def test_anything_unreadable_leaves_the_stock_out(value):
    assert row(value) is None


def collect(handler, symbols=("AAA",)):
    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        return publish_premarket.collect(client, list(symbols), DAY, PREVIOUS)


def test_asks_in_groups_on_the_delayed_feed_and_writes_class_shares_both_ways():
    asked = []
    symbols = [f"S{n}" for n in range(399)] + ["BRK-B", "BF-B"]

    def handler(request):
        params = dict(request.url.params)
        asked.append((request.url.path, params["feed"], params["symbols"].split(",")))
        return httpx.Response(200, json={name: snapshot() for name in params["symbols"].split(",")})

    rows = collect(handler, symbols)
    assert [(path, feed, len(names)) for path, feed, names in asked] == [
        ("/v2/stocks/snapshots", "delayed_sip", 200),
        ("/v2/stocks/snapshots", "delayed_sip", 200),
        ("/v2/stocks/snapshots", "delayed_sip", 1),
    ]
    assert asked[1][2][-1] == "BRK.B"
    assert asked[2][2] == ["BF.B"]
    assert [item["symbol"] for item in rows] == symbols


def test_a_stock_the_answer_lacks_or_that_was_not_asked_for_is_left_out():
    def handler(_request):
        return httpx.Response(200, json={"AAA": snapshot(), "ZZZ": snapshot(), "BBB": None})

    assert [item["symbol"] for item in collect(handler, ("AAA", "BBB", "CCC"))] == ["AAA"]


@pytest.mark.parametrize(
    "response",
    [
        httpx.Response(500),
        httpx.Response(429),
        httpx.Response(400),
        httpx.Response(302, headers={"location": "https://example.com"}),
        httpx.Response(200, content=b"not json"),
        httpx.Response(200, json=[1]),
    ],
)
def test_one_failed_request_publishes_nothing(response):
    calls = []

    def handler(_request):
        calls.append(1)
        # The first group answers; the second does not.
        return httpx.Response(200, json={"S0": snapshot()}) if len(calls) == 1 else response

    assert collect(handler, [f"S{n}" for n in range(201)]) is None


def test_a_network_failure_publishes_nothing():
    def handler(request):
        message = "no route"
        raise httpx.ConnectError(message, request=request)

    assert collect(handler) is None


class FakePublisher:
    def __init__(self, result="published"):
        self.sent, self.result = [], result

    def publish_premarket(self, payload):
        self.sent.append(payload)
        return self.result


@pytest.mark.parametrize(
    ("response", "word", "stored"),
    [
        (httpx.Response(200, json={"AAA": snapshot()}), "published", 1),
        (httpx.Response(200, json={}), "no_trades", 0),
        (httpx.Response(401), "key_refused", 0),
        (httpx.Response(403), "key_refused", 0),
        (httpx.Response(500), "bad_answer", 0),
    ],
)
def test_run_writes_only_a_complete_answer_with_prices(monkeypatch, response, word, stored):
    client = httpx.Client

    def handler(request):
        assert request.headers["APCA-API-KEY-ID"] == "id"
        return response

    monkeypatch.setattr(
        publish_premarket.httpx,
        "Client",
        lambda **kw: client(transport=httpx.MockTransport(handler), **kw),
    )
    publisher = FakePublisher()
    assert publish_premarket.run("id", "secret", publisher, ["AAA"], DAY, PREVIOUS) == word
    assert len(publisher.sent) == stored
    if stored:
        assert publisher.sent[0]["day"] == DAY
        json.dumps(publisher.sent[0], allow_nan=False)


def switch_on(monkeypatch, **changes: str):
    settings = {
        "ALPACA_API_KEY_ID": "id",
        "ALPACA_API_SECRET_KEY": SECRET,
        "STOCK_VISION_PREMARKET": "on",
    } | changes
    for name, value in settings.items():
        monkeypatch.setenv(name, value)


class Clock:
    def __init__(self, hour, minute, second=0):
        self.now = datetime(2027, 1, 4, hour, minute, second, tzinfo=EASTERN)

    def install(self, monkeypatch, fetched):
        monkeypatch.setitem(NAMESPACE, "now", lambda: self.now)

        def wait_until(moment):
            self.now = max(self.now, moment)

        def run_fetch(name, day, _call):
            fetched.append((name, day, f"{self.now:%H:%M}"))

        monkeypatch.setitem(NAMESPACE, "wait_until", wait_until)
        monkeypatch.setitem(NAMESPACE, "run_fetch", run_fetch)


def load(*, publisher=True, manifest=b"aaa\nBRK-B\n"):
    session_module["load_premarket"](
        object() if publisher else None,
        date(2027, 1, 4),
        OPENED,
        manifest,
    )


SLOTS = ["08:00", "08:15", "08:30", "08:45", "09:00", "09:15", "09:30"]


@pytest.mark.parametrize(
    ("start", "times"),
    [
        ((0, 0), SLOTS),
        ((8, 0), SLOTS),
        # A late start fetches at once, then rejoins the times.
        ((8, 0, 1), ["08:00", *SLOTS[1:]]),
        ((8, 40), ["08:40", *SLOTS[3:]]),
        ((9, 29), ["09:29", "09:30"]),
        ((9, 30), ["09:30"]),
        # After the open there is nothing left to fetch.
        ((9, 30, 1), []),
        ((9, 34), []),
    ],
)
def test_fetches_every_quarter_hour_up_to_the_open(monkeypatch, start, times):
    switch_on(monkeypatch)
    fetched = []
    Clock(*start).install(monkeypatch, fetched)
    load()
    assert fetched == [("premarket", date(2027, 1, 4), at) for at in times]


@pytest.mark.parametrize(
    "missing",
    ["ALPACA_API_KEY_ID", "ALPACA_API_SECRET_KEY", "STOCK_VISION_PREMARKET"],
)
def test_does_nothing_until_switched_on_with_both_keys(monkeypatch, capsys, missing):
    switch_on(monkeypatch, **{missing: " "})
    fetched = []
    Clock(7, 0).install(monkeypatch, fetched)
    load()
    assert fetched == []
    assert capsys.readouterr().out == ""


def test_does_nothing_without_private_storage(monkeypatch):
    switch_on(monkeypatch)
    fetched = []
    Clock(7, 0).install(monkeypatch, fetched)
    load(publisher=False)
    assert fetched == []


def test_hands_the_job_the_list_and_the_previous_session(monkeypatch, capsys):
    switch_on(monkeypatch)
    Clock(9, 30).install(monkeypatch, [])
    asked = []

    def run_fetch(_name, _day, call):
        call(type("Job", (), {"run": staticmethod(lambda *args: asked.append(args))}))

    monkeypatch.setitem(NAMESPACE, "run_fetch", run_fetch)
    load()
    # December 31 2026 was a session; January 1 was not.
    assert asked[0][:2] == ("id", SECRET)
    assert asked[0][3:] == (["AAA", "BRK-B"], "2027-01-04", "2026-12-31")
    assert SECRET not in capsys.readouterr().out


def test_a_failing_job_logs_one_fixed_word_and_keeps_going(monkeypatch, capsys):
    switch_on(monkeypatch)
    now = [datetime(2027, 1, 4, 9, 0, tzinfo=EASTERN)]
    monkeypatch.setitem(NAMESPACE, "now", lambda: now[0])
    monkeypatch.setitem(
        NAMESPACE,
        "wait_until",
        lambda moment: now.__setitem__(0, max(now[0], moment)),
    )

    def broken(_name):
        message = f"dsn {SECRET} AAA"
        raise RuntimeError(message)

    monkeypatch.setitem(NAMESPACE, "import_module", broken)
    load()
    out = capsys.readouterr().out
    assert SECRET not in out
    assert "AAA" not in out
    assert [json.loads(line)["premarket"] for line in out.splitlines()] == ["error"] * 3


def test_starting_never_waits_for_the_fetches(monkeypatch):
    release, done = Event(), Event()

    def slow(*_args: object):
        release.wait(5)
        done.set()

    monkeypatch.setitem(NAMESPACE, "load_premarket", slow)
    session_module["start_premarket"](object(), date(2027, 1, 4), OPENED, b"")
    assert not done.is_set()
    release.set()
    assert done.wait(5)


def test_a_thread_that_cannot_start_is_logged_and_not_raised(monkeypatch, capsys):
    class NoThread:
        def __init__(self, **_kwargs: object):
            pass

        def start(self):
            message = "can't start new thread"
            raise RuntimeError(message)

    monkeypatch.setitem(NAMESPACE, "Thread", NoThread)
    session_module["start_premarket"](object(), date(2027, 1, 4), OPENED, b"")
    assert json.loads(capsys.readouterr().out) == {"premarket": "error", "date": "2027-01-04"}


@pytest.mark.parametrize(
    ("start", "expected"),
    [
        (datetime(2027, 1, 4, 1, 0, tzinfo=EASTERN), ["premarket", "brief", "sweeps"]),
        # Too late for the session, a holiday and a weekend: no pre-market fetches.
        (datetime(2027, 1, 4, 11, 0, tzinfo=EASTERN), []),
        (datetime(2027, 1, 18, 1, 0, tzinfo=EASTERN), []),
        (datetime(2027, 1, 2, 1, 0, tzinfo=EASTERN), []),
    ],
)
def test_the_collector_starts_it_before_the_brief_only_for_a_session(
    monkeypatch,
    tmp_path,
    start,
    expected,
):
    order = []

    class DoneError(Exception):
        pass

    def stop(_moment):
        raise DoneError

    monkeypatch.setitem(NAMESPACE, "now", lambda: start)
    monkeypatch.setitem(NAMESPACE, "wait_until", stop)
    monkeypatch.setitem(NAMESPACE, "start_premarket", lambda *_a: order.append("premarket"))
    monkeypatch.setitem(NAMESPACE, "send_morning_brief", lambda *_a: order.append("brief"))
    monkeypatch.setitem(NAMESPACE, "run_pilot", lambda *_a, **_k: order.append("sweeps") or 1)
    monkeypatch.setitem(NAMESPACE, "start_closing_indexes", lambda *_a: None)
    monkeypatch.setitem(NAMESPACE, "cover_closed_hours", lambda *_a: None)
    for name in [n for n in NAMESPACE if n.startswith(("load_", "send_w", "send_m"))]:
        if name != "send_morning_brief":
            monkeypatch.setitem(NAMESPACE, name, lambda *_a, **_k: None)
    with pytest.raises(DoneError):
        session_module["run_market_days"](tmp_path / "symbols.txt", b"AAA\n", "@pilot")
    assert order == expected


def test_the_slots_start_ninety_minutes_before_the_open():
    step, count = NAMESPACE["PREMARKET_STEP"], NAMESPACE["PREMARKET_STEPS"]
    assert OPENED - step * count == OPENED - timedelta(minutes=90)
