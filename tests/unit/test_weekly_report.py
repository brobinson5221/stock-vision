# ruff: noqa: INP001, S101, ARG001, PLR2004 -- Offline report fixtures.
import io
import json
import sys
from datetime import date, datetime, timedelta
from email.message import Message
from pathlib import Path
from runpy import run_path
from threading import Event
from types import SimpleNamespace
from urllib.error import HTTPError
from zoneinfo import ZoneInfo

import pytest

SCRIPTS = Path(__file__).resolve().parents[2] / "scripts"
sys.path.insert(0, str(SCRIPTS))
import weekly_report  # noqa: E402 -- The script directory holds the report.

session = run_path(str(SCRIPTS / "public_session.py"))
EASTERN = ZoneInfo("America/New_York")
SETTINGS = ("test-key", "owner@example.test")
SESSIONS = [(date(2026, 12, 14), 77), (date(2026, 12, 15), 77)]


def test_week_sessions_handles_holidays_and_early_closes():
    week = session["week_sessions"](date(2026, 12, 24), EASTERN)
    assert week == [(date(2026, 12, day), 77) for day in (21, 22, 23)] + [(date(2026, 12, 24), 41)]


def test_message_has_counts_and_reasons():
    subject, text = weekly_report.build_message(
        [*SESSIONS, (date(2026, 12, 16), 77)],
        {
            "2026-12-14": {"stored": 75, "status": "collecting"},
            "2026-12-15": {"stored": 0, "status": "start_window_missed"},
        },
    )
    assert subject == "Stock Vision week of Dec 14: 75 of 231 stored"
    assert text.splitlines()[:3] == [
        "Mon Dec 14: 75 of 77 stored",
        "Tue Dec 15: 0 of 77 stored (start window missed)",
        "Wed Dec 16: 0 of 77 stored (no collector record)",
    ]


def http_error(code, name=None):
    body = io.BytesIO(json.dumps({"name": name, "message": "test-key"}).encode())
    return HTTPError(weekly_report.RESEND_URL, code, "owner@example.test", Message(), body)


@pytest.mark.parametrize(
    ("error", "expected"),
    [
        (
            http_error(409, "invalid_idempotent_request"),
            {"weekly_report": "already_sent"},
        ),
        (
            http_error(409, "concurrent_idempotent_requests"),
            {"weekly_report": "failed", "status": 409, "retry": True},
        ),
        (http_error(403), {"weekly_report": "failed", "status": 403, "retry": False}),
        (http_error(429), {"weekly_report": "failed", "status": 429, "retry": True}),
        (OSError("test-key"), {"weekly_report": "failed"}),
    ],
)
def test_send_errors_carry_no_secret(error, expected):
    def open_url(_request, *, timeout):
        assert timeout
        raise error

    assert weekly_report.post_email(SETTINGS, "2026-12-14", "s", "t", open_url) == expected


def test_send_uses_the_weekly_key_and_a_user_agent():
    sent = []

    def open_url(request, *, timeout):
        sent.append((request, timeout))
        return io.BytesIO()

    result = weekly_report.post_email(SETTINGS, "2026-12-14", "subject", "text", open_url)
    assert result == {"weekly_report": "sent"}
    request = sent[0][0]
    assert request.get_header("Idempotency-key") == "stock-vision-week-2026-12-14"
    assert request.get_header("User-agent")
    assert json.loads(request.data)["to"] == ["owner@example.test"]


def run_delivery(counts, answers, deadline_minutes=60):
    clock = [datetime(2026, 12, 18, 16, tzinfo=EASTERN)]
    sent, records = [], []

    def post(subject, text):
        sent.append((subject, text))
        return dict(answers.pop(0))

    def wait(seconds):
        clock[0] += timedelta(seconds=seconds)

    weekly_report.deliver(
        SESSIONS,
        lambda _first, _last: counts.pop(0),
        post,
        clock[0] + timedelta(minutes=deadline_minutes),
        bounded=lambda call, _failed: call(),
        emit=records.append,
        clock=lambda: clock[0],
        wait=wait,
    )
    return sent, records


