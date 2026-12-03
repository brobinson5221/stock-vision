# ruff: noqa: INP001, S101 -- Offline scheduling fixtures.
import json
from datetime import UTC, datetime, timedelta
from hashlib import sha256
from pathlib import Path
from runpy import run_path
from subprocess import TimeoutExpired
from types import SimpleNamespace

import pytest

module = run_path(str(Path(__file__).resolve().parents[2] / "scripts/public_session.py"))
OPEN = datetime(2026, 12, 2, 14, 30, tzinfo=UTC)
INTERVAL = timedelta(minutes=5)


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
    bars.update(dict.fromkeys(map(str, range(len(starts), 500))))
    payload = {"cutoff": started.isoformat(), "bars": bars}

    assert module["measure"](payload, started, finished, OPEN) == {
        "status": "passed",
        "cutoff": started,
        "exact": 474,
        "fresh": 475,
        "missing": 24,
        "oldest_bar_age_seconds": 360,
    }
    assert (
        module["measure"](payload, started, finished + timedelta(seconds=1), OPEN)["status"]
        == "low_coverage"
    )


@pytest.mark.parametrize("status", ["passed", "throttled"])
def test_single_sweep_reports_only_aggregate_results(monkeypatch, capsys, tmp_path, status):
    started = OPEN + 2 * INTERVAL
    finished = started + timedelta(minutes=3)
    manifest = tmp_path / "symbols500.txt"
    manifest.write_text("\n".join(f"ROW{i}" for i in range(500)), encoding="utf-8")
    namespace = module["main"].__globals__
    times = iter([started, started, finished])
    calls = []

    def collect(symbols, sweep_start, deadline, opened):
        calls.append((symbols, sweep_start, deadline, opened))
        return {"status": status}

    monkeypatch.setitem(namespace, "now", lambda: next(times))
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
    assert calls == [(manifest, started, started + INTERVAL, OPEN)]
    header, report = [json.loads(line) for line in capsys.readouterr().out.splitlines()]
    assert header["universe_sha256"] == sha256(manifest.read_bytes()).hexdigest()
    assert report == {
        "status": status,
        "started": started.isoformat(),
        "finished": finished.isoformat(),
        "elapsed_seconds": 180,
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

    report = module["sweep"](manifest, started, cutoff + INTERVAL, OPEN)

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
    assert module["sweep"](Path("symbols.txt"), OPEN, OPEN + INTERVAL, OPEN) == {
        "status": expected,
    }
