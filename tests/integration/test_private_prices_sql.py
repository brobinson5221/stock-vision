# ruff: noqa: INP001, S101, S105, S603 -- Disposable Postgres fixtures for the private schema.
# ruff: noqa: S311 -- Seeded random data, so a failure repeats.
"""Check the private price schema against a real PostgreSQL server.

Set STOCK_VISION_TEST_DATABASE_URL to an administrator URL for a disposable
server. CI provides one; the module is skipped where none is configured.
"""

import gzip
import json
import random
import subprocess
import sys
import threading
from datetime import datetime, time, timedelta
from decimal import Decimal
from functools import partial
from os import getenv
from pathlib import Path
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo

import httpx
import pg8000.exceptions
import pg8000.native
import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))
import backup_history  # noqa: E402 -- The script directory holds the publisher.
import load_past_closes  # noqa: E402
import load_reference  # noqa: E402
import publish_analyst_ratings  # noqa: E402
import publish_snapshot  # noqa: E402
import writer_password  # noqa: E402

ADMIN_URL = getenv("STOCK_VISION_TEST_DATABASE_URL", "")
# CI always provides the server, so a missing URL there fails instead of skipping.
pytestmark = pytest.mark.skipif(
    not ADMIN_URL and not getenv("CI"),
    reason="needs STOCK_VISION_TEST_DATABASE_URL",
)
DATABASE = "stock_vision_private_test"
# Hosted Supabase migrates as a non-superuser that can create roles, so the
# migration runs as one here too. It is dropped last because it granted the rest.
MIGRATOR = "stock_vision_migrator"
ROLES = ("stock_vision_writer", "stock_vision_publish_owner", "anon", "authenticated", MIGRATOR)
MIGRATOR_PASSWORD = "test-only-migrator"
WRITER_PASSWORD = "test-only-writer"
OWNER = "11111111-1111-1111-1111-111111111111"
OTHER = "22222222-2222-2222-2222-222222222222"
# Sessions sit in the past, because the database refuses a cutoff from the future.
EASTERN = ZoneInfo("America/New_York")
OPEN = datetime.combine(datetime.now(EASTERN).date() - timedelta(days=10), time(9, 30), EASTERN)
DAY = OPEN.date().isoformat()
LATER_DAY = (OPEN.date() + timedelta(days=3)).isoformat()
CLOSE = OPEN.replace(hour=16)
SESSION = publish_snapshot.Session(OPEN, CLOSE, "b" * 64)


def connect(user, database, password=None, timeout=None):
    parts = urlsplit(ADMIN_URL)
    return pg8000.native.Connection(
        user,
        host=parts.hostname,
        port=parts.port or 5432,
        database=database,
        password=password if password is not None else parts.password,
        timeout=timeout,
    )


def psql(database, *files, user=None, password=None):
    parts = urlsplit(ADMIN_URL)
    if user is not None:
        address = f"{parts.hostname}:{parts.port or 5432}"
        parts = parts._replace(netloc=f"{user}:{password}@{address}")
    url = parts._replace(path=f"/{database}").geturl()
    command = ["psql", url, "-X", "-q", "-v", "ON_ERROR_STOP=1"]
    for file in files:
        command += ["-f", str(file)]
    result = subprocess.run(command, capture_output=True, text=True, check=False)
    # A skipped GRANT or REVOKE is only a warning, so treat any warning as a failure.
    assert result.returncode == 0, result.stderr
    assert "WARNING" not in result.stderr, result.stderr


@pytest.fixture(scope="module")
def database():
    admin = connect(urlsplit(ADMIN_URL).username, urlsplit(ADMIN_URL).path.lstrip("/"))
    admin.run(f"DROP DATABASE IF EXISTS {DATABASE}")
    for role in ROLES:
        admin.run(f"DROP ROLE IF EXISTS {role}")
    admin.run(f"CREATE ROLE {MIGRATOR} LOGIN CREATEROLE PASSWORD '{MIGRATOR_PASSWORD}'")
    admin.run(f"CREATE DATABASE {DATABASE} OWNER {MIGRATOR}")
    psql(DATABASE, ROOT / "tests/sql/supabase_stub.sql")
    psql(
        DATABASE,
        *sorted((ROOT / "supabase/migrations").glob("*.sql")),
        user=MIGRATOR,
        password=MIGRATOR_PASSWORD,
    )
    owner = connect(MIGRATOR, DATABASE, MIGRATOR_PASSWORD)
    # Set it the way the runbook does, so CI's password check proves the verifier.
    verifier = writer_password.scram_verifier(WRITER_PASSWORD)
    owner.run(f"ALTER ROLE stock_vision_writer LOGIN PASSWORD '{verifier}'")
    owner.run("INSERT INTO private_prices.owner VALUES (CAST(:id AS uuid))", id=OWNER)
    yield owner
    owner.close()
    admin.run(f"DROP DATABASE {DATABASE} WITH (FORCE)")
    for role in ROLES:
        admin.run(f"DROP ROLE IF EXISTS {role}")
    admin.close()


@pytest.fixture
def admin(database):
    database.run(
        "TRUNCATE private_prices.snapshot, private_prices.collector_day,"
        " private_prices.fundamentals, private_prices.close_diary, private_prices.day_volume,"
        " private_prices.volume_mark,"
        " private_prices.earnings, private_prices.news, private_prices.email_log,"
        " private_prices.price_doubt,"
        " private_prices.analyst_ratings,"
        " private_prices.filings, private_prices.insiders, private_prices.companies,"
        " private_prices.surprises,"
        " private_prices.splits,"
        " private_prices.dividends, private_prices.past_close",
    )
    return database


def writer():
    return connect("stock_vision_writer", DATABASE, WRITER_PASSWORD, timeout=10)


def payload(minutes, close=101.5, bars=None):
    cutoff = OPEN + timedelta(minutes=minutes)
    start = (cutoff - timedelta(minutes=1)).isoformat()
    if bars is None:
        bars = {"AAPL": {"bar_start": start, "close": close}, "MSFT": None}
    return publish_snapshot.build_payload(bars, cutoff, 1, SESSION)


def publish(connection, body):
    return connection.run(
        "SELECT private_prices.publish_snapshot(CAST(:body AS jsonb))",
        body=json.dumps(body),
    )[0][0]


def cutoffs(admin):
    return [row[0] for row in admin.run("SELECT cutoff FROM private_prices.snapshot ORDER BY 1")]


def test_price_history_keeps_every_close_today_and_half_hours_for_the_week(admin):
    opens = OPEN + timedelta(days=3)
    later = publish_snapshot.Session(opens, CLOSE + timedelta(days=3), "b" * 64)
    connection = writer()
    # Stored, but too old for the lines: the view reads only the last 14 days.
    old = OPEN - timedelta(days=20)
    session = publish_snapshot.Session(old, old.replace(hour=16), "b" * 64)
    bars = {"AAPL": {"bar_start": old.isoformat(), "close": 1.0}}
    publish(
        connection,
        publish_snapshot.build_payload(bars, old + timedelta(minutes=5), 1, session),
    )
    for minutes in (5, 30, 35):
        publish(connection, payload(minutes))
    for minutes in (5, 10):
        cutoff = opens + timedelta(minutes=minutes)
        start = (cutoff - timedelta(minutes=1)).isoformat()
        bars = {"AAPL": {"bar_start": start, "close": float(minutes)}}
        publish(connection, publish_snapshot.build_payload(bars, cutoff, 1, later))
    connection.close()
    rows = admin.run("SELECT symbol, today, week, week_days FROM public.private_price_history")
    found = {symbol: (today, week, days) for symbol, today, week, days in rows}
    today, week, days = found["AAPL"]
    assert today == [5.0, 10.0]
    # The first session keeps 10:00 and its last sweep; the latest keeps only its last.
    assert days == [2, 2, 1]
    assert week[-1] == today[-1]


def test_daily_closes_keep_each_sessions_last_fresh_price(admin):
    opens = OPEN + timedelta(days=3)
    later = publish_snapshot.Session(opens, CLOSE + timedelta(days=3), "b" * 64)
    connection = writer()
    publish(connection, payload(5, close=100.0))
    publish(connection, payload(10, close=101.0))
    cutoff = opens + timedelta(minutes=20)
    bars = {
        "AAPL": {"bar_start": (cutoff - timedelta(minutes=1)).isoformat(), "close": 102.0},
        # Its bar ended 10 minutes before the sweep.
        "MSFT": {"bar_start": (cutoff - timedelta(minutes=11)).isoformat(), "close": 50.0},
    }
    publish(connection, publish_snapshot.build_payload(bars, cutoff, 1, later))
    connection.close()
    found = admin.run("SELECT cutoff, closes FROM public.private_daily_closes ORDER BY 1")
    assert found == [
        [OPEN + timedelta(minutes=10), {"AAPL": 101.0}],
        [cutoff, {"AAPL": 102.0}],
    ]


def test_daily_ranges_use_each_sessions_fresh_half_hour_and_last_prices(admin):
    connection = writer()
    # 9:35 is not a half hour, so its spike is not counted.
    publish(connection, payload(5, close=500.0))
    publish(connection, payload(30, close=100.0))
    publish(connection, payload(60, close=104.0))
    cutoff = OPEN + timedelta(minutes=65)
    bars = {
        "AAPL": {"bar_start": (cutoff - timedelta(minutes=1)).isoformat(), "close": 98.0},
        # Its bar ended 10 minutes before the sweep, so it is not counted.
        "MSFT": {"bar_start": (cutoff - timedelta(minutes=11)).isoformat(), "close": 50.0},
    }
    publish(connection, publish_snapshot.build_payload(bars, cutoff, 1, SESSION))
    connection.close()
    found = admin.run("SELECT cutoff, ranges FROM public.private_daily_ranges")
    assert len(found) == 1
    assert found[0][0] == cutoff
    assert found[0][1]["AAPL"] == [98.0, 104.0, 3]
    assert "MSFT" not in found[0][1]


def rows_of(admin):
    def run(sql):
        rows = admin.run(sql) or []
        return [
            dict(zip([column["name"] for column in admin.columns or []], row, strict=True))
            for row in rows
        ]

    return run


def past_row(day, price, hour=16):
    close = datetime.combine(day, time(hour), EASTERN)
    return {"session_date": day.isoformat(), "cutoff": close.isoformat(), "closes": {"AAPL": price}}


def add_past(admin, *rows):
    admin.run(load_past_closes.insert_statement(json.dumps(list(rows))))


DAILY = "SELECT session_date, cutoff, closes FROM public.private_daily_closes ORDER BY 1"