def test_delivery_retries_a_failed_query_and_keeps_the_same_message():
    counts = [None, {"2026-12-14": {"stored": 77, "status": "collecting"}}]
    sent, records = run_delivery(counts, [{"weekly_report": "failed"}, {"weekly_report": "sent"}])
    assert len(sent) == 2
    assert sent[0] == sent[1]
    assert [record["weekly_report"] for record in records] == ["failed", "failed", "sent"]


def test_delivery_stops_on_a_hopeless_answer_and_at_the_deadline():
    refused = {"weekly_report": "failed", "status": 403, "retry": False}
    sent, records = run_delivery([{}], [refused])
    assert len(sent) == 1
    assert records == [{"weekly_report": "failed", "status": 403}]
    sent, _ = run_delivery([{}], [{"weekly_report": "failed"}] * 3, deadline_minutes=25)
    assert len(sent) == 3


MOVES = {
    "session_date": "2026-12-23",
    "prior_date": "2026-12-22",
    "cutoff": "2026-12-23T20:55:00+00:00",
    "up": 301,
    "down": 199,
    "unchanged": 3,
    "gainers": [{"symbol": "AAA", "change": 4.2, "close": 1234.5}],
    "losers": [],
}


def test_brief_lists_the_moves_and_the_early_close():
    day = date(2026, 12, 24)
    hours = session["market_session"](day, EASTERN)
    subject, text = weekly_report.build_brief([(day, hours)], MOVES)
    assert subject == "Stock Vision brief for Thu Dec 24: 301 up, 199 down"
    assert "Today: 9:30 AM to 1:00 PM ET (early close)." in text
    assert "Wed Dec 23 against Tue Dec 22, last stored prices (3:55 PM ET):" in text
    assert "AAA +4.20% to $1,234.50" in text
    assert "Top losers:\nNone." in text
    _, empty = weekly_report.build_brief([(day, hours)], MOVES | {"prior_date": None})
    assert "Not enough stored sessions" in empty


def brief_text(**extra: object):
    day = date(2026, 12, 24)
    hours = session["market_session"](day, EASTERN)
    return weekly_report.build_brief([(day, hours)], MOVES | extra)


def test_brief_puts_the_watchlist_above_the_market():
    watch = [
        {"symbol": "UPP", "close": 1500.0, "change": 2.0},
        {"symbol": "FLAT", "close": 10, "change": 0},
        {"symbol": "DWN", "close": 9.5, "change": -5.0},
        {"symbol": "GONE", "close": None, "change": None},
        {"symbol": "NEW", "close": None, "change": None},
    ]
    subject, text = brief_text(watch=watch)
    assert subject == brief_text()[0]
    assert (
        "Your watchlist:\nUPP +2.00% to $1,500.00\nFLAT +0.00% to $10.00\n"
        "DWN -5.00% to $9.50\nNot compared (no stored price): GONE, NEW.\n\nMarket: 301 up" in text
    )
    assert text.index("Wed Dec 23 against") < text.index("Your watchlist:") < text.index("Market:")


def test_brief_lists_a_watchlist_with_nothing_to_compare():
    _, text = brief_text(watch=[{"symbol": "GONE", "close": None, "change": None}])
    assert "Your watchlist:\nNot compared (no stored price): GONE.\n\nMarket:" in text


def test_brief_without_a_watchlist_is_unchanged():
    # No key before the migration; an empty list while the owner has it off.
    assert brief_text() == brief_text(watch=[])
    assert "watchlist" not in brief_text()[1]
    assert "Market:" not in brief_text()[1]


def test_brief_with_nothing_to_compare_leaves_the_watchlist_out():
    _, text = brief_text(prior_date=None, watch=[{"symbol": "AAA", "close": None, "change": None}])
    assert "watchlist" not in text


