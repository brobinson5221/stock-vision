# ruff: noqa: INP001, S101, S311, PLR2004 -- Seeded random data, so a failure repeats.
"""Random and damaged data through the collector: missing, zero, huge, late and repeated."""

import json
import random
import sys
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from runpy import run_path
from types import SimpleNamespace

import pytest

SCRIPTS = Path(__file__).resolve().parents[2] / "scripts"
sys.path.insert(0, str(SCRIPTS))  # The publishers import each other by name.
bars_module = run_path(str(SCRIPTS / "public_bars.py"))
session_module = run_path(str(SCRIPTS / "public_session.py"))
snapshot_module = run_path(str(SCRIPTS / "publish_snapshot.py"))
news_module = run_path(str(SCRIPTS / "publish_news.py"))
fundamentals_module = run_path(str(SCRIPTS / "publish_fundamentals.py"))
earnings_module = run_path(str(SCRIPTS / "publish_earnings.py"))

RUNS = 1000
OPEN = datetime(2026, 12, 2, 14, 30, tzinfo=UTC)
CLOSE = OPEN + timedelta(hours=6, minutes=30)
CUTOFF = OPEN + timedelta(minutes=10)
MINUTE = timedelta(minutes=1)
INTERVAL = timedelta(minutes=5)
ODD = (
    None,
    True,
    0,
    -1,
    1,
    0.5,
    1e-9,
    1e308,
    10**400,
    float("inf"),
    float("nan"),
    "",
    "0",
    "-1",
    "nan",
    "inf",
    "1e999",
    "abc",
    "AAA",
    "é\0",
    "x" * 2000,
    [],
    [1],
    {},
)
PRICES = (None, "", "abc", "0", "-3", "nan", "inf", "1e999", "12.5", 7, 0.01, 1e9)
VOLUMES = (None, "", "abc", -1, 0, 5, 10**18, float("inf"), float("nan"))


def stamp(rng):
    moment = CUTOFF + rng.randint(-20, 3) * MINUTE + timedelta(seconds=rng.choice((0, 0, 0, 30)))
    moment -= timedelta(days=rng.choice((0, 0, 0, 1)))
    text = moment.isoformat()
    return rng.choice((text, text, text, text[:-6], "not a time", None))


def test_completed_bar_takes_the_newest_good_close_in_any_order():
    rng = random.Random(1)
    for _ in range(RUNS):
        rows = [
            SimpleNamespace(
                timestamp=stamp(rng),
                close=rng.choice(PRICES),
                volume=rng.choice(VOLUMES),
            )
            for _ in range(rng.randint(0, 8))
        ]
        bar = bars_module["completed_bar"](rows, CUTOFF)
        usable = []
        for row in rows:
            try:
                moment, close = datetime.fromisoformat(row.timestamp), float(row.close)
            except TypeError, ValueError:
                continue
            today = moment.tzinfo and moment.date() == OPEN.date() and moment < CUTOFF
            if today and not moment.second and 0 < close < float("inf"):
                usable.append(moment)
        json.dumps(bar, allow_nan=False)
        if usable:
            assert datetime.fromisoformat(bar["bar_start"]) == max(usable)
            assert bar["close"] > 0
            assert bar.get("volume", 0) >= 0
        else:
            assert not (bar or {}).keys() - {"bad_close"}


def test_completed_bar_keeps_the_later_of_two_bars_for_the_same_minute():
    minute = (CUTOFF - MINUTE).isoformat()
    rows = [SimpleNamespace(timestamp=minute, close=close, volume=1) for close in ("10", "11")]
    assert bars_module["completed_bar"](rows, CUTOFF)["close"] == 11.0


def test_payload_keeps_only_bars_inside_the_session():
    rng = random.Random(2)
    session = snapshot_module["Session"](OPEN, CLOSE, "0" * 64)
    for _ in range(RUNS):
        bars = {
            f"T{index}": rng.choice(
                (
                    None,
                    {
                        "bar_start": (CUTOFF + rng.randint(-600, 600) * MINUTE).isoformat(),
                        "close": rng.choice((0.01, 12.5, 1e9)),
                        **rng.choice(({}, {"volume": 0}, {"volume": 9})),
                    },
                ),
            )
            for index in range(rng.randint(0, 6))
        }
        payload = snapshot_module["build_payload"](bars, CUTOFF, 0, session)
        volumes = snapshot_module["build_volumes"](payload, bars)
        assert [row["symbol"] for row in payload["rows"]] == sorted(bars)
        for row in payload["rows"]:
            assert (row["close"] is None) == (row["bar_end"] is None)
            if row["bar_end"] is not None:
                assert OPEN < datetime.fromisoformat(row["bar_end"]) <= CUTOFF
        assert volumes.keys() <= {row["symbol"] for row in payload["rows"] if row["close"]}


