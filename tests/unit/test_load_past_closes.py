# ruff: noqa: INP001, PLR2004, S101 -- Offline checks for the past-close loader.
"""Check what the loader asks Alpaca, keeps, refuses and prints, with made-up prices."""

import json
import random
import sys
from datetime import date, datetime, timedelta
from pathlib import Path

import httpx
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
import load_past_closes as loader

CLOSE = datetime(2026, 12, 2, 16, tzinfo=loader.EASTERN)
NAMES = {"AAA": "AAA", "BB.B": "BB-B"}


def bar(minutes_before, price, close=CLOSE):
    stamp = close - timedelta(minutes=minutes_before)
    return {"t": stamp.astimezone(loader.ZoneInfo("UTC")).isoformat(), "c": price}


def client(*answers, seen=None):
    """Answer each request with the next ``(status, body)``, repeating the last."""
    queue = list(answers)

    def handle(request):
        if seen is not None:
            seen.append(dict(request.url.params))
        status, body = queue.pop(0) if len(queue) > 1 else queue[0]
        return httpx.Response(status, content=body if isinstance(body, str) else json.dumps(body))

    return httpx.Client(transport=httpx.MockTransport(handle))


def page(bars, token=None):
    return 200, {"bars": bars, "next_page_token": token}


def test_asks_for_the_last_minutes_as_traded():
    seen = []
    loader.closes_at(client(page({}), seen=seen), NAMES, CLOSE)
    assert seen == [
        {
            "symbols": "AAA,BB.B",
            "timeframe": "1Min",
            "start": "2026-12-02T15:54:00-05:00",
            "end": "2026-12-02T15:59:00-05:00",
            "limit": "10000",
            "adjustment": "raw",
            "feed": "sip",
        },
    ]


def test_takes_the_latest_bar_across_pages_under_the_stored_spelling():
    answers = (
        page({"AAA": [bar(3, 1.0)], "BB.B": [bar(1, 7)]}, "more"),
        page({"AAA": [bar(1, 3.0), bar(2, 2.0)], "ZZZ": [bar(1, 9.0)]}),
    )
    assert loader.closes_at(client(*answers), NAMES, CLOSE) == {"AAA": 3.0, "BB-B": 7}


@pytest.mark.parametrize(("minutes_before", "kept"), [(7, False), (6, True), (1, True), (0, False)])
def test_keeps_only_bars_that_ended_within_five_minutes_of_the_close(minutes_before, kept):
    found = loader.closes_at(client(page({"AAA": [bar(minutes_before, 5.0)]})), NAMES, CLOSE)
    assert found == ({"AAA": 5.0} if kept else {})


@pytest.mark.parametrize("price", [0, -1, None, "5", True, float("nan"), float("inf")])
def test_an_unusable_price_counts_as_missing(price):
    body = json.dumps({"bars": {"AAA": [bar(1, price)]}, "next_page_token": None})
    assert loader.closes_at(client((200, body)), NAMES, CLOSE) == {}


@pytest.mark.parametrize("status", [401, 403])
def test_a_refused_key_says_so(status):
    with pytest.raises(loader.LoadError, match="refused the API key"):
        loader.closes_at(client((status, {})), NAMES, CLOSE)


def test_endless_pages_stop():
    with pytest.raises(loader.LoadError, match="more pages"):
        loader.closes_at(client(page({}, "again")), NAMES, CLOSE)


def test_past_sessions_skip_weekends_and_holidays_and_keep_early_closes():
    found = loader.past_sessions(date(2026, 11, 30), 3)
    # Thanksgiving is closed, the day after closes at 1 PM, and today is never included.
    assert [(day.isoformat(), close.hour) for day, close in found] == [
        ("2026-11-24", 16),
        ("2026-11-25", 16),
        ("2026-11-27", 13),
    ]


def test_the_newest_63_sessions_end_the_day_before():
    found = loader.past_sessions(date(2026, 12, 28))
    assert len(found) == loader.SESSIONS
    assert found[-1][0] == date(2026, 12, 24)
    assert found == sorted(found)


def test_a_calendar_that_does_not_reach_back_stops():
    with pytest.raises(loader.LoadError, match="calendar"):
        loader.past_sessions(date(2026, 1, 10))


SYMBOLS = [f"S{n}" for n in range(20)]


def answer_for(priced):
    def handle(request):
        close = datetime.fromisoformat(request.url.params["end"]) + timedelta(minutes=1)
        bars = {symbol: [bar(1, 10.5, close)] for symbol in SYMBOLS[:priced]}
        return httpx.Response(200, json={"bars": bars, "next_page_token": None})

    return httpx.Client(transport=httpx.MockTransport(handle))


def database(symbols=SYMBOLS):
    """Return a fake ``read`` and ``write`` and the list of statements written."""
    stored, statements = set(), []

    def read(sql):
        if sql == loader.SYMBOLS_SQL:
            return [{"symbol": symbol} for symbol in symbols]
        return [{"count": len(stored)}]

    def write(sql):
        statements.append(sql)
        data = json.loads(sql.split("jsonb_to_recordset('")[1].split("'::jsonb)")[0])
        stored.update(row["session_date"] for row in data)

    return read, write, statements


