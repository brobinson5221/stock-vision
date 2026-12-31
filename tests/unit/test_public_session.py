# ruff: noqa: INP001, S101 -- Offline scheduling fixtures.
import json
import sys
from datetime import UTC, date, datetime, timedelta
from hashlib import sha256
from pathlib import Path
from runpy import run_path
from subprocess import TimeoutExpired
from threading import Event, Thread
from types import SimpleNamespace
from zoneinfo import ZoneInfo

import pytest

SCRIPTS = Path(__file__).resolve().parents[2] / "scripts"
sys.path.insert(0, str(SCRIPTS))  # The collector imports its helpers from here.
module = run_path(str(SCRIPTS / "public_session.py"))
OPEN = datetime(2026, 12, 2, 14, 30, tzinfo=UTC)
INTERVAL = timedelta(minutes=5)
PILOT_ENV = "STOCK_VISION_PILOT_SYMBOLS"
SP500_ENV = "STOCK_VISION_SP500_SYMBOLS"


@pytest.mark.parametrize(
    ("day", "expected"),
    [
        ("2026-12-05", None),
        ("2026-12-25", None),
        ("2026-12-24", ("09:30:00-05:00", "13:00:00-05:00")),
        ("2027-03-12", ("09:30:00-05:00", "16:00:00-05:00")),
        ("2027-03-15", ("09:30:00-04:00", "16:00:00-04:00")),
        ("2028-07-03", ("09:30:00-04:00", "13:00:00-04:00")),
    ],
)
def test_market_calendar(day, expected):
    session = module["market_session"](date.fromisoformat(day), ZoneInfo("America/New_York"))
    assert (
        tuple(boundary.isoformat().split("T")[1] for boundary in session) if session else None
    ) == expected


def test_recurring_worker_skips_late_restart_and_runs_next_session(
    monkeypatch,
    capsys,
    pilot_symbols,
):
    symbols, manifest = pilot_symbols
    monkeypatch.setenv(PILOT_ENV, ",".join(symbols))
    monkeypatch.setattr("sys.argv", ["public_session.py", "--recurring", "@pilot"])
    namespace = module["main"].__globals__
    current = datetime.fromisoformat("2026-12-04T14:35:01+00:00")
    days = iter(["2026-12-05", "2026-12-06", "2026-12-07", "2029-01-01"])
    runs = []

    def advance(_seconds):
        nonlocal current
        current = datetime.fromisoformat(f"{next(days)}T05:00:00+00:00")

    def collect_session(path, actual, opened, closed, *, single_sweep):
        assert path.read_bytes() == actual == manifest
        assert not single_sweep
        runs.append((opened.isoformat(), closed.isoformat()))

    monkeypatch.setitem(namespace, "now", lambda: current)
    monkeypatch.setitem(namespace, "sleep", advance)
    monkeypatch.setitem(namespace, "run_pilot", collect_session)

    assert module["main"]() == 1
    assert runs == [("2026-12-07T09:30:00-05:00", "2026-12-07T16:00:00-05:00")]
    reports = [json.loads(line) for line in capsys.readouterr().out.splitlines()]
    assert [report["status"] for report in reports[1:]] == [
        "start_window_missed",
        "market_closed",
        "market_closed",
        "calendar_unavailable",
    ]


@pytest.mark.parametrize("stay_alive", [False, True])
def test_full_session_reports_once_before_shutdown(monkeypatch, capsys, tmp_path, stay_alive):
    manifest = tmp_path / "symbols.txt"
    manifest.write_text("\n".join(f"ROW{i}" for i in range(500)), encoding="ascii")
    namespace = module["main"].__globals__
    monkeypatch.setitem(namespace, "now", lambda: OPEN)
    report = {"scheduled_sweeps": 77, "outcomes": {"passed": 77}, "passed": True}

    def run_session(_open, _close, _collect, emit):
        emit(report)
        return True

    waits = []
    monkeypatch.setitem(namespace, "run_session", run_session)
    monkeypatch.setitem(
        namespace,
        "wait_for_shutdown",
        lambda status: waits.append((status, capsys.readouterr().out)),
    )
    monkeypatch.setattr(
        "sys.argv",
        [
            "public_session.py",
            *(["--stay-alive"] if stay_alive else []),
            str(manifest),
            "2026-12-02T09:30:00-05:00",
            "2026-12-02T16:00:00-05:00",
        ],
    )

    assert module["main"]() == 0
    assert [status for status, _ in waits] == ([0] if stay_alive else [])
    output = waits[0][1] if stay_alive else capsys.readouterr().out
    _, summary = [json.loads(line) for line in output.splitlines()]
    assert summary == report


@pytest.fixture(params=[("@pilot", PILOT_ENV, 500), ("@sp500", SP500_ENV, 503)])
def hosted_symbols(monkeypatch, request, pilot_symbols):
    selector, setting, size = request.param
    # Real change pins and the collector's changes setting act on their date, so a
    # fixed-list test must not see them or the real clock.
    namespace = module["main"].__globals__
    monkeypatch.setitem(namespace, "SP500_CHANGE_PINS", {})
    monkeypatch.delenv(SP500_CHANGES_ENV, raising=False)
    monkeypatch.setitem(namespace, "now", lambda: OPEN)
    if selector == "@pilot":
        return selector, setting, *pilot_symbols
    symbols = ["SHARE-A", *(f"FIXTURE{i}" for i in range(size - 1))]
    manifest = ("\r\n".join(symbols) + "\r\n").encode()
    monkeypatch.setitem(module["main"].__globals__, "SP500_SHA256", sha256(manifest).hexdigest())
    return selector, setting, symbols, manifest


@pytest.fixture
def pilot_symbols(monkeypatch):
    symbols = ["SHARE-A", *(f"FIXTURE{i}" for i in range(499))]
    manifest = ("\r\n".join(symbols) + "\r\n").encode()
    monkeypatch.setitem(module["main"].__globals__, "PILOT_SHA256", sha256(manifest).hexdigest())
    return symbols, manifest


@pytest.mark.parametrize("as_of", ["Nov 27, 2026", "Dec 02, 2026"])
def test_prepare_ijr_checks_snapshot_date_and_symbol_order(
    monkeypatch,
    capsys,
    tmp_path,
    pilot_symbols,
    as_of,
):
    symbols, _ = pilot_symbols
    holdings = tmp_path / "holdings.csv"
    holdings.write_text(
        f'iShares IJR\nFund Holdings as of,"{as_of}"\n\nTicker,Asset Class,Location\n'
        "FUTURES,Futures,United States\nFOREIGN,Equity,Canada\nBAD//X,Equity,United States\n"
        '" SHARE.A ",Equity,United States\nSHARE A,Equity,United States\n'
        + "".join(f"FIXTURE{i},Equity,United States\n" for i in range(500)),
        encoding="utf-8-sig",
    )
    monkeypatch.setattr("sys.argv", ["public_session.py", "--prepare-ijr", str(holdings)])

    pinned_date = as_of == "Nov 27, 2026"
    assert module["main"]() == int(not pinned_date)
    assert capsys.readouterr().out.strip() == (",".join(symbols) if pinned_date else "")


