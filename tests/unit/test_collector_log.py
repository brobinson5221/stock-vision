# ruff: noqa: INP001, S101 -- Offline collector log fixtures.
import json
import subprocess
import sys
from datetime import datetime, timedelta
from pathlib import Path

import pytest

CHECKER = Path(__file__).resolve().parents[2] / "scripts/check_collector_log.py"
OPEN = datetime.fromisoformat("2026-12-04T09:30:00-05:00")
CLOSE = OPEN.replace(hour=16, minute=0)


@pytest.mark.parametrize(
    ("missing_record", "expected_status", "observed_sweeps", "observed_passes"),
    [
        (None, "passed", 77, 74),
        ("summary", "incomplete", 77, 74),
        ("sweep", "incomplete", 76, 73),
    ],
    ids=["complete", "missing-summary", "missing-sweep"],
)
def test_checker_preserves_pilot_result_across_restarts(
    tmp_path,
    missing_record,
    expected_status,
    observed_sweeps,
    observed_passes,
):
    header = {"open": OPEN.isoformat(), "close": CLOSE.isoformat()}
    source = tmp_path / "worker.jsonl"
    statuses = ["passed"] * 74 + ["timeout", "timeout", "low_coverage"]
    sweeps = [
        {"scheduled": (OPEN + timedelta(minutes=5 * slot)).isoformat(), "status": status}
        for slot, status in enumerate(statuses, 1)
    ]
    summary = {
        "scheduled_sweeps": 77,
        "outcomes": {"passed": 74, "timeout": 2, "low_coverage": 1},
        "sustained_throttling": False,
        "passed": True,
    }
    restart = {**summary, "outcomes": {"missed": 77}, "passed": False}
    if missing_record == "sweep":
        sweeps.pop(58)
    rows = [header, *sweeps, sweeps[-1]]
    if missing_record != "summary":
        rows.append(summary)
    rows.extend([header, restart, header, restart])
    rows.extend([{"open": "2026-12-07T09:30:00-05:00"}, restart])
    source.write_text("\n".join(map(json.dumps, rows)), encoding="utf-8")

    result = subprocess.run(  # noqa: S603 -- Local checker with a generated fixture.
        [sys.executable, str(CHECKER), "2026-12-04", str(source)],
        capture_output=True,
        text=True,
        check=False,
    )

    assert result.returncode == int(expected_status != "passed")
    report = json.loads(result.stdout)
    assert report == {
        "date": "2026-12-04",
        "status": expected_status,
        "scheduled_sweeps": 77,
        "observed_sweeps": observed_sweeps,
        "outcomes": {**summary["outcomes"], "passed": observed_passes},
        "extra_summaries": 2,
        "sustained_throttling": False if expected_status == "passed" else None,
        "publishes": {},
    }


def test_checker_counts_private_publishes_beside_the_verdict(tmp_path):
    header = {"open": OPEN.isoformat(), "close": CLOSE.isoformat()}
    sweeps = [
        {"scheduled": (OPEN + timedelta(minutes=5 * slot)).isoformat(), "status": "passed"}
        for slot in range(1, 78)
    ]
    publishes = [
        {"publish": "published", "cutoff": sweeps[0]["scheduled"]},
        {"publish": "duplicate", "cutoff": sweeps[1]["scheduled"]},
        {"publish": "failed", "cutoff": sweeps[2]["scheduled"], "reason": "connection"},
    ]
    summary = {
        "scheduled_sweeps": 77,
        "outcomes": {"passed": 77},
        "sustained_throttling": False,
        "passed": True,
    }
    source = tmp_path / "worker.jsonl"
    rows: list[object] = [header, {"collector_day": "collecting", "date": "2026-12-04"}]
    rows += [*sweeps[:3], *publishes, *sweeps[3:], summary]
    source.write_text("\n".join(map(json.dumps, rows)), encoding="utf-8")

    result = subprocess.run(  # noqa: S603 -- Local checker with a generated fixture.
        [sys.executable, str(CHECKER), "2026-12-04", str(source)],
        capture_output=True,
        text=True,
        check=False,
    )

    report = json.loads(result.stdout)
    assert result.returncode == 0
    assert report["status"] == "passed"
    assert report["publishes"] == {"published": 2, "failed": 1}