def test_a_dry_run_reports_counts_and_never_writes():
    read, _, statements = database()
    lines = loader.load(read, answer_for(19), date(2026, 12, 28))
    assert lines[0] == "63 sessions, 2026-09-28 to 2026-12-24"
    assert lines[1] == "20 stocks, 63 prices missing across all sessions"
    assert lines[-1].startswith("Dry run: nothing was written")
    assert not statements
    # Counts only: no ticker and no price.
    assert not any("S1" in line or "10.5" in line for line in lines)


def test_writing_is_one_statement_and_a_rerun_adds_nothing():
    read, write, statements = database()
    today = date(2026, 12, 28)
    assert loader.load(read, answer_for(20), today, write)[-1].startswith("Sessions added: 63")
    assert loader.load(read, answer_for(20), today, write)[-1].startswith("Sessions added: 0")
    assert len(statements) == 2
    assert statements[0].endswith("on conflict (session_date) do nothing")


@pytest.mark.parametrize("priced", [0, 17])
def test_a_thin_session_writes_nothing(priced):
    read, write, statements = database()
    with pytest.raises(loader.LoadError, match=f"only {priced} of 20"):
        loader.load(read, answer_for(priced), date(2026, 12, 28), write)
    assert not statements


@pytest.mark.parametrize("symbols", [[], ["AAA", None], ["a'); drop table x;--"], ["AAA "]])
def test_missing_or_odd_stored_tickers_stop_before_any_request(symbols):
    read, write, statements = database(symbols)
    with pytest.raises((loader.LoadError, TypeError)):
        loader.load(read, client((500, {})), date(2026, 12, 28), write)
    assert not statements


ODD = (None, True, 0, -1, 1.5, "", "abc", "2026-13-45", "2026-12-02T15:59:00", [], {}, [1])


def damage(rng, value, depth=0):
    if depth and rng.random() < 0.2:
        return rng.choice(ODD)
    if isinstance(value, dict):
        kept = {key: damage(rng, item, depth + 1) for key, item in value.items()}
        if kept and rng.random() < 0.1:
            del kept[rng.choice(list(kept))]
        return kept
    if isinstance(value, list):
        return [damage(rng, item, depth + 1) for item in value]
    return value


@pytest.mark.parametrize("seed", range(5))
def test_a_damaged_answer_either_raises_a_caught_error_or_keeps_only_good_prices(seed):
    rng = random.Random(seed)  # noqa: S311 -- Seeded, so a failure repeats.
    good = {"bars": {"AAA": [bar(1, 2.0), bar(2, 3.0)]}, "next_page_token": None}
    for _ in range(300):
        body = rng.choice((damage(rng, good), rng.choice(ODD)))
        try:
            found = loader.closes_at(client((200, body)), NAMES, CLOSE)
        except loader.LoadError, ValueError, KeyError, TypeError, AttributeError:
            continue
        assert set(found) <= {"AAA"}
        assert all(type(price) in (int, float) and price > 0 for price in found.values())


def run_main(monkeypatch, *args, read, handler):
    writes = []
    monkeypatch.setattr(sys, "argv", ["load_past_closes.py", *args])
    monkeypatch.setenv("ALPACA_API_KEY_ID", "test-id")
    monkeypatch.setenv("ALPACA_API_SECRET_KEY", "test-secret")
    monkeypatch.setattr(
        loader.backup_history,
        "cli_query",
        lambda _remote, *, write=False: writes.append if write else read,
    )
    real = httpx.Client
    monkeypatch.setattr(
        loader.httpx,
        "Client",
        lambda **kwargs: real(transport=httpx.MockTransport(handler), **kwargs),
    )
    loader.main()
    return writes


@pytest.mark.parametrize(
    ("handler", "expected"),
    [
        (lambda _: httpx.Response(429), "Failed: HTTPStatusError"),
        (lambda _: httpx.Response(200, content="S1 123.45"), "Failed: JSONDecodeError"),
        (lambda _: httpx.Response(403), "Failed: Alpaca refused the API key."),
    ],
)
def test_a_failed_run_exits_with_a_message_free_of_tickers(monkeypatch, handler, expected):
    read, _, _ = database()
    with pytest.raises(SystemExit) as stopped:
        run_main(monkeypatch, "--remote", "abc", "--write", read=read, handler=handler)
    assert stopped.value.code == expected


def test_without_write_the_command_line_only_reads(monkeypatch, capsys):
    read, _, _ = database()
    priced = answer_for(20)._transport.handler  # noqa: SLF001 -- Reuse the same answers.
    writes = run_main(monkeypatch, "--remote", "abc", read=read, handler=priced)
    assert not writes
    assert "Dry run" in capsys.readouterr().out


def test_a_remote_the_command_line_could_misread_is_refused(monkeypatch):
    monkeypatch.setattr(sys, "argv", ["load_past_closes.py", "--remote", "a&b"])
    with pytest.raises(SystemExit) as stopped:
        loader.main()
    assert stopped.value.code == 2