@pytest.mark.parametrize("change", [None, "missing", "short", "duplicate", "changed"])
@pytest.mark.parametrize("stay_alive", [False, True])
def test_validate_universe_exits_before_any_market_request(
    monkeypatch,
    capsys,
    hosted_symbols,
    change,
    stay_alive,
):
    selector, setting, symbols, _ = hosted_symbols
    monkeypatch.delenv(setting, raising=False)
    monkeypatch.delenv("PUBLIC_SECRET_KEY", raising=False)
    if change != "missing":
        variants = {
            "short": symbols[:-1],
            "duplicate": [*symbols[:-1], symbols[0]],
            "changed": [*symbols[:-1], "CHANGED"],
        }
        monkeypatch.setenv(setting, ",".join(variants.get(change, symbols)))
    argv = [
        "public_session.py",
        "--validate-universe",
        *([selector] if selector != "@pilot" else []),
    ]
    if stay_alive:
        argv.append("--stay-alive")
    monkeypatch.setattr("sys.argv", argv)
    namespace = module["main"].__globals__
    monkeypatch.setitem(namespace, "sweep", lambda *_: pytest.fail("Public call"))
    output_at_shutdown = []
    monkeypatch.setitem(
        namespace,
        "wait_for_shutdown",
        lambda status: output_at_shutdown.append((status, capsys.readouterr())),
    )

    result = module["main"]()
    assert len(output_at_shutdown) == int(stay_alive)
    if stay_alive:
        shutdown_status, captured = output_at_shutdown[0]
        assert shutdown_status == result
    else:
        captured = capsys.readouterr()
    report = json.loads(captured.out)
    assert result == int(change is not None)
    assert report["passed"] is (change is None)
    assert report["source_date"] == (
        module["PILOT_SOURCE_DATE"] if selector == "@pilot" else module["SP500_SOURCE_DATE"]
    )
    expected_count = {"missing": 0, "short": len(symbols) - 1}.get(change, len(symbols))
    assert report["symbol_count"] == expected_count
    assert "FIXTURE" not in captured.out + captured.err


@pytest.mark.parametrize("valid", [True, False])
@pytest.mark.parametrize("stay_alive", [False, True])
def test_hosted_sweep_requires_verified_manifest(
    monkeypatch,
    capsys,
    hosted_symbols,
    valid,
    stay_alive,
):
    selector, setting, symbols, manifest = hosted_symbols
    monkeypatch.setenv(setting, ",".join(symbols if valid else symbols[::-1]))
    namespace = module["main"].__globals__
    started = OPEN + 2 * INTERVAL
    monkeypatch.setitem(namespace, "now", lambda: started)
    calls = []
    shutdown_reports = []

    def collect(path, sweep_start, deadline, opened, expected_symbols):
        assert path.read_bytes() == manifest
        assert (sweep_start, deadline, opened) == (started, started + INTERVAL, OPEN)
        assert expected_symbols == set(symbols)
        calls.append(path)
        return {"status": "passed"}

    monkeypatch.setitem(namespace, "sweep", collect)
    monkeypatch.setitem(
        namespace,
        "wait_for_shutdown",
        lambda status: shutdown_reports.append((status, capsys.readouterr().out)),
    )
    monkeypatch.setattr(
        "sys.argv",
        [
            "public_session.py",
            "--single-sweep",
            *(["--stay-alive"] if stay_alive else []),
            selector,
            "2026-12-02T09:30:00-05:00",
            "2026-12-02T16:00:00-05:00",
        ],
    )

    assert module["main"]() == int(not valid)
    assert len(calls) == int(valid)
    assert all(not path.exists() for path in calls)
    assert len(shutdown_reports) == int(stay_alive)
    if stay_alive:
        status, logs = shutdown_reports[0]
        assert status == int(not valid)
    else:
        logs = capsys.readouterr().out
    reports = [json.loads(line) for line in logs.splitlines()]
    assert [report["status"] for report in reports if "status" in report] == (
        ["passed"] if valid else []
    )
    assert "FIXTURE" not in logs


@pytest.mark.parametrize(
    ("outcomes", "expected", "passes"),
    [
        (["passed"] * 20, {"passed": 20}, True),
        (["collector_error", *(["passed"] * 19)], {"collector_error": 1, "passed": 19}, True),
        (["slow", *(["passed"] * 18)], {"timeout": 1, "missed": 1, "passed": 18}, False),
        (["throttled", "throttled"], {"throttled": 2, "halted": 18}, False),
    ],
)
def test_session_schedules_serial_sweeps_and_counts_every_slot(outcomes, expected, passes):
    current = OPEN
    pending = iter(outcomes)
    reports = []
    calls = []

    def advance(seconds):
        nonlocal current
        current += timedelta(seconds=seconds)

    def collect(started, deadline):
        assert current == started
        assert deadline == started + INTERVAL
        calls.append(started)
        outcome = next(pending)
        advance(370 if outcome == "slow" else 160)
        return {"status": "passed" if outcome == "slow" else outcome}

    actual = module["run_session"](
        OPEN,
        OPEN + 21 * INTERVAL,
        collect,
        reports.append,
        clock=lambda: current,
        wait=advance,
    )

    assert actual is passes
    assert calls == [report["scheduled"] for report in reports[:-1] if "started" in report]
    assert [report["scheduled"] for report in reports[:-1]] == [
        OPEN + slot * INTERVAL for slot in range(1, 21)
    ]
    assert reports[-1] == {
        "scheduled_sweeps": 20,
        "outcomes": expected,
        "sustained_throttling": "halted" in expected,
        "passed": passes,
    }


def test_sweep_distinguishes_exact_fresh_stale_and_missing_bars():
    started = OPEN + 2 * INTERVAL
    finished = started + timedelta(minutes=3)
    starts = [started - timedelta(minutes=1)] * 474 + [
        started - timedelta(minutes=3),
        started - timedelta(minutes=4),
        OPEN - timedelta(days=1),
    ]
    bars = {str(i): {"bar_start": stamp.isoformat()} for i, stamp in enumerate(starts)}
    bars = bars | dict.fromkeys(map(str, range(len(starts), 500)))
    payload = {"cutoff": started.isoformat(), "bars": bars}

    assert module["measure"](payload, started, finished, OPEN, set(bars)) == {
        "status": "passed",
        "cutoff": started,
        "exact": 474,
        "fresh": 475,
        "missing": 24,
        "oldest_bar_age_seconds": 360,
    }
    assert (
        module["measure"](payload, started, finished + timedelta(seconds=1), OPEN, set(bars))[
            "status"
        ]
        == "low_coverage"
    )


@pytest.mark.parametrize(
    ("reported_symbols", "fresh", "substitute", "expected"),
    [
        (503, 477, False, "low_coverage"),
        (503, 478, False, "passed"),
        (502, 478, False, "invalid_response"),
        (503, 478, True, "invalid_response"),
    ],
)
def test_sp500_sweep_checks_pinned_symbols_and_coverage(
    reported_symbols,
    fresh,
    substitute,
    expected,
):
    started = OPEN + INTERVAL
    bar = {"bar_start": (started - timedelta(minutes=1)).isoformat()}
    payload = {
        "cutoff": started.isoformat(),
        "bars": {
            f"ROW{index}": bar if index < fresh else None for index in range(reported_symbols)
        },
    }
    if substitute:
        payload["bars"]["OTHER"] = payload["bars"].pop("ROW0")

    expected_symbols = {f"ROW{index}" for index in range(503)}
    report = module["measure"](
        payload,
        started,
        started + timedelta(minutes=4),
        OPEN,
        expected_symbols,
    )

    assert report["status"] == expected
    if expected != "invalid_response":
        assert report["fresh"] == fresh
        assert report["missing"] == 503 - fresh