def test_a_session_of_random_sweep_outcomes_always_ends_with_counts_only():
    """Slow, failed, throttled and late sweeps in any order, with no ticker or price logged."""
    for seed in range(300):
        rng = random.Random(seed)
        clock = OPEN
        slots = rng.randint(1, 20)
        reports, published = [], []

        def collect(started, _deadline, rng=rng):
            nonlocal clock
            clock = started + timedelta(seconds=rng.choice((1, 30, 200, 299, 301, 700)))
            status = rng.choice(("passed", "passed", "low_coverage", "throttled", "timeout"))
            report = {"status": status}
            if status == "passed":
                report["_bars"] = {
                    "ZZTOP": rng.choice((None, {"close": 123.45}, {"close": 999.0})),
                }
            if rng.random() < 0.1:
                report["_bad_close"] = ["ZZTOP"]
            return report

        def wait(seconds):
            nonlocal clock
            assert 0 < seconds <= 60
            clock += timedelta(seconds=seconds)

        closed = OPEN + (slots + 1) * INTERVAL
        passed = session_module["run_session"](
            OPEN,
            closed,
            collect,
            reports.append,
            clock=lambda: clock,  # noqa: B023 -- Used only inside this iteration.
            wait=wait,
            after=lambda report, bars: published.append((report["status"], bars)),  # noqa: B023
        )
        summary = reports[-1]
        assert summary["scheduled_sweeps"] == sum(summary["outcomes"].values()) == slots, seed
        assert passed is summary["passed"]
        assert all(status == "passed" for status, _ in published), seed
        assert len(published) == summary["outcomes"].get("passed", 0), seed
        text = json.dumps(reports, default=str)
        assert not any(secret in text for secret in ("ZZTOP", "123.45", "999.0")), seed


def test_damaged_sp500_changes_are_refused_with_a_handled_error():
    rng = random.Random(3)
    base = ["AAA", "BBB", "CCC"]
    good = {"effective_session": "2026-12-01", "add": ["DDD"], "remove": ["AAA"]}
    for _ in range(RUNS * 3):
        change: dict[str, object] = dict(good)
        for _ in range(rng.randint(0, 2)):
            key = rng.choice((*good, "extra"))
            change[key] = rng.choice((*ODD[:8], "2026-13-01", [], ["AAA"], ["DDD"], [None], [{}]))
        changes = rng.choice(([change], [change, good], [change, change], change, [None], [1]))
        try:
            result = session_module["apply_sp500_changes"](
                base,
                json.dumps(changes),
                date(2026, 12, 2),
            )
        except AttributeError, TypeError, ValueError:
            continue  # What load_sp500_manifest treats as an invalid list.
        assert result == sorted(set(result)) or result == base
        assert len(result) == len(set(result))


def test_damaged_provider_replies_never_become_unstorable_rows():
    rng = random.Random(4)
    keys = [name for name, _ in fundamentals_module["FIELDS"].values()]
    for _ in range(RUNS):
        metric = {name: rng.choice((*ODD, 1234.5, -2.5)) for name in keys if rng.random() < 0.8}
        row = fundamentals_module["to_row"]("AAA", metric)
        json.dumps(row, allow_nan=False)
        for column in fundamentals_module["POSITIVE"]:
            assert row[column] is None or row[column] > 0

        story = {
            "headline": rng.choice((*ODD, "News")),
            "source": rng.choice((*ODD, "Wire")),
            "url": rng.choice((*ODD, "https://example.test/a", "javascript:alert(1)")),
            "datetime": rng.choice((*ODD, 1_795_000_000)),
        }
        item = news_module["to_item"](rng.choice((story, story, *ODD)))
        if item is not None:
            json.dumps(item, allow_nan=False)
            assert item["url"].startswith("https://")
            assert "\0" not in item["headline"] + item["source"]
            assert len(item["headline"]) <= 300
            assert len(item["source"]) <= 100


@pytest.mark.parametrize("seed", range(20))
def test_earnings_ignores_entries_for_other_days_and_tickers(monkeypatch, seed):
    rng = random.Random(seed)

    def fetch(_client, day, _sleep):
        good = {"symbol": "AAA", "date": day.isoformat(), "hour": "bmo"}
        return [
            rng.choice(
                (
                    good,
                    good | {"hour": "later"},
                    good | {"hour": None},
                    good | {"symbol": "ZZZ"},
                    good | {"symbol": None},
                    good | {"date": "2020-01-01"},
                    None,
                    "AAA",
                ),
            )
            for _ in range(rng.randint(0, 5))
        ]

    monkeypatch.setitem(earnings_module["collect"].__globals__, "fetch", fetch)
    payload = earnings_module["collect"](None, ["AAA"], date(2026, 12, 2))
    days = [row["date"] for row in payload["rows"]]
    assert days == sorted(set(days))
    for row in payload["rows"]:
        assert row["symbol"] == "AAA"
        assert row["hour"] in earnings_module["HOURS"]
        assert payload["from"] <= row["date"] <= payload["to"]