def test_loaded_closes_stand_in_only_where_the_sweeps_have_no_close(admin):
    before = OPEN.date() - timedelta(days=1)
    add_past(admin, past_row(before, 90.0), past_row(OPEN.date(), 91.0))
    # No sweeps at all: both days are the loaded ones.
    assert [row[2] for row in admin.run(DAILY)] == [{"AAPL": 90.0}, {"AAPL": 91.0}]
    # Sweeps that stopped at 9:35 are not that day's close.
    with writer() as connection:
        publish(connection, payload(5, close=100.0))
    assert [row[2] for row in admin.run(DAILY)] == [{"AAPL": 90.0}, {"AAPL": 91.0}]
    # A sweep 5 minutes before the close (16:30 here) is.
    with writer() as connection:
        publish(connection, payload(415, close=101.0))
    assert admin.run(DAILY)[1][1:] == [OPEN + timedelta(minutes=415), {"AAPL": 101.0}]


def test_a_stopped_session_with_nothing_loaded_still_shows_its_last_sweep(admin):
    with writer() as connection:
        publish(connection, payload(5, close=100.0))
    add_past(admin, past_row(OPEN.date() - timedelta(days=1), 90.0))
    assert admin.run(DAILY)[1][1:] == [OPEN + timedelta(minutes=5), {"AAPL": 100.0}]


def test_daily_closes_show_the_newest_63_sessions_across_both_sources(admin):
    add_past(admin, *(past_row(OPEN.date() - timedelta(days=n), float(n)) for n in range(1, 71)))
    with writer() as connection:
        publish(connection, payload(415, close=101.0))
    found = admin.run(DAILY)
    assert len(found) == load_past_closes.SESSIONS
    assert found[0][0] == OPEN.date() - timedelta(days=62)
    assert found[-1][2] == {"AAPL": 101.0}


def test_loading_again_never_changes_a_loaded_session(admin):
    day = OPEN.date() - timedelta(days=1)
    add_past(admin, past_row(day, 90.0))
    add_past(admin, past_row(day, 1.0), past_row(day - timedelta(days=1), 80.0))
    assert [row[2] for row in admin.run(DAILY)] == [{"AAPL": 80.0}, {"AAPL": 90.0}]


def test_the_loader_stores_what_the_view_then_shows(admin, monkeypatch):
    with writer() as connection:
        publish(connection, payload(415, close=101.0))
    sessions = [(OPEN.date() - timedelta(days=1), CLOSE - timedelta(days=1))]
    monkeypatch.setattr(load_past_closes, "past_sessions", lambda _today: sessions)
    monkeypatch.setattr(load_past_closes, "closes_at", lambda *_: {"AAPL": 99.25, "MSFT": 12})
    run = rows_of(admin)

    assert "nothing was written" in load_past_closes.load(run, None, OPEN.date())[-1]
    assert admin.run("SELECT count(*) FROM private_prices.past_close") == [[0]]
    assert load_past_closes.load(run, None, OPEN.date(), run)[-1].startswith("Sessions added: 1")
    assert load_past_closes.load(run, None, OPEN.date(), run)[-1].startswith("Sessions added: 0")
    assert admin.run(DAILY)[0][1:] == [sessions[0][1], {"AAPL": 99.25, "MSFT": 12}]


def test_only_the_owner_reads_loaded_closes(admin):
    add_past(admin, past_row(OPEN.date(), 90.0))

    def read(user, aal):
        admin.run("BEGIN")
        try:
            admin.run("SET LOCAL ROLE authenticated")
            admin.run(
                "SELECT set_config('request.jwt.claims', :claims, true)",
                claims=json.dumps({"sub": user, "aal": aal}),
            )
            return len(admin.run("SELECT * FROM public.private_daily_closes"))
        finally:
            admin.run("ROLLBACK")

    assert read(OWNER, "aal2") == 1
    assert read(OWNER, "aal1") == 0
    assert read(OTHER, "aal2") == 0
    for sql in (
        "SELECT count(*) FROM public.private_daily_closes",
        "SELECT count(*) FROM private_prices.past_close",
    ):
        with pytest.raises(pg8000.exceptions.DatabaseError, match="permission denied"):
            admin.run(f"BEGIN; SET LOCAL ROLE anon; {sql}")
        admin.run("ROLLBACK")


def test_hour_baseline_is_the_sweep_closest_to_an_hour_before_the_latest(admin):
    connection = writer()

    def baseline():
        return admin.run("SELECT latest_cutoff, cutoff FROM public.private_hour_baseline")

    publish(connection, payload(5))
    # One row, with no start, until a sweep is within 10 minutes of an hour before.
    assert baseline() == [[OPEN + timedelta(minutes=5), None]]
    for minutes in (15, 75):
        publish(connection, payload(minutes))
    assert baseline() == [[OPEN + timedelta(minutes=75), OPEN + timedelta(minutes=15)]]
    publish(connection, payload(120))
    connection.close()
    assert baseline() == [[OPEN + timedelta(minutes=120), None]]


def test_day_candles_cover_the_latest_session_and_count_each_bar_once(admin):
    def bar(end, close):
        start = (OPEN + timedelta(minutes=end - 5)).isoformat()
        return {"AAPL": {"bar_start": start, "close": close}, "MSFT": None}

    with writer() as connection:
        publish(connection, payload(5, bars=bar(5, 10.0)))
        publish(connection, payload(10, bars=bar(10, 12.0)))
        publish(connection, payload(30, bars=bar(30, 9.0)))
        # The same stale bar again, then the first bar of the next half hour.
        publish(connection, payload(35, bars=bar(30, 9.0)))
        publish(connection, payload(40, bars=bar(35, 11.0)))
    rows = admin.run(
        "SELECT symbol, slot, starts_at, open, high, low, close"
        " FROM public.private_day_candles ORDER BY slot",
    )
    assert rows == [
        ["AAPL", 0, OPEN, 10, 12, 9, 9],
        ["AAPL", 1, OPEN + timedelta(minutes=30), 11, 11, 11, 11],
    ]


def test_opening_range_covers_only_fresh_prices_up_to_ten(admin):
    connection = writer()
    # Published in time order. The 20-minute sweep carries an old, far lower bar.
    old = {"bar_start": (OPEN + timedelta(minutes=5)).isoformat(), "close": 50.0}
    publish(connection, payload(5, 101.5))
    publish(connection, payload(20, bars={"AAPL": old, "MSFT": None}))
    publish(connection, payload(30, 99.0))
    publish(connection, payload(35, 150.0))
    connection.close()
    assert admin.run("SELECT symbol, low, high, prices FROM public.private_opening_range") == [
        ["AAPL", Decimal("99.0"), Decimal("101.5"), 2],
    ]


def test_close_diary_is_written_near_the_close_and_read_only_by_the_owner(admin):
    opens = OPEN + timedelta(days=3)
    later = publish_snapshot.Session(opens, opens.replace(hour=16, minute=0), "b" * 64)

    def sweep(session, minutes, closes):
        cutoff = session.opened + timedelta(minutes=minutes)
        start = (cutoff - timedelta(minutes=1)).isoformat()
        bars = {symbol: {"bar_start": start, "close": close} for symbol, close in closes.items()}
        return publish_snapshot.build_payload(bars, cutoff, sum(map(bool, bars.values())), session)

    def diary():
        return admin.run("SELECT session_date::text, summary FROM public.private_close_diary")

    connection = writer()
    publish(connection, sweep(SESSION, 390, {"AA": 100.0, "BB": 100.0, "CC": 100.0}))
    # The first session has nothing to compare with.
    assert diary() == []
    publish(connection, sweep(later, 5, {"AA": 90.0, "BB": 90.0, "CC": 90.0}))
    assert diary() == []  # The open is not a close.
    publish(connection, sweep(later, 380, {"AA": 101.0, "BB": 99.0, "CC": 100.0}))
    assert "1 of 3 stocks were up" in diary()[0][1]
    publish(connection, sweep(later, 390, {"AA": 102.0, "BB": 103.0, "CC": 99.5}))
    connection.close()
    [[day, summary]] = diary()
    assert day == LATER_DAY
    assert summary.startswith("At 4:00 PM ET, 2 of 3 stocks were up, 1 down and 0 unchanged")
    assert summary.endswith(
        "The median move was +2.00%. Biggest rises: BB +3.00%, AA +2.00%. "
        "Biggest falls: CC -0.50%.",
    )
    for user, seen in ((OWNER, 1), (OTHER, 0)):
        claims = json.dumps({"sub": user, "aal": "aal2", "role": "authenticated"})
        admin.run("BEGIN")
        try:
            admin.run("SET LOCAL ROLE authenticated")
            admin.run("SELECT set_config('request.jwt.claims', :claims, true)", claims=claims)
            assert len(diary()) == seen
        finally:
            admin.run("ROLLBACK")


def test_a_failing_close_diary_never_costs_the_sweep(admin):
    connection = writer()
    publish(connection, payload(390))
    later = publish_snapshot.Session(
        OPEN + timedelta(days=3),
        CLOSE + timedelta(days=3),
        "b" * 64,
    )
    cutoff = later.closed
    bars = {"AAPL": {"bar_start": (cutoff - timedelta(minutes=1)).isoformat(), "close": 1.0}}
    admin.run("ALTER TABLE private_prices.close_diary ADD CONSTRAINT broken CHECK (false)")
    try:
        body = publish_snapshot.build_payload(bars, cutoff, 1, later)
        assert publish(connection, body) == "published"
    finally:
        admin.run("ALTER TABLE private_prices.close_diary DROP CONSTRAINT broken")
        connection.close()
    assert cutoffs(admin)[-1] == cutoff


def test_change_baselines_are_first_sweep_and_previous_close(admin):
    opens = OPEN + timedelta(days=3)
    later = publish_snapshot.Session(opens, CLOSE + timedelta(days=3), "b" * 64)
    connection = writer()
    for minutes in (5, 10):
        publish(connection, payload(minutes))
    for minutes in (5, 10):
        cutoff = opens + timedelta(minutes=minutes)
        publish(connection, publish_snapshot.build_payload({"AAPL": None}, cutoff, 0, later))
    connection.close()
    found = admin.run("SELECT screen, cutoff FROM public.private_change_baselines ORDER BY screen")
    assert found == [
        ["close", OPEN + timedelta(minutes=10)],
        ["movers", opens + timedelta(minutes=5)],
    ]