SP500_CHANGES_ENV = "STOCK_VISION_SP500_CHANGES"
FRIDAY, MONDAY = date(2026, 12, 18), date(2026, 12, 21)
CHANGE = {"effective_session": "2026-12-21", "add": ["NEW1", "NEW2"], "remove": ["S000", "S001"]}


def manifest_bytes(symbols):
    return ("\r\n".join(symbols) + "\r\n").encode()


@pytest.fixture
def sp500_lists(monkeypatch):
    before = [f"S{i:03}" for i in range(503)]
    after = sorted([*before[2:], "NEW1", "NEW2"])
    namespace = module["main"].__globals__
    monkeypatch.setitem(namespace, "SP500_SHA256", sha256(manifest_bytes(before)).hexdigest())
    monkeypatch.setitem(
        namespace,
        "SP500_CHANGE_PINS",
        {"2026-12-21": sha256(manifest_bytes(after)).hexdigest()},
    )
    monkeypatch.setenv(SP500_ENV, ",".join(before))
    monkeypatch.setenv(SP500_CHANGES_ENV, json.dumps([CHANGE]))
    return before, after


@pytest.mark.parametrize(("day", "which"), [(FRIDAY, "before"), (MONDAY, "after")])
def test_sp500_list_changes_on_its_effective_session(capsys, sp500_lists, day, which):
    before, after = sp500_lists
    manifest = module["load_pilot_manifest"]("@sp500", day)
    assert manifest == manifest_bytes(before if which == "before" else after)
    report = json.loads(capsys.readouterr().out)
    assert report == {
        "source_date": module["SP500_SOURCE_DATE"] if which == "before" else "2026-12-21",
        "session": day.isoformat(),
        "symbol_count": 503,
        "passed": True,
    }


@pytest.mark.usefixtures("sp500_lists")
@pytest.mark.parametrize(
    "changes",
    [
        None,
        "not json",
        "{}",
        json.dumps([{**CHANGE, "add": ["NEW1"]}]),
        json.dumps([{**CHANGE, "add": ["S005", "NEW2"]}]),
        json.dumps([{**CHANGE, "remove": ["S000", "GONE"]}]),
        json.dumps([{**CHANGE, "add": ["new1", "NEW2"]}]),
        json.dumps([{**CHANGE, "extra": True}]),
        json.dumps([CHANGE, {**CHANGE, "effective_session": "2026-12-20"}]),
    ],
)
def test_sp500_list_refuses_a_change_that_misses_its_pin(monkeypatch, capsys, changes):
    if changes is None:
        monkeypatch.delenv(SP500_CHANGES_ENV)
    else:
        monkeypatch.setenv(SP500_CHANGES_ENV, changes)
    assert module["load_pilot_manifest"]("@sp500", MONDAY) is None
    assert json.loads(capsys.readouterr().out)["passed"] is False


def test_sp500_list_ignores_a_future_change_without_a_pin(monkeypatch, capsys, sp500_lists):
    before, _ = sp500_lists
    later = {"effective_session": "2027-03-22", "add": ["NEW3"], "remove": ["S100"]}
    monkeypatch.setenv(SP500_CHANGES_ENV, json.dumps([CHANGE, later]))
    assert module["load_pilot_manifest"]("@sp500", FRIDAY) == manifest_bytes(before)
    assert json.loads(capsys.readouterr().out)["passed"] is True


def test_recurring_sp500_sweeps_each_session_on_its_list(monkeypatch, capsys, sp500_lists):
    before, after = sp500_lists
    monkeypatch.setattr("sys.argv", ["public_session.py", "--recurring", "@sp500"])
    namespace = module["main"].__globals__
    current = datetime.fromisoformat("2026-12-18T13:00:00+00:00")
    days = iter(["2026-12-19", "2026-12-20", "2026-12-21", "2026-12-22", "2029-01-01"])
    runs = []

    def advance(_seconds):
        nonlocal current
        current = datetime.fromisoformat(f"{next(days)}T13:00:00+00:00")

    def collect_session(path, actual, opened, _closed, *, single_sweep):
        assert path.read_bytes() == actual
        assert not single_sweep
        runs.append((opened.date().isoformat(), actual))
        if opened.date() == MONDAY:
            # The Tuesday session must fail closed once the private change is withdrawn.
            monkeypatch.delenv(SP500_CHANGES_ENV)

    monkeypatch.setitem(namespace, "now", lambda: current)
    monkeypatch.setitem(namespace, "sleep", advance)
    monkeypatch.setitem(namespace, "run_pilot", collect_session)

    assert module["main"]() == 1
    assert runs == [
        ("2026-12-18", manifest_bytes(before)),
        ("2026-12-21", manifest_bytes(after)),
    ]
    reports = [json.loads(line) for line in capsys.readouterr().out.splitlines()]
    assert [report.get("status") for report in reports if "status" in report] == [
        "market_closed",
        "market_closed",
        "universe_invalid",
        "calendar_unavailable",
    ]


@pytest.mark.parametrize("late", [False, True])
def test_sp500_full_trial_starts_before_first_slot(monkeypatch, capsys, late):
    closed = OPEN + timedelta(hours=6, minutes=30)
    start = OPEN + INTERVAL if late else OPEN
    namespace = module["main"].__globals__
    monkeypatch.setitem(namespace, "now", lambda: start)
    calls = []

    def load_manifest(selector, day):
        assert not late
        assert (selector, day) == ("@sp500", OPEN.date())
        return b"FIXTURE\r\n"

    def run_trial(path, manifest, opened, closed, *, single_sweep):
        assert path.read_bytes() == manifest
        assert not single_sweep
        calls.append((opened, closed))
        return 0

    monkeypatch.setitem(namespace, "load_pilot_manifest", load_manifest)
    monkeypatch.setitem(namespace, "run_pilot", run_trial)
    monkeypatch.setattr(
        "sys.argv",
        ["public_session.py", "@sp500", "2026-12-02T09:30:00-05:00", "2026-12-02T16:00:00-05:00"],
    )
    assert module["main"]() == int(late)
    assert calls == ([] if late else [(OPEN, closed)])
    assert capsys.readouterr().out.strip() == (
        '{"date": "2026-12-02", "status": "start_window_missed"}' if late else ""
    )