@pytest.mark.parametrize(
    ("started", "expected"),
    [
        ("2026-12-24T00:00:05-05:00", "08:30:00"),
        ("2026-12-24T09:10:00-05:00", "09:10:00"),
        ("2026-12-24T09:30:00-05:00", None),
    ],
)
def test_brief_goes_out_before_the_open_only(monkeypatch, started, expected):
    monkeypatch.setenv(weekly_report.KEY_ENV, SETTINGS[0])
    monkeypatch.setenv(weekly_report.EMAIL_ENV, SETTINGS[1])
    namespace = session["main"].__globals__
    clock = [datetime.fromisoformat(started)]

    def sleep(seconds):
        clock[0] += timedelta(seconds=seconds)

    sent = []

    def open_url(request, *, timeout):
        sent.append((f"{clock[0]:%H:%M:%S}", request.get_header("Idempotency-key")))
        return io.BytesIO()

    monkeypatch.setitem(namespace, "now", lambda: clock[0])
    monkeypatch.setitem(namespace, "sleep", sleep)
    monkeypatch.setitem(namespace, "build_opener", lambda _handler: SimpleNamespace(open=open_url))
    day = date(2026, 12, 24)
    publisher = Publisher(morning_brief=lambda _day: MOVES)
    session["send_morning_brief"](publisher, day, session["market_session"](day, EASTERN), EASTERN)
    assert sent == ([(expected, "stock-vision-brief-2026-12-24")] if expected else [])


class Publisher(SimpleNamespace):
    def sweep_counts(self, _first, _last):
        return {}

    def record_email(self, *_args):
        return None


def run_send(monkeypatch, day, started, open_url):
    namespace = session["main"].__globals__
    clock = [datetime.fromisoformat(started)]

    def sleep(seconds):
        clock[0] += timedelta(seconds=seconds)

    monkeypatch.setitem(namespace, "now", lambda: clock[0])
    monkeypatch.setitem(namespace, "sleep", sleep)
    monkeypatch.setitem(namespace, "build_opener", lambda _handler: SimpleNamespace(open=open_url))
    closed = datetime.combine(day, datetime.min.time(), EASTERN).replace(hour=16)
    session["send_weekly_report"](Publisher(), day, closed, closed + timedelta(minutes=1), EASTERN)
    return clock[0], closed


@pytest.mark.parametrize("started", ["2026-12-18T09:35:01-05:00", "2026-12-18T15:59:43-05:00"])
def test_report_waits_for_the_close_of_the_last_session(monkeypatch, capsys, started):
    monkeypatch.setenv(weekly_report.KEY_ENV, SETTINGS[0])
    monkeypatch.setenv(weekly_report.EMAIL_ENV, SETTINGS[1])
    sent_at = []

    def open_url(_request, *, timeout):
        sent_at.append(session["main"].__globals__["now"]())
        return io.BytesIO()

    _, closed = run_send(monkeypatch, date(2026, 12, 18), started, open_url)
    assert sent_at == [closed]
    output = capsys.readouterr().out
    assert json.loads(output) == {"weekly_report": "sent"}


@pytest.mark.parametrize(("day", "configured"), [(17, True), (18, False)])
def test_no_report_before_the_last_session_or_without_settings(monkeypatch, day, configured):
    monkeypatch.delenv(weekly_report.EMAIL_ENV, raising=False)
    monkeypatch.setenv(weekly_report.KEY_ENV, SETTINGS[0])
    if configured:
        monkeypatch.setenv(weekly_report.EMAIL_ENV, SETTINGS[1])

    def open_url(_request, *, timeout):
        pytest.fail("nothing should be sent")

    run_send(monkeypatch, date(2026, 12, day), "2026-12-17T10:00:00-05:00", open_url)


def test_a_stalled_send_does_not_hold_the_collector(monkeypatch, capsys):
    monkeypatch.setenv(weekly_report.KEY_ENV, SETTINGS[0])
    monkeypatch.setenv(weekly_report.EMAIL_ENV, SETTINGS[1])
    monkeypatch.setitem(session["main"].__globals__, "STORAGE_WAIT_SECONDS", 0.05)
    release = Event()

    def open_url(_request, *, timeout):
        release.wait(30)
        return io.BytesIO()

    run_send(monkeypatch, date(2026, 12, 18), "2026-12-18T16:00:00-05:00", open_url)
    release.set()
    assert '"reason": "timeout"' in capsys.readouterr().out