def test_writer_reads_the_morning_brief_moves(admin):
    connection = writer()
    query = "SELECT private_prices.morning_brief(CAST(:day AS date))"
    empty = json.loads(connection.run(query, day=DAY)[0][0])
    assert empty["session_date"] is None
    assert empty["gainers"] == []
    bar = {"bar_start": (OPEN + timedelta(minutes=4)).isoformat(), "close": 100}
    publish(
        connection,
        publish_snapshot.build_payload({"AAA": bar}, OPEN + timedelta(minutes=5), 1, SESSION),
    )
    opens = OPEN + timedelta(days=3)
    later = publish_snapshot.Session(opens, opens.replace(hour=16), SESSION.universe_sha256)
    bar = {"bar_start": (opens + timedelta(minutes=4)).isoformat(), "close": 110}
    publish(
        connection,
        publish_snapshot.build_payload({"AAA": bar}, opens + timedelta(minutes=5), 1, later),
    )
    day = (opens + timedelta(days=1)).date()
    moves = json.loads(connection.run(query, day=day)[0][0])
    assert (moves["up"], moves["down"], moves["losers"]) == (1, 0, [])
    assert moves["gainers"] == [{"symbol": "AAA", "close": 110, "change": 10.0}]
    connection.close()
    with pytest.raises(pg8000.exceptions.DatabaseError):
        admin.run("SET ROLE authenticated; SELECT private_prices.morning_brief(now()::date)")
    admin.run("RESET ROLE")


def run_as(admin, user, aal, sql, role="authenticated"):
    """Run ``sql`` as PostgREST would for this signed-in user."""
    claims = json.dumps({"sub": user, "aal": aal, "role": role})
    admin.run("BEGIN")
    try:
        admin.run(f"SET LOCAL ROLE {role}")
        admin.run("SELECT set_config('request.jwt.claims', :claims, true)", claims=claims)
        rows = admin.run(sql)
        admin.run("COMMIT")
    except pg8000.exceptions.DatabaseError:
        admin.run("ROLLBACK")
        raise
    return rows


def test_the_brief_lists_the_watched_tickers_moves(admin):
    admin.run(
        "TRUNCATE private_prices.snapshot, private_prices.email_watchlist, private_prices.splits",
    )
    connection = writer()
    opens = OPEN + timedelta(days=3)
    later = publish_snapshot.Session(opens, opens.replace(hour=16), SESSION.universe_sha256)
    for start, session, closes in (
        (OPEN, SESSION, {"AAA": 100, "BBB": 100, "CCC": 100, "SPLT": 300}),
        (opens, later, {"AAA": 110, "BBB": 90, "CCC": None, "SPLT": 101}),
    ):
        bars = {
            symbol: close
            and {"bar_start": (start + timedelta(minutes=4)).isoformat(), "close": close}
            for symbol, close in closes.items()
        }
        priced = sum(close is not None for close in closes.values())
        publish(
            connection,
            publish_snapshot.build_payload(bars, start + timedelta(minutes=5), priced, session),
        )
    day = (opens + timedelta(days=1)).date()
    query = "SELECT private_prices.morning_brief(CAST(:day AS date))"
    assert json.loads(connection.run(query, day=day)[0][0])["watch"] == []
    admin.run(
        "INSERT INTO private_prices.splits (rows) VALUES (jsonb_build_array(jsonb_build_object("
        "'symbol', 'SPLT', 'ex_date', CAST(:day AS text), 'old_rate', 1, 'new_rate', 3)))",
        day=opens.date().isoformat(),
    )
    admin.run(
        "INSERT INTO private_prices.email_watchlist (device, symbols) VALUES "
        "(gen_random_uuid(), ARRAY['BBB', 'ZZZ', 'CCC', 'SPLT', 'AAA', 'AAA'])",
    )
    moves = json.loads(connection.run(query, day=day)[0][0])
    assert moves["watch"] == [
        {"symbol": "AAA", "close": 110, "change": 10.0},
        {"symbol": "SPLT", "close": 101, "change": 1.0},
        {"symbol": "BBB", "close": 90, "change": -10.0},
        {"symbol": "CCC", "close": None, "change": None},
        {"symbol": "ZZZ", "close": None, "change": None},
    ]
    # The market lines restate the split too.
    assert [move["symbol"] for move in moves["losers"]] == ["BBB"]
    with pytest.raises(pg8000.exceptions.DatabaseError):
        connection.run("SELECT * FROM private_prices.email_watchlist")
    connection.close()


def insider_row(symbol, totals=None, **changes: object):
    trade = {
        "name": "Made Up Person",
        "kind": "sale",
        "date": "2026-12-09",
        "filed": "2026-12-11",
        "shares": 100,
        "price": 10.5,
    }
    return {
        "symbol": symbol,
        "items": [trade | changes],
        "totals": {"buys": 0, "bought": 0, "sales": 1, "sold": 1050} | (totals or {}),
    }


def test_writer_replaces_insider_trades_and_cannot_read_them(admin):
    connection = writer()
    publish(connection, payload(5))
    query = "SELECT private_prices.publish_insiders(CAST(:body AS jsonb))"
    first = [insider_row("AAPL"), insider_row("MSFT")]
    assert connection.run(query, body=json.dumps(first))[0][0] == "published"
    # Left out means unanswered: the row stays. Off the snapshot means dropped.
    empty = {"buys": 0, "bought": 0, "sales": 0, "sold": 0}
    later = [{"symbol": "MSFT", "items": [], "totals": empty}, insider_row("ZZZ")]
    assert connection.run(query, body=json.dumps(later))[0][0] == "published"
    assert connection.run(query, body=json.dumps([later[0]]))[0][0] == "published"
    good = insider_row("AAPL")
    for bad in (
        [],
        {},
        first[::-1],
        ["AAPL"],
        [good | {"extra": 1}],
        [good | {"symbol": "aapl"}],
        [good | {"items": {}}],
        [good | {"items": good["items"] * 6}],
        [good | {"items": ["AAPL"]}],
        [good | {"totals": []}],
        [good | {"totals": {"buys": 0}}],
        [insider_row("AAPL", totals={"sold": -1})],
        [insider_row("AAPL", totals={"sold": "1"})],
        [insider_row("AAPL", totals={"extra": 1})],
        [insider_row("AAPL", name="")],
        [insider_row("AAPL", name="x" * 101)],
        [insider_row("AAPL", name=None)],
        [insider_row("AAPL", kind="award")],
        [insider_row("AAPL", date="soon")],
        [insider_row("AAPL", filed=None)],
        [insider_row("AAPL", shares=0)],
        [insider_row("AAPL", shares="1")],
        [insider_row("AAPL", price=-1)],
        [insider_row("AAPL", price=None)],
        [insider_row("AAPL", extra=1)],
    ):
        with pytest.raises(pg8000.exceptions.DatabaseError) as error:
            connection.run(query, body=json.dumps(bad))
        assert "AAPL" not in str(error.value)
        assert "Made Up" not in str(error.value)
    with pytest.raises(pg8000.exceptions.DatabaseError, match="permission denied"):
        connection.run("SELECT * FROM private_prices.insiders")
    connection.close()
    stored = admin.run(
        "SELECT symbol, jsonb_array_length(items), totals ->> 'sales'"
        " FROM private_prices.insiders ORDER BY 1",
    )
    assert stored == [["AAPL", 1, "1"], ["MSFT", 0, "0"]]


def test_only_the_owner_with_mfa_stores_the_email_watchlist(admin):
    as_user = partial(run_as, admin)
    admin.run("TRUNCATE private_prices.email_watchlist")
    mine, theirs = "3" * 8 + "-3333-3333-3333-" + "3" * 12, "4" * 8 + "-4444-4444-4444-" + "4" * 12
    upsert = (
        "INSERT INTO public.private_email_watchlist (id, device, symbols) "
        "VALUES (true, '{device}', {symbols}) ON CONFLICT (id) DO UPDATE "
        "SET device = excluded.device, symbols = excluded.symbols"
    )
    read = "SELECT device::text, symbols FROM public.private_email_watchlist"
    as_user(OWNER, "aal2", upsert.format(device=mine, symbols="ARRAY['AAA', 'BRK.B']"))
    # A second device takes over the one row, and the first one's update then matches nothing.
    as_user(OWNER, "aal2", upsert.format(device=theirs, symbols="'{}'::text[]"))
    update = (
        "UPDATE public.private_email_watchlist SET symbols = ARRAY['CCC'] "  # noqa: S608
        f"WHERE device = '{mine}' RETURNING device"
    )
    assert as_user(OWNER, "aal2", update) == []
    assert as_user(OWNER, "aal2", read) == [[theirs, []]]
    for user, level in ((OWNER, "aal1"), (OTHER, "aal2")):
        assert as_user(user, level, read) == []
        with pytest.raises(pg8000.exceptions.DatabaseError):
            as_user(user, level, upsert.format(device=mine, symbols="ARRAY['AAA']"))
        as_user(user, level, "DELETE FROM public.private_email_watchlist")
    assert len(as_user(OWNER, "aal2", read)) == 1
    many = "ARRAY(SELECT 'A' || n FROM generate_series(1, {}) AS n)"
    as_user(OWNER, "aal2", upsert.format(device=mine, symbols=many.format(200)))
    for bad in (
        many.format(201),
        "ARRAY['aaa']",
        "ARRAY['AAA', NULL]",
        "ARRAY['']",
        "ARRAY['A;B']",
    ):
        with pytest.raises(pg8000.exceptions.DatabaseError):
            as_user(OWNER, "aal2", upsert.format(device=mine, symbols=bad))
    as_user(OWNER, "aal2", f"DELETE FROM public.private_email_watchlist WHERE device = '{mine}'")  # noqa: S608
    assert as_user(OWNER, "aal2", read) == []


def test_move_baselines_compare_the_latest_pair_with_earlier_ones(admin):
    connection = writer()
    # 9:40 to 9:45 moves 1%, 9:45 to 9:50 none; 10:00 is a missed sweep's gap; 10:05 moves 2%.
    for minutes, close in ((10, 100.0), (15, 101.0), (20, 101.0), (30, 100.0), (35, 102.0)):
        publish(connection, payload(minutes, close))
    connection.close()
    rows = admin.run(
        "SELECT symbol, cutoff, move, usual, samples FROM public.private_move_baselines",
    )
    [(symbol, cutoff, move, usual, samples)] = rows
    assert (symbol, cutoff, samples) == ("AAPL", OPEN + timedelta(minutes=35), 2)
    assert move == pytest.approx(2.0)
    assert usual == pytest.approx(0.5)


def test_writer_reads_only_weekly_counts(admin):
    connection = writer()
    publish(connection, payload(5))
    publish(connection, payload(10))
    connection.run(
        "SELECT private_prices.record_collector_day(CAST(:day AS date), 'universe_invalid')",
        day=LATER_DAY,
    )
    query = "SELECT private_prices.sweep_counts(CAST(:first AS date), CAST(:last AS date))"
    day = OPEN.date()
    counts = json.loads(connection.run(query, first=day, last=day + timedelta(days=4))[0][0])
    assert counts[day.isoformat()] == {"stored": 2, "status": None}
    assert counts[LATER_DAY] == {"stored": 0, "status": "universe_invalid"}
    assert connection.run(query, first="2027-01-04", last="2027-01-08")[0][0] == "{}"
    connection.close()
    with pytest.raises(pg8000.exceptions.DatabaseError):
        admin.run(
            "SET ROLE authenticated; SELECT private_prices.sweep_counts(now()::date, now()::date)",
        )
    admin.run("RESET ROLE")