@pytest.mark.parametrize("status", ["passed", "throttled"])
@pytest.mark.parametrize(
    "timing",
    [(OPEN + 2 * INTERVAL, 0), (OPEN + 2 * INTERVAL, 9), (OPEN + timedelta(minutes=1), 60)],
)
def test_single_sweep_waits_for_a_fresh_cutoff(
    monkeypatch,
    capsys,
    tmp_path,
    status,
    timing,
):
    cutoff, wait_seconds = timing
    started = cutoff + timedelta(milliseconds=375) if wait_seconds else cutoff
    launched = cutoff - timedelta(seconds=wait_seconds)
    finished = started + timedelta(minutes=3)
    manifest = tmp_path / "symbols500.txt"
    manifest.write_text("\n".join(f"ROW{i}" for i in range(500)), encoding="utf-8")
    namespace = module["main"].__globals__
    times = iter([launched, launched, *([started] if wait_seconds else []), finished])
    calls = []
    waits = []

    def collect(symbols, sweep_start, deadline, opened, expected_symbols):
        calls.append((symbols, sweep_start, deadline, opened, expected_symbols))
        return {"status": status}

    monkeypatch.setitem(namespace, "now", lambda: next(times))
    monkeypatch.setitem(namespace, "sleep", waits.append)
    monkeypatch.setitem(namespace, "sweep", collect)
    monkeypatch.setattr(
        "sys.argv",
        [
            "public_session.py",
            "--single-sweep",
            str(manifest),
            "2026-12-02T09:30:00-05:00",
            "2026-12-02T16:00:00-05:00",
        ],
    )

    assert module["main"]() == int(status != "passed")
    assert waits == ([wait_seconds] if wait_seconds else [])
    assert calls == [(manifest, started, cutoff + INTERVAL, OPEN, {f"ROW{i}" for i in range(500)})]
    header, report = [json.loads(line) for line in capsys.readouterr().out.splitlines()]
    assert header["universe_sha256"] == sha256(manifest.read_bytes()).hexdigest()
    assert report == {
        "status": status,
        "started": started.isoformat(),
        "finished": finished.isoformat(),
        "elapsed_seconds": 180,
    }


def test_single_sweep_requires_five_minutes_after_next_cutoff(monkeypatch, capsys, tmp_path):
    closed = OPEN + timedelta(hours=6, minutes=30)
    launched = closed - INTERVAL + timedelta(seconds=1)
    namespace = module["main"].__globals__
    monkeypatch.setitem(namespace, "now", lambda: launched)
    monkeypatch.setitem(namespace, "sleep", lambda _: pytest.fail("Wait after rejecting the run"))
    monkeypatch.setitem(namespace, "sweep", lambda *_: pytest.fail("Public call near close"))

    result = module["run_pilot"](tmp_path / "symbols.txt", b"", OPEN, closed, single_sweep=True)

    assert result != 0
    assert "five minutes" in capsys.readouterr().err


def test_single_sweep_skips_a_cutoff_if_the_worker_wakes_a_minute_late(
    monkeypatch,
    capsys,
    tmp_path,
):
    cutoff = OPEN + INTERVAL
    times = iter([cutoff - timedelta(seconds=1), cutoff + timedelta(minutes=1)])
    namespace = module["main"].__globals__
    monkeypatch.setitem(namespace, "now", lambda: next(times))
    monkeypatch.setitem(namespace, "sleep", lambda _: None)
    monkeypatch.setitem(
        namespace,
        "sweep",
        lambda *_: pytest.fail("Public call after missed cutoff"),
    )

    result = module["run_pilot"](
        tmp_path / "symbols.txt",
        b"",
        OPEN,
        OPEN + 2 * INTERVAL,
        single_sweep=True,
    )

    assert result == 1
    assert json.loads(capsys.readouterr().out.splitlines()[-1]) == {
        "status": "missed",
        "cutoff": cutoff.isoformat(),
    }


def test_sweep_uses_its_original_cutoff_when_collector_starts_next_minute(
    monkeypatch,
    capsys,
    tmp_path,
):
    cutoff = OPEN + INTERVAL
    started = cutoff + timedelta(seconds=59)
    child_started = cutoff + timedelta(minutes=1)
    finished = child_started + timedelta(minutes=2)
    manifest = tmp_path / "symbols.txt"
    symbols = [f"ROW{i}" for i in range(500)]
    manifest.write_text("\n".join(symbols), encoding="ascii")
    collector = run_path(str(Path(__file__).resolve().parents[2] / "scripts/public_bars.py"))
    collector_globals = collector["main"].__globals__

    async def collect(_secret, requested, bar_end):
        bar_start = bar_end - timedelta(minutes=1)
        return {symbol: {"bar_start": bar_start.isoformat(), "close": 12} for symbol in requested}

    def run(command, **_kwargs: object):
        monkeypatch.setattr("sys.argv", command[1:])
        result = collector["main"]()
        captured = capsys.readouterr()
        return SimpleNamespace(stdout=captured.out, stderr=captured.err, returncode=result)

    monkeypatch.setenv("PUBLIC_SECRET_KEY", "fixture-only")
    monkeypatch.setitem(
        collector_globals,
        "datetime",
        SimpleNamespace(now=lambda _: child_started, fromisoformat=datetime.fromisoformat),
    )
    monkeypatch.setitem(collector_globals, "collect", collect)
    runner_globals = module["sweep"].__globals__
    monkeypatch.setattr(runner_globals["subprocess"], "run", run)
    monkeypatch.setitem(runner_globals, "now", lambda: finished)

    report = module["sweep"](manifest, started, cutoff + INTERVAL, OPEN, set(symbols))

    assert report["status"] == "passed"
    assert report["cutoff"] == cutoff
    assert report["exact"] == report["fresh"] == len(symbols)


@pytest.mark.parametrize(
    ("stderr", "expected"),
    [
        ("Public returned HTTP 429.\n", "throttled"),
        ("unexpected details", "collector_error"),
        (None, "timeout"),
    ],
)
def test_collector_failures_report_only_status(monkeypatch, stderr, expected):
    def run(command, **kwargs: object):
        assert Path(command[1]).name == "public_bars.py"
        assert command[2] == "@symbols.txt"
        assert kwargs["timeout"] == INTERVAL.total_seconds()
        if stderr is None:
            raise TimeoutExpired(command, INTERVAL.total_seconds())
        return SimpleNamespace(stdout="", stderr=stderr)

    namespace = module["sweep"].__globals__
    monkeypatch.setattr(namespace["subprocess"], "run", run)
    monkeypatch.setitem(namespace, "now", lambda: OPEN)
    assert module["sweep"](Path("symbols.txt"), OPEN, OPEN + INTERVAL, OPEN, set()) == {
        "status": expected,
    }


def test_session_publishes_only_passing_sweeps_and_never_logs_bars():
    current = OPEN
    pending = iter(["passed", "slow", "low_coverage", "passed", "passed"])
    reports = []
    published = []

    def advance(seconds):
        nonlocal current
        current += timedelta(seconds=seconds)

    def collect(started, _deadline):
        outcome = next(pending)
        advance(370 if outcome == "slow" else 160)
        report = {"status": "passed" if outcome == "slow" else outcome}
        if report["status"] == "passed":
            report["_bars"] = {"AAPL": {"bar_start": started.isoformat(), "close": 1.0}}
        return report

    module["run_session"](
        OPEN,
        OPEN + 6 * INTERVAL,
        collect,
        reports.append,
        clock=lambda: current,
        wait=advance,
        after=lambda report, bars: published.append((report["scheduled"], bars)),
    )

    assert [slot for slot, _ in published] == [OPEN + INTERVAL, OPEN + 5 * INTERVAL]
    assert all("_bars" not in report for report in reports)
    assert reports[-2]["sweeps_checked"] == len(published)
    assert [report["status"] for report in reports[:-2]] == [
        "passed",
        "timeout",
        "missed",
        "low_coverage",
        "passed",
    ]


def test_only_the_sp500_list_loads_the_publisher(monkeypatch):
    monkeypatch.setenv("STOCK_VISION_PUBLISH_DSN", "postgresql://writer@db.invalid/postgres")
    assert module["load_publisher"]("@pilot") is None
    monkeypatch.delenv("STOCK_VISION_PUBLISH_DSN")
    assert module["load_publisher"]("@sp500") is None