@pytest.mark.parametrize(
    ("answer", "reason", "expected"),
    [("already_sent", None, True), ("failed", "rejected", False)],
)
def test_each_email_result_is_recorded(capsys, answer, reason, expected):
    recorded = []

    def record_email(*args):
        recorded.append(args)
        return reason

    day = date(2026, 12, 18)
    session["email_emit"](SimpleNamespace(record_email=record_email), day)(
        {"weekly_report": answer},
    )
    assert recorded == [("weekly_report", day, expected)]
    assert ('"email_record": "failed"' in capsys.readouterr().out) == bool(reason)


RECAP_MOVES = {
    "session_date": "2026-12-18",
    "prior_date": "2026-12-11",
    "up": 301,
    "down": 199,
    "unchanged": 3,
    "gainers": [{"symbol": "AAA", "change": 4.2, "close": 1234.5}],
    "losers": [],
}


def test_recap_lists_the_weeks_moves():
    subject, text = weekly_report.build_recap(SESSIONS, RECAP_MOVES)
    assert subject == "Stock Vision recap, week of Dec 14: 301 up, 199 down"
    assert "Fri Dec 18 against Fri Dec 11:" in text
    assert "AAA +4.20% to $1,234.50" in text
    assert "Top losers:\nNone." in text
    for missing in ("session_date", "prior_date"):
        _, empty = weekly_report.build_recap(SESSIONS, RECAP_MOVES | {missing: None})
        assert "Not enough stored sessions" in empty


@pytest.mark.parametrize(("day", "expected"), [(17, 0), (18, 1)])
def test_recap_goes_out_after_the_weeks_last_close(monkeypatch, capsys, day, expected):
    monkeypatch.setenv(weekly_report.KEY_ENV, SETTINGS[0])
    monkeypatch.setenv(weekly_report.EMAIL_ENV, SETTINGS[1])
    namespace = session["main"].__globals__
    closed = datetime(2026, 12, day, 16, tzinfo=EASTERN)
    sent = []

    def open_url(request, *, timeout):
        sent.append(request.get_header("Idempotency-key"))
        return io.BytesIO()

    monkeypatch.setitem(namespace, "now", lambda: closed)
    monkeypatch.setitem(namespace, "build_opener", lambda _handler: SimpleNamespace(open=open_url))
    publisher = Publisher(weekend_recap=lambda _first, _last: RECAP_MOVES)
    session["send_weekend_recap"](
        publisher,
        closed.date(),
        closed,
        closed + timedelta(minutes=1),
        EASTERN,
    )
    assert sent == ["stock-vision-brief-recap-2026-12-14"] * expected
    assert ('{"weekend_recap": "sent"}' in capsys.readouterr().out) == bool(expected)


MONTH_MOVES = {
    "start_date": "2027-01-29",
    "end_date": "2027-02-26",
    "stored_days": 19,
    "up": 301,
    "down": 199,
    "unchanged": 3,
    "gainers": [{"symbol": "AAA", "change": 4.2, "close": 1234.5}],
    "losers": [],
    "sectors": [{"sector": "Energy", "change": 1.25}],
}


def test_month_recap_names_the_days_and_only_calls_a_whole_month_full():
    sessions = session["month_sessions"](date(2027, 2, 26), EASTERN)
    assert (len(sessions), sessions[0][0], sessions[-1][0]) == (
        19,
        date(2027, 2, 1),
        date(2027, 2, 26),
    )
    previous = date(2027, 1, 29)
    subject, text = weekly_report.build_month(previous, sessions, MONTH_MOVES)
    assert subject == "Stock Vision recap, February 2027: 301 up, 199 down"
    assert text.startswith("Full month: 19 of 19 trading days of February 2027 stored.")
    assert "last stored prices of Jan 29 to Feb 26." in text
    assert "Energy +1.25%" in text
    assert "AAA +4.20% to $1,234.50" in text
    assert "Top losers:\nNone." in text
    for part in ({"start_date": "2027-02-10"}, {"stored_days": 18}, {"end_date": "2027-02-25"}):
        subject, text = weekly_report.build_month(previous, sessions, MONTH_MOVES | part)
        assert text.startswith("Partial month:")
        assert "February 2027:" not in subject
    _, empty = weekly_report.build_month(previous, sessions, MONTH_MOVES | {"start_date": None})
    assert "Not enough stored sessions" in empty