def test_writer_reads_the_weekend_recap_moves(admin):
    connection = writer()
    query = "SELECT private_prices.weekend_recap(CAST(:first AS date), CAST(:last AS date))"
    opens = OPEN + timedelta(days=3)
    week = {"first": opens.date(), "last": opens.date() + timedelta(days=4)}
    empty = json.loads(connection.run(query, **week)[0][0])
    assert empty["session_date"] is None
    assert empty["gainers"] == []
    later = publish_snapshot.Session(opens, opens.replace(hour=16), SESSION.universe_sha256)
    for session, start, close in ((SESSION, OPEN, 100), (later, opens, 90)):
        bar = {"bar_start": (start + timedelta(minutes=4)).isoformat(), "close": close}
        cutoff = start + timedelta(minutes=5)
        publish(connection, publish_snapshot.build_payload({"AAA": bar}, cutoff, 1, session))
    moves = json.loads(connection.run(query, **week)[0][0])
    assert (moves["prior_date"], moves["down"], moves["gainers"]) == (DAY, 1, [])
    assert moves["losers"] == [{"symbol": "AAA", "close": 90, "change": -10.0}]
    connection.close()
    with pytest.raises(pg8000.exceptions.DatabaseError):
        admin.run(
            "SET ROLE authenticated; SELECT private_prices.weekend_recap(now()::date, now()::date)",
        )
    admin.run("RESET ROLE")


def test_writer_reads_the_monthly_recap_moves_and_sectors(admin):
    connection = writer()
    query = "SELECT private_prices.monthly_recap(CAST(:first AS date), CAST(:last AS date))"
    admin.run(
        load_reference.reference_sql(["AAA"], {"AAA": ("Made Up Co", "Energy")}, "2026-12-01"),
    )
    month = {"first": OPEN.date().replace(day=1), "last": OPEN.date().replace(day=31)}
    opens = OPEN + timedelta(days=3)
    later = publish_snapshot.Session(opens, opens.replace(hour=16), SESSION.universe_sha256)
    moves = None
    for session, start, close in ((SESSION, OPEN, 100), (later, opens, 110)):
        bar = {"bar_start": (start + timedelta(minutes=4)).isoformat(), "close": close}
        cutoff = start + timedelta(minutes=5)
        publish(connection, publish_snapshot.build_payload({"AAA": bar}, cutoff, 1, session))
        moves = json.loads(connection.run(query, **month)[0][0])
        if session is SESSION:
            # One stored day has nothing to compare against.
            assert (moves["start_date"], moves["gainers"]) == (None, [])
    assert (moves["start_date"], moves["stored_days"], moves["up"]) == (DAY, 2, 1)
    assert moves["gainers"] == [{"symbol": "AAA", "close": 110, "change": 10.0}]
    assert moves["sectors"] == [{"sector": "Energy", "change": 10.0}]
    connection.close()
    admin.run("DELETE FROM private_prices.reference WHERE symbol = 'AAA'")
    with pytest.raises(pg8000.exceptions.DatabaseError):
        admin.run(
            "SET ROLE authenticated; SELECT private_prices.monthly_recap(now()::date, now()::date)",
        )
    admin.run("RESET ROLE")


def fundamentals_row(symbol, **values: object):
    empty = dict.fromkeys(
        ("market_cap", "pe_ratio", "eps", "dividend_yield", "week52_high", "week52_low"),
    )
    return {"symbol": symbol} | empty | values


def test_writer_stores_company_figures_and_still_takes_old_rows(admin):
    connection = writer()
    publish(connection, payload(5))
    query = "SELECT private_prices.publish_fundamentals(CAST(:body AS jsonb))"
    figures = {"revenue_growth": -12.5, "net_margin": 0, "debt_to_equity": 0}
    body = [
        fundamentals_row("AAPL", **figures),
        fundamentals_row(
            "MSFT",
            **figures | {"revenue_growth": None, "net_margin": -300, "debt_to_equity": None},
        ),
    ]
    assert connection.run(query, body=json.dumps(body))[0][0] == "published"
    stored = "SELECT revenue_growth, net_margin, debt_to_equity FROM private_prices.fundamentals"
    assert admin.run(stored + " ORDER BY symbol") == [[-12.5, 0, 0], [None, -300, None]]
    row = fundamentals_row("AAPL", **figures)
    for bad in (
        [row | {"debt_to_equity": -1}],
        [row | {"revenue_growth": "1"}],
        [row | {"net_margin": True}],
        [fundamentals_row("AAPL", revenue_growth=1)],
        [fundamentals_row("AAPL", revenue_growth=1, net_margin=1)],
        [fundamentals_row("AAPL") | {"a": 1, "b": 2, "c": 3}],
        [row | {"extra": 1}],
        ["AAPL"],
    ):
        with pytest.raises(pg8000.exceptions.DatabaseError, match="invalid") as error:
            connection.run(query, body=json.dumps(bad))
        assert "AAPL" not in str(error.value)
    # A collector that has not redeployed sends the old seven fields.
    assert connection.run(query, body=json.dumps([fundamentals_row("AAPL")]))[0][0] == "published"
    assert admin.run(stored + " WHERE symbol = 'AAPL'") == [[None, None, None]]
    connection.close()


def test_a_sent_email_stays_sent(admin):
    connection = writer()
    query = (
        "SELECT private_prices.record_email("
        "'morning_brief', CAST(:day AS date), CAST(:sent AS boolean))"
    )
    for sent in ("false", "true", "false"):
        connection.run(query, day=DAY, sent=sent)
    with pytest.raises(pg8000.exceptions.DatabaseError, match="permission denied"):
        connection.run("SELECT * FROM private_prices.email_log")
    connection.close()
    assert admin.run("SELECT sent FROM private_prices.email_log") == [[True]]


def test_writer_replaces_fundamentals_and_reads_only_tickers(admin):
    connection = writer()
    assert connection.run("SELECT private_prices.snapshot_symbols()")[0][0] == "[]"
    publish(connection, payload(5))
    symbols = json.loads(connection.run("SELECT private_prices.snapshot_symbols()")[0][0])
    assert symbols == ["AAPL", "MSFT"]
    query = "SELECT private_prices.publish_fundamentals(CAST(:body AS jsonb))"
    first = [fundamentals_row("AAPL", market_cap=10, pe_ratio=-2), fundamentals_row("MSFT")]
    assert connection.run(query, body=json.dumps(first))[0][0] == "published"
    # Left out means unanswered: the row stays. Off the snapshot means dropped.
    later = [first[1], fundamentals_row("ZZZ")]
    assert connection.run(query, body=json.dumps(later))[0][0] == "published"
    assert connection.run(query, body=json.dumps([first[1]]))[0][0] == "published"
    for bad in (
        [],
        first[::-1],
        [first[0], first[0]],
        [fundamentals_row("AAPL", market_cap=0)],
        [fundamentals_row("AAPL", pe_ratio="1")],
        [fundamentals_row("AAPL") | {"extra": 1}],
    ):
        with pytest.raises(pg8000.exceptions.DatabaseError, match="invalid") as error:
            connection.run(query, body=json.dumps(bad))
        assert "AAPL" not in str(error.value)
    with pytest.raises(pg8000.exceptions.DatabaseError, match="permission denied"):
        connection.run("SELECT * FROM private_prices.fundamentals")
    connection.close()
    stored = admin.run("SELECT symbol, pe_ratio FROM private_prices.fundamentals ORDER BY 1")
    assert stored == [["AAPL", -2], ["MSFT", None]]


def test_writer_replaces_the_earnings_window(admin):
    connection = writer()
    query = "SELECT private_prices.publish_earnings(CAST(:body AS jsonb))"
    row = {"symbol": "AAPL", "date": "2026-12-15", "hour": "amc"}
    window = {"from": "2026-12-14", "to": "2026-12-27", "rows": [row]}
    assert connection.run(query, body=json.dumps(window))[0][0] == "published"
    assert connection.run(query, body=json.dumps(window | {"rows": []}))[0][0] == "published"
    for bad in (
        [],
        {"rows": []},
        window | {"rows": [row | {"date": "2027-01-04"}]},
        window | {"rows": [row | {"hour": "soon"}]},
        window | {"rows": [row | {"extra": 1}]},
    ):
        with pytest.raises(pg8000.exceptions.DatabaseError, match="invalid") as error:
            connection.run(query, body=json.dumps(bad))
        assert "AAPL" not in str(error.value)
    with pytest.raises(pg8000.exceptions.DatabaseError, match="permission denied"):
        connection.run("SELECT * FROM private_prices.earnings")
    connection.close()
    assert admin.run("SELECT rows FROM private_prices.earnings") == [[[]]]


def test_writer_replaces_the_dividends(admin):
    connection = writer()
    query = "SELECT private_prices.publish_dividends(CAST(:body AS jsonb))"
    row = {
        "symbol": "AAPL",
        "ex_date": "2027-01-06",
        "payable_date": None,
        "rate": 0.27,
        "special": False,
    }
    assert connection.run(query, body=json.dumps([row, row]))[0][0] == "published"
    assert connection.run(query, body=json.dumps([row]))[0][0] == "published"
    for bad in (
        None,
        [],
        {},
        [row | {"rate": 0}],
        [row | {"rate": "0.27"}],
        [row | {"ex_date": "soon"}],
        [row | {"payable_date": 5}],
        [row | {"special": None}],
        [row | {"extra": 1}],
        [row, "AAPL"],
    ):
        with pytest.raises(pg8000.exceptions.DatabaseError, match="invalid") as error:
            connection.run(query, body=json.dumps(bad))
        assert "AAPL" not in str(error.value)
    with pytest.raises(pg8000.exceptions.DatabaseError, match="permission denied"):
        connection.run("SELECT * FROM private_prices.dividends")
    connection.close()
    assert admin.run("SELECT rows FROM private_prices.dividends") == [[[row]]]


def index_rows(**changes: object):
    row = {"price": 101.5, "previous": 100, "day": DAY, "as_of": f"{DAY}T16:27:04+00:00"}
    return [
        {"symbol": symbol, **row, **(changes if symbol == "QQQ" else {})}
        for symbol in ("SPY", "QQQ", "DIA")
    ]