class RecordingPublisher:
    def __init__(self):
        self.days = []
        self.sweeps = []

    def record_day(self, day, status):
        self.days.append((day.isoformat(), status))
        return {"collector_day": status, "date": day.isoformat()}

    @staticmethod
    def session(opened, closed, universe_sha256) -> tuple:
        return (opened, closed, universe_sha256)

    def publish_sweep(self, bars, cutoff, fresh, session):
        self.sweeps.append((bars, cutoff, fresh, session))
        return {"publish": "published", "cutoff": cutoff}


@pytest.mark.usefixtures("sp500_lists")
def test_recurring_sp500_records_each_day_and_hands_over_the_publisher(monkeypatch, capsys):
    monkeypatch.setattr("sys.argv", ["public_session.py", "--recurring", "@sp500"])
    namespace = module["main"].__globals__
    publisher = RecordingPublisher()
    current = datetime.fromisoformat("2026-12-17T14:40:00+00:00")  # Late restart on Thursday.
    days = iter(["2026-12-18", "2029-01-01"])
    received = []

    def advance(_seconds):
        nonlocal current
        current = datetime.fromisoformat(f"{next(days)}T13:00:00+00:00")

    def collect_session(_path, _manifest, opened, _closed, *, single_sweep, publisher):
        assert not single_sweep
        received.append((opened.date().isoformat(), publisher))

    monkeypatch.setitem(namespace, "load_publisher", lambda _selector: publisher)
    monkeypatch.setitem(namespace, "now", lambda: current)
    monkeypatch.setitem(namespace, "sleep", advance)
    monkeypatch.setitem(namespace, "run_pilot", collect_session)

    assert module["main"]() == 1
    assert received == [("2026-12-18", publisher)]
    assert publisher.days == [("2026-12-17", "start_window_missed"), ("2026-12-18", "collecting")]
    capsys.readouterr()


def test_pilot_publishes_each_passing_sweep_with_its_session(monkeypatch, capsys, tmp_path):
    namespace = module["main"].__globals__
    manifest = b"AAPL\r\nMSFT\r\n"
    path = tmp_path / "symbols.txt"
    path.write_bytes(manifest)
    publisher = RecordingPublisher()
    closed = OPEN + timedelta(hours=6, minutes=30)
    bars = {"AAPL": None, "MSFT": None}

    def run_session(_opened, _closed, _collect, emit, *, after):
        after({"cutoff": OPEN + INTERVAL, "fresh": 0}, bars)
        emit({"passed": True})
        return True

    monkeypatch.setitem(namespace, "run_session", run_session)

    status = module["run_pilot"](
        path,
        manifest,
        OPEN,
        closed,
        single_sweep=False,
        publisher=publisher,
    )

    assert status == 0
    assert publisher.sweeps == [
        (bars, OPEN + INTERVAL, 0, (OPEN, closed, sha256(manifest).hexdigest())),
    ]
    records = [json.loads(line) for line in capsys.readouterr().out.splitlines()]
    assert records[1] == {"publish": "published", "cutoff": (OPEN + INTERVAL).isoformat()}


@pytest.mark.parametrize(("behavior", "reason"), [("raise", "error"), ("hang", "timeout")])
def test_storage_failures_never_stop_the_session(monkeypatch, capsys, behavior, reason):
    namespace = module["main"].__globals__
    monkeypatch.setitem(namespace, "STORAGE_WAIT_SECONDS", 0.05)
    release = Event()

    def broken():
        if behavior == "hang":
            release.wait(5)
        raise RuntimeError

    try:
        module["record_day"](
            SimpleNamespace(record_day=lambda _day, _status: broken()),
            OPEN.date(),
            "collecting",
        )
        failed = module["storage_call"](broken, {"publish": "failed", "cutoff": OPEN})
    finally:
        release.set()

    assert failed == {"publish": "failed", "cutoff": OPEN, "reason": reason}
    assert json.loads(capsys.readouterr().out) == {
        "collector_day": "collecting",
        "date": OPEN.date().isoformat(),
        "reason": reason,
    }


HEARTBEAT_URL = "https://hc-ping.invalid/00000000-secret-token"


def test_heartbeat_is_off_without_the_private_setting(monkeypatch):
    monkeypatch.delenv("STOCK_VISION_HEARTBEAT_URL", raising=False)
    assert module["load_heartbeat"]() is None


def test_heartbeat_refuses_a_url_that_is_not_https(monkeypatch, capsys):
    monkeypatch.setenv("STOCK_VISION_HEARTBEAT_URL", "http://hc-ping.invalid/secret-token")
    assert module["load_heartbeat"]() is None
    out = capsys.readouterr().out
    assert "not_https" in out
    assert "secret-token" not in out


def test_session_pings_only_after_passing_sweeps():
    current = OPEN
    pending = iter(["passed", "low_coverage", "slow", "passed"])
    pings = []

    def advance(seconds):
        nonlocal current
        current += timedelta(seconds=seconds)

    def collect(_started, _deadline):
        outcome = next(pending)
        advance(370 if outcome == "slow" else 160)
        return {"status": "passed" if outcome == "slow" else outcome}

    module["run_session"](
        OPEN,
        OPEN + 5 * INTERVAL,
        collect,
        lambda _report: None,
        clock=lambda: current,
        wait=advance,
        ping=lambda: pings.append(current),
    )

    assert len(pings) == 1  # slow became timeout, low_coverage failed, one slot was missed


@pytest.mark.parametrize("behavior", ["raise", "hang"])
def test_a_broken_or_hung_ping_never_delays_or_leaks_the_url(capsys, behavior):
    release = Event()

    def sender(url):
        if behavior == "hang":
            release.wait(5)
        raise RuntimeError(url)  # Real HTTP errors can carry the URL.

    started = datetime.now(UTC)
    worker = module["start_ping"](HEARTBEAT_URL, sender)
    assert (datetime.now(UTC) - started).total_seconds() < 1
    release.set()
    worker.join(2)

    out = capsys.readouterr().out
    assert json.loads(out) == {"heartbeat": "failed"}
    assert "secret-token" not in out


def test_ping_sends_a_bare_get_to_the_url_without_redirects(monkeypatch):
    seen = []

    class Response:
        def __enter__(self):
            return self

        def __exit__(self, *_exc):
            return False

    class Opener:
        def open(self, request, timeout):
            seen.append((request.full_url, request.get_method(), request.data, timeout))
            return Response()

    namespace = module["send_ping"].__globals__
    handlers = []
    monkeypatch.setitem(
        namespace,
        "build_opener",
        lambda *args: handlers.extend(args) or Opener(),
    )

    assert module["send_ping"](HEARTBEAT_URL) == {"heartbeat": "sent"}
    assert seen == [(HEARTBEAT_URL, "GET", None, 5)]
    assert handlers == [namespace["NoRedirects"]]


def test_pilot_hands_the_heartbeat_to_the_session(monkeypatch, tmp_path):
    namespace = module["main"].__globals__
    manifest = b"AAPL\r\n"
    path = tmp_path / "symbols.txt"
    path.write_bytes(manifest)
    received = {}

    def run_session(_opened, _closed, _collect, _emit, **extra):  # noqa: ANN003
        received.update(extra)
        return True

    monkeypatch.setitem(namespace, "run_session", run_session)
    monkeypatch.setenv("STOCK_VISION_HEARTBEAT_URL", HEARTBEAT_URL)

    module["run_pilot"](path, manifest, OPEN, OPEN + timedelta(hours=6), single_sweep=False)

    assert callable(received["ping"])