@pytest.mark.parametrize(("day", "expected"), [(30, 0), (31, 1)])
def test_month_recap_goes_out_after_the_months_last_close(monkeypatch, capsys, day, expected):
    monkeypatch.setenv(weekly_report.KEY_ENV, SETTINGS[0])
    monkeypatch.setenv(weekly_report.EMAIL_ENV, SETTINGS[1])
    namespace = session["main"].__globals__
    closed = datetime(2026, 12, day, 16, tzinfo=EASTERN)
    sent, asked = [], []

    def open_url(request, *, timeout):
        sent.append(request.get_header("Idempotency-key"))
        return io.BytesIO()

    def monthly_recap(first, last):
        asked.append((first, last))
        return MONTH_MOVES

    monkeypatch.setitem(namespace, "now", lambda: closed)
    monkeypatch.setitem(namespace, "build_opener", lambda _handler: SimpleNamespace(open=open_url))
    session["send_monthly_recap"](
        Publisher(monthly_recap=monthly_recap),
        closed.date(),
        closed,
        closed + timedelta(minutes=1),
        EASTERN,
    )
    assert sent == ["stock-vision-brief-recap-month-2026-12"] * expected
    assert asked == [(date(2026, 12, 1), date(2026, 12, 31))] * expected
    assert ('{"monthly_recap": "sent"}' in capsys.readouterr().out) == bool(expected)


def test_every_economic_date_has_a_morning_email():
    # A date on a weekend or holiday would never be sent.
    year = weekly_report.ECONOMIC_LAST_DAY.year
    for kind, days in weekly_report.ECONOMIC_DATES.items():
        for month_day in days.split():
            day = date.fromisoformat(f"{year}-{month_day}")
            assert session["market_session"](day, EASTERN) is not None, (kind, day)


def brief_for(day, **extra: object):
    hours = session["market_session"](day, EASTERN)
    return weekly_report.build_brief([(day, hours)], MOVES | extra)[1]


@pytest.mark.parametrize(
    ("day", "line"),
    [
        (date(2027, 1, 8), "Due today: Jobs report (8:30 AM ET)."),
        (date(2027, 1, 13), "Due today: Inflation report (CPI) (8:30 AM ET)."),
        (date(2027, 1, 27), "Due today: Fed rate decision (2:00 PM ET)."),
        (date(2027, 12, 10), "Due today: Inflation report (CPI) (8:30 AM ET)."),
    ],
)
def test_brief_names_a_big_report_under_the_hours(day, line):
    assert brief_for(day).splitlines()[:3] == ["Today: 9:30 AM to 4:00 PM ET.", line, ""]
    assert line in brief_for(day, prior_date=None)


def test_brief_has_no_report_line_on_other_days():
    for day in (date(2027, 1, 12), date(2027, 1, 14), date(2027, 12, 31), date(2026, 1, 8)):
        assert brief_for(day).splitlines()[1] == "", day


def test_brief_lists_two_reports_on_the_same_day(monkeypatch):
    dates = weekly_report.ECONOMIC_DATES | {"cpi": "01-27"}
    monkeypatch.setattr(weekly_report, "ECONOMIC_DATES", dates)
    assert brief_for(date(2027, 1, 27)).splitlines()[1:4] == [
        "Due today: Fed rate decision (2:00 PM ET).",
        "Due today: Inflation report (CPI) (8:30 AM ET).",
        "",
    ]


def test_brief_says_when_the_saved_dates_have_run_out():
    assert weekly_report.economic_lines(date(2028, 1, 3)) == [
        "The saved Fed, inflation and jobs dates ran out after Dec 31, 2027.",
    ]
    assert weekly_report.economic_lines(weekly_report.ECONOMIC_LAST_DAY) == []