def test_writer_replaces_the_index_funds(admin):
    connection = writer()
    query = "SELECT private_prices.publish_indexes(CAST(:body AS jsonb))"
    assert connection.run(query, body=json.dumps(index_rows(price=90)))[0][0] == "published"
    assert connection.run(query, body=json.dumps(index_rows()))[0][0] == "published"
    good = index_rows()
    for bad in (
        None,
        [],
        {},
        good[:2],
        [*good, good[0]],
        [good[0], good[0], good[2]],
        [good[0], good[1], "DIA"],
        index_rows(symbol="AAPL"),
        index_rows(price=0),
        index_rows(previous=-1),
        index_rows(price="101"),
        index_rows(previous=None),
        index_rows(day="soon"),
        index_rows(as_of="soon"),
        index_rows(as_of=f"{DAY}T16:27:04"),
        index_rows(extra=1),
    ):
        with pytest.raises(pg8000.exceptions.DatabaseError, match="invalid") as error:
            connection.run(query, body=json.dumps(bad))
        assert "AAPL" not in str(error.value)
    with pytest.raises(pg8000.exceptions.DatabaseError, match="permission denied"):
        connection.run("SELECT * FROM private_prices.indexes")
    connection.close()
    assert admin.run("SELECT rows FROM private_prices.indexes") == [[good]]


def test_the_index_funds_row_also_takes_the_rate_oil_and_gold_funds(admin):
    connection = writer()
    query = "SELECT private_prices.publish_indexes(CAST(:body AS jsonb))"
    row = index_rows()[0]
    every = index_rows() + [row | {"symbol": symbol} for symbol in ("TLT", "USO", "GLD")]
    tlt, uso, gld = every[3:]
    for good in (index_rows(), [*index_rows(), gld], every):
        assert connection.run(query, body=json.dumps(good))[0][0] == "published"
    for bad in (
        [*every, tlt],
        [*index_rows(), tlt, tlt],
        # An outside fund never stands in for an index fund.
        [*every[:2], tlt],
        [*every[:2], tlt, uso, gld],
        [tlt, uso, gld],
        [*index_rows(), row | {"symbol": "AAPL"}],
        [*index_rows(), tlt | {"price": 0}],
        [*index_rows(), tlt | {"price": "90"}],
        [*index_rows(), {"symbol": "TLT"}],
    ):
        with pytest.raises(pg8000.exceptions.DatabaseError, match="invalid") as error:
            connection.run(query, body=json.dumps(bad))
        assert "AAPL" not in str(error.value)
    connection.close()
    assert admin.run("SELECT rows FROM private_prices.indexes") == [[every]]
    assert run_as(admin, OWNER, "aal2", "SELECT rows FROM public.private_indexes") == [[every]]


def premarket_row(symbol="AAPL", **changes: object):
    return {
        "symbol": symbol,
        "price": 101.5,
        "previous": 100,
        "as_of": "2027-01-04T08:14:00-05:00",
    } | changes


def test_the_writer_replaces_premarket_prices_only_through_the_function(admin):
    admin.run("TRUNCATE private_prices.premarket")
    connection = writer()
    query = "SELECT private_prices.publish_premarket(CAST(:body AS jsonb))"

    def publish(day="2027-01-04", rows=None):
        body = {"day": day, "rows": [premarket_row()] if rows is None else rows}
        return connection.run(query, body=json.dumps(body))[0][0]

    assert publish() == "published"
    good = [premarket_row(), premarket_row("BRK-B", price=0.5)]
    assert publish(rows=good) == "published"
    # An earlier day never replaces a newer one.
    earlier = [premarket_row(as_of="2026-12-31T08:14:00-05:00")]
    assert publish("2026-12-31", earlier) == "stale"
    row = premarket_row()
    for rows in (
        [],
        [row, row],
        [premarket_row(f"S{n}") for n in range(701)],
        [row | {"price": 0}],
        [row | {"price": -1}],
        [row | {"price": "101"}],
        [row | {"previous": 0}],
        [row | {"previous": None}],
        [row | {"symbol": "lower"}],
        [row | {"symbol": ""}],
        [row | {"symbol": "TOOLONGTICKER"}],
        [row | {"as_of": "2027-01-04T08:14:00"}],
        [row | {"as_of": "soon"}],
        # A price from another day than the payload's.
        [row | {"as_of": "2026-12-31T08:14:00-05:00"}],
        [row | {"extra": 1}],
        [{"symbol": "AAPL"}],
        ["AAPL"],
        {"symbol": "AAPL"},
    ):
        with pytest.raises(pg8000.exceptions.DatabaseError, match="invalid") as error:
            publish(rows=rows)
        assert "AAPL" not in str(error.value)
    for body in (
        None,
        [],
        {},
        {"rows": [row]},
        {"day": "2027-01-04"},
        {"day": "soon", "rows": [row]},
        {"day": "2027-13-01", "rows": [row]},
    ):
        with pytest.raises(pg8000.exceptions.DatabaseError, match="invalid"):
            connection.run(query, body=json.dumps(body))
    with pytest.raises(pg8000.exceptions.DatabaseError, match="permission denied"):
        connection.run("SELECT * FROM private_prices.premarket")
    connection.close()
    assert admin.run("SELECT CAST(day AS text), rows FROM private_prices.premarket") == [
        ["2027-01-04", good],
    ]
    stored = run_as(admin, OWNER, "aal2", "SELECT rows FROM public.private_premarket")
    assert stored == [[good]]


def test_volume_keeps_each_sessions_newest_totals(admin):
    connection = writer()
    query = (
        "SELECT private_prices.publish_volume("
        "CAST(:day AS date), CAST(:cutoff AS timestamptz), CAST(:volumes AS jsonb))"
    )

    def store(minutes, volumes, day=DAY):
        cutoff = (OPEN + timedelta(minutes=minutes)).isoformat()
        return connection.run(query, day=day, cutoff=cutoff, volumes=json.dumps(volumes))[0][0]

    for minutes in (5, 10):
        publish(connection, payload(minutes))
    old = OPEN.date() - timedelta(days=91)
    admin.run(
        "INSERT INTO private_prices.day_volume VALUES (CAST(:day AS date), now(), '{}')",
        day=old.isoformat(),
    )
    assert store(10, {"AAPL": 900}) == "stored"
    assert store(5, {"AAPL": 400}) == "stored"  # A late retry never moves the totals back.
    for bad in ({"aapl": 1}, {"AAPL": -1}, {"AAPL": 1.5}, {"AAPL": "1"}, [1]):
        with pytest.raises(pg8000.exceptions.DatabaseError, match="invalid volumes"):
            store(10, bad)
    with pytest.raises(pg8000.exceptions.DatabaseError, match="no snapshot"):
        store(10, {"AAPL": 1}, day=LATER_DAY)
    with pytest.raises(pg8000.exceptions.DatabaseError, match="permission denied"):
        connection.run("SELECT * FROM private_prices.day_volume")
    connection.close()
    found = admin.run("SELECT session_date, volumes FROM private_prices.day_volume ORDER BY 1")
    assert found == [[OPEN.date(), {"AAPL": 900}]]


def test_volume_marks_keep_the_first_total_after_each_half_hour(admin):
    connection = writer()
    query = (
        "SELECT private_prices.publish_volume("
        "CAST(:day AS date), CAST(:cutoff AS timestamptz), CAST(:volumes AS jsonb))"
    )
    old = OPEN.date() - timedelta(days=36)
    admin.run(
        "INSERT INTO private_prices.volume_mark VALUES (CAST(:day AS date), '10:00', now(), '{}')",
        day=old.isoformat(),
    )
    # OPEN is 9:30 Eastern. 9:35 is before the first mark; 10:00 and 10:30 count, and so
    # does a sweep a little late. 10:10 and 16:30 are not near a mark.
    for minutes, shares in ((5, 1), (30, 2), (35, 3), (40, 4), (64, 5), (390, 6), (420, 7)):
        publish(connection, payload(minutes))
        cutoff = (OPEN + timedelta(minutes=minutes)).isoformat()
        volumes = json.dumps({"AAPL": shares})
        assert connection.run(query, day=DAY, cutoff=cutoff, volumes=volumes)[0][0] == "stored"
    with pytest.raises(pg8000.exceptions.DatabaseError, match="permission denied"):
        connection.run("SELECT * FROM private_prices.volume_mark")
    connection.close()
    found = admin.run(
        "SELECT session_date, CAST(mark AS text), volumes FROM private_prices.volume_mark"
        " ORDER BY 1, 2",
    )
    assert found == [
        [OPEN.date(), "10:00:00", {"AAPL": 2}],
        [OPEN.date(), "10:30:00", {"AAPL": 5}],
        [OPEN.date(), "16:00:00", {"AAPL": 6}],
    ]


def test_price_doubts_follow_each_tickers_latest_check(admin):
    connection = writer()
    query = "SELECT private_prices.publish_price_check(CAST(:body AS jsonb))"

    def check(minutes, **differs: bool):
        stamp = (OPEN + timedelta(minutes=minutes)).isoformat()
        body = [
            {"symbol": symbol, "bar_start": stamp, "differs": value}
            for symbol, value in differs.items()
        ]
        return connection.run(query, body=json.dumps(body))[0][0]

    def marked():
        return admin.run("SELECT symbol FROM private_prices.price_doubt ORDER BY 1")

    assert check(10, AAPL=True, MSFT=True) == "stored"
    check(5, AAPL=False)  # A late, older answer changes nothing.
    assert marked() == [["AAPL"], ["MSFT"]]
    check(15, AAPL=False)
    assert marked() == [["MSFT"]]
    for bad in (None, {}, [1], [{"symbol": "aapl", "bar_start": "x", "differs": True}], [{}]):
        with pytest.raises(pg8000.exceptions.DatabaseError, match="invalid price check"):
            connection.run(query, body=json.dumps(bad))
    with pytest.raises(pg8000.exceptions.DatabaseError, match="permission denied"):
        connection.run("SELECT * FROM private_prices.price_doubt")
    connection.close()


def test_writer_publishes_and_replays_but_cannot_touch_tables(admin):
    connection = writer()
    first = payload(5)
    assert publish(connection, first) == "published"
    assert publish(connection, first) == "duplicate"
    for statement in (
        "SELECT * FROM private_prices.snapshot",
        "DELETE FROM private_prices.snapshot",
        "SELECT * FROM public.latest_private_snapshot",
    ):
        with pytest.raises(pg8000.exceptions.DatabaseError, match="permission denied"):
            connection.run(statement)
    connection.run(
        "SELECT private_prices.record_collector_day(CAST(:day AS date), 'collecting')",
        day=DAY,
    )
    connection.close()
    row = admin.run("SELECT symbol_count, fresh, missing, rows FROM private_prices.snapshot")[0]
    assert row[:3] == [2, 1, 1]
    assert row[3][0] == {"symbol": "AAPL", "close": 101.5, "bar_end": first["cutoff"]}