def test_concurrent_records_stay_one_json_object_per_line(capsys):
    per_writer = 200

    def write(label):
        for number in range(per_writer):
            module["emit"]({"writer": label, "number": number})

    workers = [Thread(target=write, args=(label,)) for label in ("a", "b", "c")]
    for worker in workers:
        worker.start()
    for worker in workers:
        worker.join()

    lines = capsys.readouterr().out.splitlines()
    assert len(lines) == 3 * per_writer
    assert all(json.loads(line)["writer"] in "abc" for line in lines)


@pytest.mark.parametrize(
    ("closes", "counts"),
    [
        ([10.0, 10.5, 11.0], {"never_priced": 0, "bad_price": 0, "price_jump": 0}),
        ([10.0, 11.0, 9.9], {"never_priced": 0, "bad_price": 0, "price_jump": 0}),
        ([10.0, None, 12.0], {"never_priced": 0, "bad_price": 0, "price_jump": 1}),
        ([10.0, 8.0, 8.0], {"never_priced": 0, "bad_price": 0, "price_jump": 1}),
        ([None, None, None], {"never_priced": 1, "bad_price": 0, "price_jump": 0}),
        ([10.0, "bad", 10.0], {"never_priced": 0, "bad_price": 1, "price_jump": 0}),
        # The fourth close is the check after the close, which sees the last five minutes.
        ([10.0, 10.0, 10.0, "bad"], {"never_priced": 0, "bad_price": 1, "price_jump": 0}),
        ([10.0, 10.0, 10.0, 12.0], {"never_priced": 0, "bad_price": 0, "price_jump": 1}),
    ],
)
def test_session_reports_the_days_data_quality_as_counts_only(closes, counts):
    current = OPEN
    pending = iter(closes)
    reports = []

    def advance(seconds):
        nonlocal current
        current += timedelta(seconds=seconds)

    def collect(started, _deadline):
        close = next(pending, 10.0 if closes[-1] is not None else None)
        value = 10.0 if close == "bad" else close
        bar = None if value is None else {"bar_start": started.isoformat(), "close": value}
        advance(160)
        return {
            "status": "passed",
            "_bars": {"SYNTH": bar, "OTHER": {"close": 5.0}},
            "_bad_close": ["SYNTH"] if close == "bad" else [],
        }

    module["run_session"](
        OPEN,
        OPEN + 4 * INTERVAL,
        collect,
        reports.append,
        clock=lambda: current,
        wait=advance,
    )

    assert reports[-2] == {
        "data_quality": "flagged" if any(counts.values()) else "ok",
        "sweeps_checked": 3,
        **counts,
        # The stub reports no cutoff, so it never proves the last window was seen.
        "close_checked": False,
    }
    assert "SYNTH" not in str(reports)


@pytest.mark.parametrize(
    ("closed", "late", "checked"),
    [
        (OPEN + 4 * INTERVAL, None, True),
        (OPEN + 4 * INTERVAL, {"status": "timeout"}, False),
        # Fresh enough to pass, but no bar for the final minute.
        (OPEN + 4 * INTERVAL, {"exact": 0}, False),
    ],
)
def test_the_close_check_runs_once_after_the_close_and_says_if_it_covered_it(closed, late, checked):
    current = OPEN
    calls, reports, published, pings = [], [], [], []

    def advance(seconds):
        nonlocal current
        current += timedelta(seconds=seconds)

    def collect(started, _deadline):
        calls.append(started)
        report = {"status": "passed", "_bars": {"SYNTH": {"close": 10.0}}, "cutoff": started}
        report["exact"] = 1
        if late and started == closed:
            report = {"status": "timeout"} if "status" in late else report | late
        advance(160)
        return report

    assert module["run_session"](
        OPEN,
        closed,
        collect,
        reports.append,
        clock=lambda: current,
        wait=advance,
        after=lambda report, _bars: published.append(report),
        ping=lambda: pings.append(1),
    )
    assert calls == [OPEN + slot * INTERVAL for slot in range(1, 5)]
    assert reports[-2]["close_checked"] is checked
    assert len(published) == len(pings) == len(calls) - 1  # Never published or pinged.
    assert reports[-1]["scheduled_sweeps"] == len(published)


def test_bad_closes_are_recorded_when_no_sweep_passes():
    current = OPEN
    reports = []

    def advance(seconds):
        nonlocal current
        current += timedelta(seconds=seconds)

    def collect(_started, _deadline):
        advance(160)
        return {"status": "low_coverage", "_bad_close": ["SYNTH"]}

    module["run_session"](
        OPEN,
        OPEN + 3 * INTERVAL,
        collect,
        reports.append,
        clock=lambda: current,
        wait=advance,
    )
    assert reports[-2] == {
        "data_quality": "flagged",
        "sweeps_checked": 0,
        "never_priced": None,
        "bad_price": 1,
        "price_jump": 0,
        "close_checked": False,
    }
    assert "SYNTH" not in str(reports)


@pytest.mark.parametrize(
    ("key", "outcome", "logged"),
    [("", "published", None), ("k", "published", "published"), ("k", RuntimeError, "error")],
)
def test_fundamentals_run_only_with_a_key_and_never_raise(
    monkeypatch,
    capsys,
    key,
    outcome,
    logged,
):
    namespace = module["main"].__globals__

    def run(*_args):
        if outcome is RuntimeError:
            raise RuntimeError(key)
        return outcome

    monkeypatch.setitem(sys.modules, "publish_fundamentals", SimpleNamespace(run=run))
    monkeypatch.setenv("FINNHUB_API_KEY", key)
    monkeypatch.setitem(namespace, "now", lambda: OPEN)

    module["load_fundamentals"](RecordingPublisher(), OPEN.date(), OPEN)

    records = [json.loads(line) for line in capsys.readouterr().out.splitlines()]
    expected = [] if logged is None else [{"fundamentals": logged, "date": str(OPEN.date())}]
    assert records == expected


@pytest.mark.parametrize(
    ("switch", "outcome", "logged"),
    [("", "published", None), ("on", "published", "published"), ("on", RuntimeError, "error")],
)
def test_earnings_run_only_when_switched_on_and_never_raise(
    monkeypatch,
    capsys,
    switch,
    outcome,
    logged,
):
    def run(*_args):
        if outcome is RuntimeError:
            message = "secret"
            raise RuntimeError(message)
        return outcome

    monkeypatch.setitem(sys.modules, "publish_earnings", SimpleNamespace(run=run))
    monkeypatch.setenv("FINNHUB_API_KEY", "k")
    monkeypatch.setenv("STOCK_VISION_EARNINGS", switch)

    module["load_earnings"](RecordingPublisher(), OPEN.date())

    records = [json.loads(line) for line in capsys.readouterr().out.splitlines()]
    expected = [] if logged is None else [{"earnings": logged, "date": str(OPEN.date())}]
    assert records == expected


