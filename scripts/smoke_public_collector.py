# ruff: noqa: INP001 -- Standalone synthetic collector check.
"""Check the installed collector and session measurement without provider calls."""

import json
import os
from datetime import UTC, datetime
from types import SimpleNamespace

from public_bars import completed_bar
from public_session import INTERVAL, MINUTE, UNIVERSE_SIZE, measure


def main():
    started = datetime.now(UTC)
    cutoff = started.replace(hour=15, minute=0, second=0, microsecond=0)
    row = SimpleNamespace(timestamp=(cutoff - MINUTE).isoformat(), close=12)
    bar = completed_bar([row], cutoff)
    bars = {f"ROW{i}": bar for i in range(UNIVERSE_SIZE - 1)}
    bars["MISSING"] = None
    payload = {"cutoff": cutoff.isoformat(), "bars": bars}
    report = measure(payload, cutoff, cutoff, cutoff - INTERVAL)
    uid = os.getuid()
    passed = (
        uid != 0
        and report["status"] == "passed"
        and report["exact"] == report["fresh"] == UNIVERSE_SIZE - 1
        and report["missing"] == 1
    )
    print(
        json.dumps(
            {
                "synthetic": True,
                "uid": uid,
                "started": started,
                "finished": datetime.now(UTC),
                "passed": passed,
                **report,
            },
            default=datetime.isoformat,
        ),
    )
    return int(not passed)


if __name__ == "__main__":
    raise SystemExit(main())