@pytest.mark.parametrize(
    ("change", "error"),
    [
        (lambda body: body["rows"].reverse(), "unsorted"),
        (lambda body: body["rows"][0].update(close=0), "invalid price row"),
        (lambda body: body["rows"][0].update(close="1.0"), "invalid price row"),
        (lambda body: body["rows"][1].update(close=5.0), "invalid price row"),
        (
            lambda body: body["rows"][0].update(bar_end=(OPEN + timedelta(minutes=6)).isoformat()),
            "invalid price row",
        ),
        (lambda body: body["rows"][0].update(symbol="aapl"), "invalid row"),
        # A renamed key leaves the count right but the required name missing.
        (lambda body: body["rows"][0].update(price=body["rows"][0].pop("close")), "invalid row"),
        (lambda body: body.update(fresh_count=body.pop("fresh")), "invalid snapshot payload"),
        (lambda body: body.update(fresh=2), "invalid fresh count"),
        (lambda body: body.update(cutoff=(CLOSE + timedelta(minutes=5)).isoformat()), "check"),
        (lambda body: body.update(extra=True), "invalid snapshot payload"),
    ],
)
def test_publish_rejects_invalid_snapshots(admin, change, error):
    body = payload(5)
    change(body)
    connection = writer()
    with pytest.raises(pg8000.exceptions.DatabaseError, match=error):
        publish(connection, body)
    connection.close()
    assert cutoffs(admin) == []


def test_rejected_price_row_does_not_name_its_ticker(admin):
    body = payload(5, close=0)
    connection = writer()
    with pytest.raises(pg8000.exceptions.DatabaseError, match="invalid price row") as error:
        publish(connection, body)
    connection.close()
    assert "AAPL" not in str(error.value)
    assert cutoffs(admin) == []


def test_writer_role_has_limits_and_the_migrator_keeps_no_owner_rights(admin):
    connection = writer()
    settings = [
        connection.run(f"SHOW {name}")[0][0]
        for name in ("statement_timeout", "idle_in_transaction_session_timeout")
    ]
    connection.close()
    assert settings == ["10s", "30s"]
    limit = admin.run("SELECT rolconnlimit FROM pg_roles WHERE rolname = 'stock_vision_writer'")
    assert limit == [[5]]
    owner = admin.run(
        "SELECT pg_get_userbyid(proowner) FROM pg_proc WHERE oid = "
        "'private_prices.publish_snapshot(jsonb)'::regprocedure",
    )
    assert owner == [["stock_vision_publish_owner"]]
    # Creating a role leaves an admin-only grant; what matters is no use of its rights.
    rights = admin.run(
        "SELECT pg_has_role(current_user, 'stock_vision_publish_owner', 'USAGE'), "
        "pg_has_role(current_user, 'stock_vision_publish_owner', 'SET')",
    )
    assert rights == [[False, False]]


def test_publish_rejects_older_or_conflicting_snapshots(admin):
    connection = writer()
    assert publish(connection, payload(10)) == "published"
    with pytest.raises(pg8000.exceptions.DatabaseError, match="newer snapshot"):
        publish(connection, payload(5))
    with pytest.raises(pg8000.exceptions.DatabaseError, match="different snapshot"):
        publish(connection, payload(10, close=99.0))
    assert publish(connection, payload(15)) == "published"
    assert publish(connection, payload(10)) == "duplicate"  # A late retry after a newer commit.
    connection.close()
    assert cutoffs(admin) == [OPEN + timedelta(minutes=10), OPEN + timedelta(minutes=15)]


def test_publish_prunes_only_sweeps_older_than_90_days(admin):
    connection = writer()
    kept = []
    # Oldest first, because the database refuses a cutoff older than the newest.
    for days_ago in (91, 89, 0):
        opened = OPEN - timedelta(days=days_ago)
        session = publish_snapshot.Session(opened, opened.replace(hour=16), "b" * 64)
        cutoff = opened + timedelta(minutes=5)
        body = publish_snapshot.build_payload({"AAPL": None}, cutoff, 0, session)
        assert publish(connection, body) == "published"
        kept.append(cutoff)
    connection.close()
    assert cutoffs(admin) == kept[1:]


def test_publish_rejects_a_cutoff_from_the_future(admin):
    opened = OPEN + timedelta(days=12)
    session = publish_snapshot.Session(opened, opened.replace(hour=16), "b" * 64)
    cutoff = opened + timedelta(minutes=5)
    body = publish_snapshot.build_payload({"AAPL": None}, cutoff, 0, session)
    connection = writer()
    with pytest.raises(pg8000.exceptions.DatabaseError, match="invalid snapshot header"):
        publish(connection, body)
    connection.close()
    assert cutoffs(admin) == []


def test_late_restart_keeps_a_published_days_status(admin):
    connection = writer()

    def record(day, status):
        connection.run(
            "SELECT private_prices.record_collector_day(CAST(:day AS date), :status)",
            day=day,
            status=status,
        )

    publish(connection, payload(5))
    record(DAY, "collecting")
    record(DAY, "start_window_missed")
    record(LATER_DAY, "collecting")
    record(LATER_DAY, "start_window_missed")
    connection.close()
    days = admin.run(
        "SELECT session_date::text, status FROM private_prices.collector_day ORDER BY 1",
    )
    assert days == [[DAY, "collecting"], [LATER_DAY, "start_window_missed"]]


def test_rolled_back_publish_leaves_nothing(admin):
    connection = writer()
    connection.run("BEGIN")
    publish(connection, payload(5))
    connection.run("ROLLBACK")
    connection.close()
    assert cutoffs(admin) == []


@pytest.mark.parametrize("newer_first", [False, True])
def test_concurrent_publishers_never_move_the_latest_cutoff_back(admin, newer_first):
    first, second = (payload(10), payload(5)) if newer_first else (payload(5), payload(10))
    holder, waiter = writer(), writer()
    results = []

    def run_waiter():
        try:
            results.append(publish(waiter, second))
        except pg8000.exceptions.DatabaseError as error:
            results.append(str(error))

    thread = threading.Thread(target=run_waiter)
    try:
        holder.run("BEGIN")
        assert publish(holder, first) == "published"
        thread.start()
        thread.join(0.5)
        blocked = thread.is_alive()
    finally:
        holder.run("COMMIT")
        holder.close()
        thread.join(5)
        waiter.close()
    assert blocked, "the second publisher must wait for the publish lock"

    latest = max(cutoffs(admin))
    assert latest == OPEN + timedelta(minutes=10)
    assert (results == ["published"]) is not newer_first
    if newer_first:
        assert "newer snapshot" in results[0]


def test_reference_sql_loads_reruns_and_keeps_newer_rows(admin):
    def load(name, as_of):
        companies = {"BB-B": (name, "Energy")}
        admin.run(load_reference.reference_sql(["BB-B"], companies, as_of))
        return admin.run(
            "SELECT name, CAST(as_of AS text) FROM private_prices.reference WHERE symbol = 'BB-B'",
        )

    admin.run("BEGIN")
    try:
        newer = [["Bé's Co", "2026-12-18"]]
        assert load("Bé's Co", "2026-12-18") == newer
        assert load("Bé's Co", "2026-12-18") == newer
        assert load("Old name", "2026-12-10") == newer
        assert load("Renamed", "2026-12-19") == [["Renamed", "2026-12-19"]]
    finally:
        admin.run("ROLLBACK")


def news_row(symbol, **changes: object):
    story = {
        "headline": "Made-up story",
        "source": "Example Wire",
        "url": "https://example.test/a",
        "published_at": "2026-12-11T12:00:00+00:00",
    }
    return {"symbol": symbol, "items": [story | changes]}


def company_row(symbol, **values: object):
    row = {
        "symbol": symbol,
        "website": "https://example.test",
        "industry": "Technology",
        "description": "Makes made-up things.",
        "article": "https://en.wikipedia.org/wiki/Example",
    }
    return row | values


def test_writer_keeps_company_details_and_cannot_read_them(admin):
    connection = writer()
    publish(connection, payload(5))
    query = "SELECT private_prices.publish_companies(CAST(:body AS jsonb))"
    first = [company_row("AAPL"), company_row("MSFT")]
    assert connection.run(query, body=json.dumps(first))[0][0] == "published"
    # A null keeps the stored value, and the next publish drops a symbol off the snapshot.
    empty = dict.fromkeys(("website", "industry", "description", "article"))
    later = [company_row("MSFT", **empty), company_row("ZZZ")]
    assert connection.run(query, body=json.dumps(later))[0][0] == "published"
    assert connection.run(query, body=json.dumps([later[0]]))[0][0] == "published"
    for bad in (
        [],
        first[::-1],
        [company_row("AAPL", website="javascript:alert(1)")],
        [company_row("AAPL", article="https://example.test/wiki/Apple")],
        [company_row("AAPL", article=None)],
        [company_row("AAPL", description="")],
        [company_row("AAPL", description="x" * 1501)],
        [company_row("AAPL", industry=7)],
        [company_row("AAPL", extra=1)],
        [{key: value for key, value in company_row("AAPL").items() if key != "industry"}],
    ):
        with pytest.raises(pg8000.exceptions.DatabaseError) as error:
            connection.run(query, body=json.dumps(bad))
        assert "AAPL" not in str(error.value)
    with pytest.raises(pg8000.exceptions.DatabaseError, match="permission denied"):
        connection.run("SELECT * FROM private_prices.companies")
    connection.close()
    stored = admin.run("SELECT symbol, industry FROM private_prices.companies ORDER BY 1")
    assert stored == [["AAPL", "Technology"], ["MSFT", "Technology"]]


def test_writer_replaces_news_and_cannot_read_it(admin):
    connection = writer()
    publish(connection, payload(5))
    query = "SELECT private_prices.publish_news(CAST(:body AS jsonb))"
    first = [news_row("AAPL"), news_row("MSFT")]
    assert connection.run(query, body=json.dumps(first))[0][0] == "published"
    # Left out means unanswered: the row stays. Off the snapshot means dropped.
    later = [{"symbol": "MSFT", "items": []}, news_row("ZZZ")]
    assert connection.run(query, body=json.dumps(later))[0][0] == "published"
    assert connection.run(query, body=json.dumps([later[0]]))[0][0] == "published"
    for bad in (
        [],
        first[::-1],
        [news_row("AAPL", url="javascript:alert(1)")],
        [news_row("AAPL", headline="")],
        [news_row("AAPL", extra=1)],
        [{"symbol": "AAPL", "items": news_row("AAPL")["items"] * 6}],
    ):
        with pytest.raises(pg8000.exceptions.DatabaseError) as error:
            connection.run(query, body=json.dumps(bad))
        assert "AAPL" not in str(error.value)
    with pytest.raises(pg8000.exceptions.DatabaseError, match="permission denied"):
        connection.run("SELECT * FROM private_prices.news")
    connection.close()
    stored = admin.run(
        "SELECT symbol, jsonb_array_length(items) FROM private_prices.news ORDER BY 1",
    )
    assert stored == [["AAPL", 1], ["MSFT", 0]]


def rating_row(symbol, *months, **changes: object):
    month = {"period": "2026-12-01", "buy": 9, "hold": 3, "sell": 1} | changes
    return {"symbol": symbol, "months": list(months) or [month]}