@pytest.mark.parametrize(
    ("switch", "outcome", "logged"),
    [
        ("", "published", None),
        ("on", "published", "published"),
        ("on", RuntimeError, "error"),
    ],
)
def test_news_runs_only_when_switched_on_and_never_raises(
    monkeypatch,
    capsys,
    switch,
    outcome,
    logged,
):
    def run(*_args):
        if outcome is RuntimeError:
            raise RuntimeError(switch)
        return outcome

    monkeypatch.setitem(sys.modules, "publish_news", SimpleNamespace(run=run))
    monkeypatch.setenv("FINNHUB_API_KEY", "k")
    monkeypatch.setenv("STOCK_VISION_NEWS", switch)

    module["load_news"](RecordingPublisher(), OPEN.date())

    records = [json.loads(line) for line in capsys.readouterr().out.splitlines()]
    expected = [] if logged is None else [{"news": logged, "date": str(OPEN.date())}]
    assert records == expected


@pytest.mark.parametrize(
    ("switch", "outcome", "logged"),
    [
        ("", "published", None),
        ("on", "published", "published"),
        ("on", RuntimeError, "error"),
    ],
)
def test_filings_run_only_when_switched_on_and_never_raises(
    monkeypatch,
    capsys,
    switch,
    outcome,
    logged,
):
    def run(*_args):
        if outcome is RuntimeError:
            raise RuntimeError(switch)
        return outcome

    monkeypatch.setitem(sys.modules, "publish_filings", SimpleNamespace(run=run))
    monkeypatch.setenv("FINNHUB_API_KEY", "k")
    monkeypatch.setenv("STOCK_VISION_FILINGS", switch)

    module["load_filings"](RecordingPublisher(), OPEN.date())

    records = [json.loads(line) for line in capsys.readouterr().out.splitlines()]
    expected = [] if logged is None else [{"filings": logged, "date": str(OPEN.date())}]
    assert records == expected


@pytest.mark.parametrize(
    ("switch", "outcome", "logged"),
    [
        ("", "published", None),
        ("on", "published", "published"),
        ("on", RuntimeError, "error"),
    ],
)
def test_surprises_run_only_when_switched_on_and_never_raises(
    monkeypatch,
    capsys,
    switch,
    outcome,
    logged,
):
    def run(_key, _publisher, day, deadline):
        assert day == OPEN.date()
        assert deadline
        if outcome is RuntimeError:
            raise RuntimeError(switch)
        return outcome

    monkeypatch.setitem(sys.modules, "publish_surprises", SimpleNamespace(run=run))
    monkeypatch.setenv("FINNHUB_API_KEY", "k")
    monkeypatch.setenv("STOCK_VISION_SURPRISES", switch)

    module["load_surprises"](RecordingPublisher(), OPEN.date())

    records = [json.loads(line) for line in capsys.readouterr().out.splitlines()]
    expected = [] if logged is None else [{"surprises": logged, "date": str(OPEN.date())}]
    assert records == expected


@pytest.mark.parametrize(
    ("switch", "outcome", "logged"),
    [
        ("", "published", None),
        ("on", "published", "published"),
        ("on", RuntimeError, "error"),
    ],
)
def test_insiders_run_only_when_switched_on_and_never_raises(
    monkeypatch,
    capsys,
    switch,
    outcome,
    logged,
):
    def run(*_args):
        if outcome is RuntimeError:
            raise RuntimeError(switch)
        return outcome

    monkeypatch.setitem(sys.modules, "publish_insiders", SimpleNamespace(run=run))
    monkeypatch.setenv("FINNHUB_API_KEY", "k")
    monkeypatch.setenv("STOCK_VISION_INSIDERS", switch)

    module["load_insiders"](RecordingPublisher(), OPEN.date())

    records = [json.loads(line) for line in capsys.readouterr().out.splitlines()]
    expected = [] if logged is None else [{"insiders": logged, "date": str(OPEN.date())}]
    assert records == expected


@pytest.mark.parametrize(
    ("started", "result", "pings"),
    [
        pytest.param("2026-12-25T08:00", 0, ("10:00", "15:55", 72), id="holiday"),
        pytest.param("2026-12-25T14:02", 0, ("14:05", "15:55", 23), id="holiday-restart"),
        pytest.param("2026-12-24T09:00", 0, ("13:00", "15:55", 36), id="early-close"),
        pytest.param("2026-12-24T09:00", 1, None, id="early-close-failed"),
        pytest.param("2026-12-24T09:40", 0, None, id="early-close-missed-start"),
        pytest.param("2026-12-24T13:02", 0, None, id="early-close-restart"),
        pytest.param("2026-12-23T09:00", 0, None, id="full-day"),
        pytest.param("2026-12-26T09:00", 0, None, id="weekend"),
    ],
)
def test_heartbeat_covers_only_closed_hours_it_can_vouch_for(
    monkeypatch,
    tmp_path,
    started,
    result,
    pings,
):
    class NextDayError(Exception):
        pass

    eastern = ZoneInfo("America/New_York")
    current = datetime.fromisoformat(started).replace(tzinfo=eastern)
    day = current.date()
    sent = []

    def advance(seconds):
        nonlocal current
        current += timedelta(seconds=seconds)
        if current.date() != day:
            raise NextDayError

    namespace = module["main"].__globals__
    monkeypatch.setitem(namespace, "now", lambda: current.astimezone(UTC))
    monkeypatch.setitem(namespace, "sleep", advance)
    monkeypatch.setitem(namespace, "run_pilot", lambda *_args, **_kwargs: result)
    monkeypatch.setitem(
        namespace,
        "load_heartbeat",
        lambda: lambda: sent.append(current.strftime("%H:%M")),
    )

    with pytest.raises(NextDayError):
        module["run_market_days"](tmp_path / "symbols.txt", b"AAPL\r\n")

    assert ((sent[0], sent[-1], len(sent)) if sent else None) == pings


NTFY_TOPIC = "test-only-topic-0123456789abcdef"


class AlertPublisher:
    def __init__(self, due, matches=None):
        self.due, self.marked = due, []
        self.matches, self.matched, self.asked = matches, [], 0

    def due_filter_alerts(self):
        self.asked += 1
        return self.matches

    def mark_filter_alerts(self, delivered):
        self.matched.extend(delivered)

    def due_price_alerts(self, previous):
        self.previous = previous
        return self.due

    def mark_price_alerts(self, delivered):
        self.marked.extend(delivered)


def alert(symbol, side="above"):
    return {"symbol": symbol, "side": side, "level": 100, "close": 101.5, "day": "2026-12-28"}


def test_price_alerts_mark_only_what_was_delivered_and_log_counts():
    publisher = AlertPublisher([alert("AAA"), alert("BBB", "below")])
    sent = []

    def sender(topic, message):
        if sent:
            raise OSError(topic)
        sent.append(message)

    result = module["send_price_alerts"](publisher, NTFY_TOPIC, sender)

    assert sent == ["AAA is at $101.50, at or above your $100.00."]
    assert publisher.marked == [alert("AAA")]
    assert result == {"price_alerts": "sent", "sent": 1, "failed": 1}


@pytest.mark.parametrize(("change", "way"), [(4.2, "up 4.20%"), (-12.0, "down 12.00%")])
def test_a_move_alert_names_its_direction_and_percent(change, way):
    due = {**alert("AAA", "move"), "level": 4, "close": 104.2, "change": change}
    sent = []

    module["send_price_alerts"](
        AlertPublisher([due]),
        NTFY_TOPIC,
        lambda _topic, text: sent.append(text),
    )

    assert sent == [f"AAA is at $104.20, {way} from the previous close (your alert: 4%)."]


@pytest.mark.parametrize(
    ("change", "way", "times"),
    [(6.0, "up 6.00%", "3.0"), (-9.5, "down 9.50%", "4.8")],
)
def test_an_unusual_move_alert_compares_the_move_with_the_usual_one(change, way, times):
    due = {**alert("AAA", "unusual"), "level": 2.0, "close": 104.2, "change": change}

    assert module["alert_message"](due) == (
        f"AAA is at $104.20, {way} from the previous close, "
        f"{times} times its usual daily move of 2.00%."
    )


def match(name, *symbols):
    return {"side": "filter", "filter": name, "symbols": list(symbols), "day": "2026-12-28"}


@pytest.mark.parametrize(
    ("symbols", "words"),
    [
        (["AAA"], "AAA now matches"),
        (["AAA", "BBB"], "AAA, BBB now match"),
        ([f"A{n}" for n in range(10)], "A0, A1, A2, A3, A4, A5, A6, A7, A8, A9 now match"),
        (
            [f"A{n}" for n in range(12)],
            "A0, A1, A2, A3, A4, A5, A6, A7, A8, A9 and 2 more now match",
        ),
    ],
)
def test_a_filter_alert_names_the_filter_and_at_most_ten_stocks(symbols, words):
    message = module["alert_message"](match('Cheap "energy"', *symbols))

    assert message == f'{words} your saved filter "Cheap "energy"".'


def test_filter_matches_go_out_after_price_alerts_and_are_marked_apart():
    publisher = AlertPublisher([alert("AAA")], [match("Cheap", "BBB")])
    sent = []

    result = module["send_price_alerts"](publisher, NTFY_TOPIC, lambda _t, text: sent.append(text))

    assert sent == [
        "AAA is at $101.50, at or above your $100.00.",
        'BBB now matches your saved filter "Cheap".',
    ]
    assert publisher.marked == [alert("AAA")]
    assert publisher.matched == [match("Cheap", "BBB")]
    assert result == {"price_alerts": "sent", "sent": 2, "failed": 0}


def test_a_failed_price_send_leaves_filter_matches_unasked():
    publisher = AlertPublisher([alert("AAA")], [match("Cheap", "BBB")])

    def sender(_topic, _message):
        raise OSError

    result = module["send_price_alerts"](publisher, NTFY_TOPIC, sender)

    assert (publisher.asked, publisher.matched) == (0, [])
    assert result == {"price_alerts": "sent", "sent": 0, "failed": 1}


def test_only_delivered_filter_alerts_are_marked():
    publisher = AlertPublisher([], [match("First", "AAA"), match("Second", "BBB")])
    sent = []

    def sender(_topic, message):
        if sent:
            raise OSError
        sent.append(message)

    result = module["send_price_alerts"](publisher, NTFY_TOPIC, sender)

    assert publisher.matched == [match("First", "AAA")]
    assert result == {"price_alerts": "sent", "sent": 1, "failed": 1}


@pytest.mark.parametrize("matches", [None, []])
def test_price_alerts_are_unchanged_without_filter_matches(matches):
    publisher = AlertPublisher([alert("AAA")], matches)

    result = module["send_price_alerts"](publisher, NTFY_TOPIC, lambda _t, _text: None)

    assert result == {"price_alerts": "sent", "sent": 1, "failed": 0}
    assert publisher.matched == []


@pytest.mark.parametrize(("due", "outcome"), [([], "none"), (None, "unavailable")])
def test_price_alerts_with_nothing_due_send_nothing(due, outcome):
    result = module["send_price_alerts"](AlertPublisher(due), NTFY_TOPIC, pytest.fail)

    assert result == {"price_alerts": outcome}


@pytest.mark.parametrize(
    ("day", "before"),
    [
        (date(2026, 12, 9), "2026-12-08"),
        (date(2026, 12, 7), "2026-12-04"),  # A weekend.
        (date(2026, 9, 8), "2026-09-04"),  # Labor Day.
        (date(2099, 1, 5), ""),  # Past the calendar.
    ],
)
def test_moves_are_measured_from_the_previous_trading_day(day, before):
    assert module["previous_session"](day) == before


@pytest.mark.parametrize(("change", "way"), [(2.5, "up"), (-3, "down")])
def test_a_sector_alert_names_the_sector_and_the_way_it_moved(change, way):
    alert = {"side": "sector", "sector": "Energy", "change": change, "level": 2}

    assert module["alert_message"](alert) == (
        f"Energy is {way} {abs(change):.2f}% from the previous close "
        "(its middle stock; your alert: 2%)."
    )


@pytest.mark.parametrize("topic", ["", "  ", "short", "has space " * 4, "a/b" * 10])
def test_price_alerts_stay_off_without_a_long_topic(monkeypatch, capsys, topic):
    monkeypatch.setenv("STOCK_VISION_NTFY_TOPIC", topic)

    assert module["load_price_alerts"](AlertPublisher([])) is None
    out = capsys.readouterr().out
    assert not topic.strip() or topic.strip() not in out


@pytest.mark.parametrize(("publish", "calls"), [("published", 1), ("failed", 0)])
def test_pilot_checks_alerts_only_after_stored_prices(monkeypatch, tmp_path, publish, calls):
    namespace = module["main"].__globals__
    manifest = b"AAPL\r\n"
    path = tmp_path / "symbols.txt"
    path.write_bytes(manifest)

    class Publisher(RecordingPublisher):
        def publish_sweep(self, bars, cutoff, fresh, session):
            super().publish_sweep(bars, cutoff, fresh, session)
            return {"publish": publish}

    publisher = Publisher()
    checked = []

    def run_session(_opened, _closed, _collect, _emit, **extra):  # noqa: ANN003
        extra["after"]({"cutoff": OPEN + INTERVAL, "fresh": 0}, {"AAPL": None})
        return True

    monkeypatch.setitem(namespace, "run_session", run_session)
    monkeypatch.setitem(namespace, "load_price_alerts", lambda _p: lambda: checked.append(1))

    module["run_pilot"](
        path,
        manifest,
        OPEN,
        OPEN + timedelta(hours=6),
        single_sweep=False,
        publisher=publisher,
    )

    assert len(checked) == calls


@pytest.mark.parametrize(
    ("settings", "outcome", "logged"),
    [
        (("", "k"), "published", None),
        (("on", ""), "published", None),
        (("on", "k"), "published", "published"),
        (("on", "k"), RuntimeError, "error"),
    ],
)
def test_analyst_ratings_run_only_when_switched_on_and_never_raise(
    monkeypatch,
    capsys,
    settings,
    outcome,
    logged,
):
    switch, key = settings
    shares = []

    def run(_key, _publisher, wanted, _deadline):
        shares.append(wanted)
        if outcome is RuntimeError:
            raise RuntimeError(key)
        return outcome

    fake = SimpleNamespace(run=run, PER_DAY=7)
    monkeypatch.setitem(sys.modules, "publish_analyst_ratings", fake)
    monkeypatch.setenv("FINNHUB_API_KEY", key)
    monkeypatch.setenv("STOCK_VISION_ANALYSTS", switch)

    module["load_analyst_ratings"](RecordingPublisher(), OPEN.date())

    records = [json.loads(line) for line in capsys.readouterr().out.splitlines()]
    expected = [] if logged is None else [{"analysts": logged, "date": str(OPEN.date())}]
    assert records == expected
    assert shares == ([] if logged is None else [7])