def test_writer_keeps_analyst_counts_and_asks_for_the_stalest(admin):
    connection = writer()
    publish(connection, payload(5))
    query = "SELECT private_prices.publish_analyst_ratings(CAST(:body AS jsonb))"

    def stalest(wanted):
        rows = connection.run(f"SELECT private_prices.stale_analyst_symbols({wanted})")
        return json.loads(rows[0][0])

    everyone = stalest(10)
    assert {"AAPL", "MSFT"} <= set(everyone)
    assert stalest(0) == []
    assert connection.run(query, body=json.dumps([rating_row("AAPL")]))[0][0] == "published"
    # Never fetched comes first; the one just stored goes to the back.
    assert stalest(10)[-1] == "AAPL"
    assert connection.run(query, body=json.dumps([rating_row("MSFT")]))[0][0] == "published"
    # An empty answer keeps the stored months, and a symbol off the snapshot is dropped.
    later = [{"symbol": "AAPL", "months": []}, rating_row("ZZZ")]
    assert connection.run(query, body=json.dumps(later))[0][0] == "published"
    assert connection.run(query, body=json.dumps([later[0]]))[0][0] == "published"
    good = rating_row("AAPL")["months"][0]
    for bad in (
        [],
        [rating_row("MSFT"), rating_row("AAPL")],
        [rating_row("AAPL", buy=-1)],
        [rating_row("AAPL", buy=1.5)],
        [rating_row("AAPL", buy="1")],
        [rating_row("AAPL", buy=100_000)],
        [rating_row("AAPL", period="soon")],
        [rating_row("AAPL", extra=1)],
        [rating_row("AAPL", good, good)],
        [rating_row("AAPL", good, good | {"period": "2027-01-01"})],
        [rating_row("AAPL", *[good | {"period": f"2026-0{9 - n}-01"} for n in range(5)])],
        [{"symbol": "AAPL"}],
    ):
        with pytest.raises(pg8000.exceptions.DatabaseError) as error:
            connection.run(query, body=json.dumps(bad))
        assert "AAPL" not in str(error.value)
    with pytest.raises(pg8000.exceptions.DatabaseError, match="permission denied"):
        connection.run("SELECT * FROM private_prices.analyst_ratings")
    connection.close()
    stored = admin.run(
        "SELECT symbol, jsonb_array_length(months) FROM private_prices.analyst_ratings ORDER BY 1",
    )
    assert stored == [["AAPL", 1], ["MSFT", 1]]


def test_the_analyst_job_runs_against_the_real_functions(admin, monkeypatch):
    """The job's own publisher calls, so a wrong parameter or cast shows here."""
    connection = writer()
    publish(connection, payload(5))
    connection.close()
    client = httpx.Client
    month = {"period": "2026-12-01", "strongBuy": 2, "buy": 1, "hold": 1, "sell": 0}
    reply = httpx.MockTransport(
        lambda _request: httpx.Response(200, json=[month | {"strongSell": 1}]),
    )

    def made(**options):  # noqa: ANN003 -- Passed straight to the real client.
        return client(transport=reply, **options)

    monkeypatch.setattr(publish_analyst_ratings.httpx, "Client", made)
    monkeypatch.setattr(publish_analyst_ratings.collect, "__defaults__", (lambda _: None, None))
    publisher = publish_snapshot.Publisher(lambda _timeout: writer())
    everyone = publisher.stale_analyst_symbols(1000)
    for done in range(1, len(everyone) + 1):
        assert publish_analyst_ratings.run("made-up", publisher, 1) == "published"
        stored = admin.run("SELECT symbol, months FROM private_prices.analyst_ratings")
        # One new stock each time, so the whole list is covered before any repeats.
        assert len(stored) == done
    assert stored[0][1] == [{"period": "2026-12-01", "buy": 3, "hold": 1, "sell": 1}]


def filing_row(symbol, **changes: object):
    filing = {"form": "8-K", "filed": "2026-12-11", "url": "https://www.sec.gov/a"}
    return {"symbol": symbol, "items": [filing | changes]}


def test_writer_replaces_filings_and_cannot_read_them(admin):
    connection = writer()
    publish(connection, payload(5))
    query = "SELECT private_prices.publish_filings(CAST(:body AS jsonb))"
    first = [filing_row("AAPL"), filing_row("MSFT")]
    assert connection.run(query, body=json.dumps(first))[0][0] == "published"
    # Left out means unanswered: the row stays. Off the snapshot means dropped.
    later = [{"symbol": "MSFT", "items": []}, filing_row("ZZZ")]
    assert connection.run(query, body=json.dumps(later))[0][0] == "published"
    assert connection.run(query, body=json.dumps([later[0]]))[0][0] == "published"
    for bad in (
        [],
        first[::-1],
        [filing_row("AAPL", url="javascript:alert(1)")],
        [filing_row("AAPL", url="https://example.test/a")],
        [filing_row("AAPL", form="4")],
        [filing_row("AAPL", filed="soon")],
        [filing_row("AAPL", extra=1)],
        [{"symbol": "AAPL", "items": filing_row("AAPL")["items"] * 6}],
    ):
        with pytest.raises(pg8000.exceptions.DatabaseError) as error:
            connection.run(query, body=json.dumps(bad))
        assert "AAPL" not in str(error.value)
    with pytest.raises(pg8000.exceptions.DatabaseError, match="permission denied"):
        connection.run("SELECT * FROM private_prices.filings")
    connection.close()
    stored = admin.run(
        "SELECT symbol, jsonb_array_length(items) FROM private_prices.filings ORDER BY 1",
    )
    assert stored == [["AAPL", 1], ["MSFT", 0]]


def surprise_row(symbol, **changes: object):
    quarter = {"period": "2026-09-30", "actual": 1.5, "estimate": -0.25}
    return {"symbol": symbol, "items": [quarter | changes]}


def test_writer_replaces_surprises_and_cannot_read_them(admin):
    connection = writer()
    publish(connection, payload(5))
    query = "SELECT private_prices.publish_surprises(CAST(:body AS jsonb))"
    first = [surprise_row("AAPL"), surprise_row("MSFT")]
    assert connection.run(query, body=json.dumps(first))[0][0] == "published"
    # Left out means not asked today: the row stays. Off the snapshot means dropped.
    later = [{"symbol": "MSFT", "items": []}, surprise_row("ZZZ")]
    assert connection.run(query, body=json.dumps(later))[0][0] == "published"
    assert connection.run(query, body=json.dumps([later[0]]))[0][0] == "published"
    for bad in (
        [],
        {},
        first[::-1],
        [surprise_row("AAPL", actual="1.5")],
        [surprise_row("AAPL", estimate=None)],
        [surprise_row("AAPL", period="soon")],
        [surprise_row("AAPL", extra=1)],
        [{"symbol": "AAPL", "items": surprise_row("AAPL")["items"] * 5}],
        [{"symbol": "AAPL", "items": {}}],
        [{"symbol": "AAPL"}],
    ):
        with pytest.raises(pg8000.exceptions.DatabaseError) as error:
            connection.run(query, body=json.dumps(bad))
        assert "AAPL" not in str(error.value)
    with pytest.raises(pg8000.exceptions.DatabaseError, match="permission denied"):
        connection.run("SELECT * FROM private_prices.surprises")
    connection.close()
    stored = admin.run(
        "SELECT symbol, jsonb_array_length(items) FROM private_prices.surprises ORDER BY 1",
    )
    assert stored == [["AAPL", 1], ["MSFT", 0]]


def test_only_the_owner_with_mfa_reads_private_rows(admin):  # noqa: PLR0915 -- One view list.
    connection = writer()
    publish(connection, payload(5))
    publish(connection, payload(10))  # The move view needs a pair of sweeps.
    connection.run(
        "SELECT private_prices.record_collector_day(CAST(:day AS date), 'collecting')",
        day=DAY,
    )
    for name, body in (
        ("publish_fundamentals", [fundamentals_row("AAPL")]),
        ("publish_news", [news_row("AAPL")]),
        ("publish_analyst_ratings", [rating_row("AAPL")]),
        ("publish_earnings", {"from": DAY, "to": DAY, "rows": []}),
        ("publish_filings", [filing_row("AAPL")]),
        ("publish_surprises", [surprise_row("AAPL")]),
        ("publish_insiders", [insider_row("AAPL")]),
        ("publish_companies", [company_row("AAPL")]),
        (
            "publish_dividends",
            [{"symbol": "AAPL", "ex_date": DAY, "payable_date": None, "rate": 1, "special": False}],
        ),
        ("publish_indexes", index_rows()),
    ):
        connection.run(
            f"SELECT private_prices.{name}(CAST(:body AS jsonb))",
            body=json.dumps(body),
        )
    connection.close()
    admin.run(
        "INSERT INTO private_prices.day_volume VALUES (CAST(:day AS date), now(), '{}')",
        day=DAY,
    )
    admin.run("INSERT INTO private_prices.email_log VALUES ('morning_brief', current_date, true)")
    admin.run(
        "INSERT INTO private_prices.reference VALUES ('AAPL', 'Apple', 'Technology', '2026-12-07')",
    )
    admin.run("INSERT INTO private_prices.price_doubt VALUES ('AAPL', now())")
    views = ("latest_private_snapshot", "private_reference", "private_collector_days")
    views += ("private_fundamentals", "private_change_baselines", "private_price_history")
    views += ("private_daily_closes",)
    views += ("private_daily_ranges",)
    views += ("private_move_baselines",)
    views += ("private_day_volume",)
    admin.run(
        "INSERT INTO private_prices.volume_mark VALUES (CAST(:day AS date), '10:00', now(), '{}')",
        day=DAY,
    )
    views += ("private_volume_marks",)
    views += ("private_earnings", "private_dividends")
    views += ("private_news", "private_day_candles")
    views += ("private_filings", "private_insiders")
    views += ("private_surprises",)
    views += ("private_database_size",)
    views += ("private_hour_baseline",)
    views += ("private_opening_range",)
    views += ("private_sweep_days", "private_emails")
    views += ("private_price_doubts",)
    views += ("private_companies",)
    views += ("private_indexes", "private_premarket")
    views += ("private_analyst_ratings",)

    def visible(role, claims, names=views):
        admin.run("BEGIN")
        try:
            admin.run(f"SET LOCAL ROLE {role}")
            admin.run("SELECT set_config('request.jwt.claims', :claims, true)", claims=claims)
            return [admin.run(f"SELECT count(*) FROM public.{view}")[0][0] for view in names]  # noqa: S608 -- Fixed view names.
        finally:
            admin.run("ROLLBACK")

    def claims(user, aal):
        return json.dumps({"sub": user, "aal": aal, "role": "authenticated"})

    for view in views:
        with pytest.raises(pg8000.exceptions.DatabaseError, match="permission denied"):
            visible("anon", "{}", (view,))
    assert visible("authenticated", claims(OWNER, "aal1")) == [0] * len(views)
    assert visible("authenticated", claims(OTHER, "aal2")) == [0] * len(views)
    # One session so far: it has a "movers" baseline and no earlier close.
    assert visible("authenticated", claims(OWNER, "aal2")) == [1] * len(views)
    for function in ("publish_snapshot(CAST('{}' AS jsonb))", "record_collector_day(NULL, NULL)"):
        admin.run("BEGIN")
        try:
            admin.run("SET LOCAL ROLE authenticated")
            with pytest.raises(pg8000.exceptions.DatabaseError, match="permission denied"):
                admin.run(f"SELECT private_prices.{function}")
        finally:
            admin.run("ROLLBACK")


def test_dropping_alerts_leaves_nothing_of_theirs_behind(admin):
    left = admin.run(
        "SELECT relname FROM pg_class WHERE relname ~ '(alert|filter_match)'"
        " UNION ALL SELECT proname FROM pg_proc WHERE pronamespace = 'private_prices'::regnamespace"
        " AND proname ~ '(alert|filter|usual_moves|day_moves)'",
    )
    assert left == []
    # Neighbours the alerts read or sat beside are still there.
    for name in ("private_prices.reference", "private_prices.email_log", "public.private_emails"):
        assert admin.run("SELECT to_regclass(:name) IS NOT NULL", name=name) == [[True]]


def test_history_backup_restores_deleted_rows_without_changing_others(admin, tmp_path):
    def run(sql):
        rows = admin.run(sql) or []
        return [
            dict(zip([column["name"] for column in admin.columns or []], row, strict=True))
            for row in rows
        ]

    connection = writer()
    publish(connection, payload(375))
    connection.close()
    diary = "SELECT summary FROM private_prices.close_diary"
    stored = "SELECT cutoff, rows FROM private_prices.snapshot"
    before = admin.run(stored)
    path, _ = backup_history.save(run, tmp_path)
    admin.run("DELETE FROM private_prices.snapshot")
    admin.run("UPDATE private_prices.close_diary SET summary = 'kept as it is'")
    # An older backup can hold a table that has since been dropped.
    with gzip.open(path, "at", encoding="utf-8") as saved:
        dropped = {"table": "price_alert", "columns": "symbol", "count": 1, "data": "[]"}
        saved.write(json.dumps(dropped) + "\n")

    added = backup_history.restore(run, run, path)

    assert added["snapshot"] == 1
    assert admin.run(stored) == before
    # The restore neither overwrites a row nor lets the diary trigger rewrite it.
    assert all(row == ["kept as it is"] for row in admin.run(diary))
    assert backup_history.restore(run, run, path)["snapshot"] == 0


ODD_JSON = (None, True, 0, -1, 1.5, 10**30, "", "abc", "1", "infinity", "2026-13-45", [], {}, [1])


def damage(rng, value, depth=0):
    """Return a copy of a good payload with a few things missing, repeated or wrong."""
    if rng.random() < (0.02 if depth == 0 else 0.08):
        return rng.choice(ODD_JSON)
    if isinstance(value, list):
        items = [damage(rng, item, depth + 1) for item in value]
        if items and rng.random() < 0.1:  # noqa: PLR2004
            items.append(rng.choice(items))
        if rng.random() < 0.1:  # noqa: PLR2004
            items.reverse()
        return items
    if isinstance(value, dict):
        return {
            key: damage(rng, item, depth + 1)
            for key, item in value.items()
            if rng.random() > 0.04  # noqa: PLR2004
        }
    return value


@pytest.mark.parametrize(
    ("function", "table", "good"),
    [
        ("publish_snapshot", "snapshot", payload(10)),
        (
            "publish_fundamentals",
            "fundamentals",
            [fundamentals_row("AAPL", market_cap=10), fundamentals_row("MSFT")],
        ),
        ("publish_news", "news", [news_row("AAPL"), news_row("MSFT")]),
        ("publish_filings", "filings", [filing_row("AAPL"), filing_row("MSFT")]),
        ("publish_surprises", "surprises", [surprise_row("AAPL"), surprise_row("MSFT")]),
        (
            "publish_analyst_ratings",
            "analyst_ratings",
            [rating_row("AAPL"), rating_row("MSFT")],
        ),
        ("publish_insiders", "insiders", [insider_row("AAPL"), insider_row("MSFT")]),
        ("publish_companies", "companies", [company_row("AAPL"), company_row("MSFT")]),
        (
            "publish_earnings",
            "earnings",
            {
                "from": "2026-12-14",
                "to": "2026-12-27",
                "rows": [{"symbol": "AAPL", "date": "2026-12-15", "hour": "amc"}],
            },
        ),
        (
            "publish_dividends",
            "dividends",
            [
                {
                    "symbol": "AAPL",
                    "ex_date": "2027-01-06",
                    "payable_date": "2027-01-31",
                    "rate": 0.27,
                    "special": False,
                },
            ],
        ),
        (
            "publish_indexes",
            "indexes",
            [
                {
                    "symbol": symbol,
                    "price": 101.5,
                    "previous": 100,
                    "day": "2026-12-28",
                    "as_of": "2026-12-28T16:27:04+00:00",
                }
                for symbol in ("SPY", "QQQ", "DIA")
            ],
        ),
    ],
)
def test_a_damaged_payload_is_refused_whole(admin, function, table, good):
    """Whatever is wrong, a refused write leaves what was stored exactly as it was."""
    rng = random.Random(1)
    connection = writer()
    publish(connection, payload(5))
    query = f"SELECT private_prices.{function}(CAST(:body AS jsonb))"
    stored = f"SELECT CAST(t AS text) FROM private_prices.{table} t ORDER BY 1"  # noqa: S608
    refused = 0
    for run in range(300):
        body = json.dumps(damage(rng, good))
        before = admin.run(stored)
        try:
            connection.run(query, body=body)
        except pg8000.exceptions.DatabaseError:
            refused += 1
            assert admin.run(stored) == before, (run, body)
    connection.close()
    assert refused
    if table == "snapshot":
        for (rows,) in admin.run("SELECT rows FROM private_prices.snapshot"):
            assert all(row["close"] is None or row["close"] > 0 for row in rows)


TYPICAL_MARKS = [5, *range(30, 361, 30), 385]  # Minutes after the open.
NOON_MARK = TYPICAL_MARKS[5]


def publish_day(connection, day, price, *, hours=6.5, skip=()):
    """Publish one session's five-minute sweeps.

    `price(symbol, minutes)` returns None for no bar, a price, or (price, minutes old).
    """
    opened = OPEN + timedelta(days=day)
    session = publish_snapshot.Session(opened, opened + timedelta(hours=hours), "b" * 64)
    for minutes in range(5, int(hours * 60) + 1, 5):
        if minutes in skip:
            continue
        cutoff = opened + timedelta(minutes=minutes)
        bars = {}
        for symbol in ("AAPL", "MSFT"):
            value = price(symbol, minutes)
            close, age = value if isinstance(value, tuple) else (value, 0)
            start = (cutoff - timedelta(minutes=age + 1)).isoformat()
            bars[symbol] = None if value is None else {"bar_start": start, "close": close}
        publish(connection, publish_snapshot.build_payload(bars, cutoff, 0, session))


def typical(admin, symbol="AAPL"):
    rows = admin.run(
        "SELECT mark, days, move FROM public.private_typical_day"
        " WHERE symbol = :symbol ORDER BY mark",
        symbol=symbol,
    )
    return [(mark, days, float(move)) for mark, days, move in rows]


def rising(step):
    """Price 100 at 9:35, `step` more at each later mark, and junk in the other sweeps."""
    return lambda _, minutes: (
        100 + step * TYPICAL_MARKS.index(minutes) if minutes in TYPICAL_MARKS else 999.0
    )


def test_typical_day_averages_each_mark_from_the_first_price_over_full_days(admin):
    with writer() as connection:
        publish_day(connection, 0, rising(1.0))
        # Ten times the price, so the average must be of percents, not of prices.
        publish_day(connection, 1, lambda s, m: rising(3.0)(s, m) * 10)
    expected = [(mark, 2, 2.0 * mark) for mark in range(14)]
    assert typical(admin) == expected
    assert typical(admin, "MSFT") == expected
    assert typical(admin, "NONE") == []


def test_typical_day_counts_a_day_only_when_it_is_full_and_has_every_price(admin):
    def stale_at_noon(symbol, minutes):
        value = rising(1.0)(symbol, minutes)
        # Six minutes old is too old; MSFT stays fresh, so only AAPL loses the day.
        return (value, 6) if symbol == "AAPL" and minutes == NOON_MARK else value

    def missing_at_noon(symbol, minutes):
        return None if symbol == "AAPL" and minutes == NOON_MARK else rising(1.0)(symbol, minutes)

    with writer() as connection:
        publish_day(connection, 0, rising(1.0), hours=3.5)  # An early close.
        publish_day(connection, 1, stale_at_noon)
        publish_day(connection, 2, missing_at_noon)
        publish_day(connection, 3, rising(1.0), skip=(NOON_MARK,))  # A mark's sweep never ran.
        publish_day(connection, 4, rising(1.0), skip=(5,))  # No 9:35 sweep.
        publish_day(connection, 5, rising(1.0), skip=(385,))  # No 3:55 sweep.
        # Counts for both: a bar five minutes old, and a missed sweep that is not a mark.
        publish_day(
            connection,
            6,
            lambda s, m: (rising(1.0)(s, m), 5) if m == NOON_MARK else rising(1.0)(s, m),
            skip=(155,),
        )
        # Today, still trading.
        publish_day(connection, 7, rising(5.0), skip=range(120, 391, 5))
    assert typical(admin) == [(mark, 1, float(mark)) for mark in range(14)]
    assert {days for _, days, _ in typical(admin, "MSFT")} == {3}  # Days 1, 2 and 6.


def test_typical_day_shows_falls_and_is_read_by_the_owner_with_mfa_alone(admin):
    with writer() as connection:
        publish_day(connection, 0, rising(-0.5))
    assert typical(admin)[-1] == (13, 1, -6.5)

    def seen(role, claims):
        admin.run("BEGIN")
        try:
            admin.run(f"SET LOCAL ROLE {role}")
            admin.run("SELECT set_config('request.jwt.claims', :claims, true)", claims=claims)
            return admin.run("SELECT count(*) FROM public.private_typical_day")[0][0]
        finally:
            admin.run("ROLLBACK")

    def claims(user, aal):
        return json.dumps({"sub": user, "aal": aal, "role": "authenticated"})

    with pytest.raises(pg8000.exceptions.DatabaseError, match="permission denied"):
        seen("anon", "{}")
    assert seen("authenticated", claims(OWNER, "aal1")) == 0
    assert seen("authenticated", claims(OTHER, "aal2")) == 0
    assert seen("authenticated", claims(OWNER, "aal2")) == 2 * len(TYPICAL_MARKS)
