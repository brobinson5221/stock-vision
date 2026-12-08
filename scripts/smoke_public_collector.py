# ruff: noqa: INP001 -- Standalone synthetic collector check.
"""Check the installed collector and session measurement without provider calls."""

import argparse
import json
import os
import signal
import sys
from datetime import UTC, datetime
from types import SimpleNamespace

from public_bars import completed_bar
from public_session import INTERVAL, MINUTE, UNIVERSE_SIZE, measure


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--stay-alive", action="store_true", help="Wait for shutdown after success")
    args = parser.parse_args()
    if args.stay_alive:
        signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
    started = datetime.now(UTC)
    cutoff = started.replace(hour=15, minute=0, second=0, microsecond=0)
    row = SimpleNamespace(timestamp=(cutoff - MINUTE).isoformat(), close=12)
    bar = completed_bar([row], cutoff)
    bars = {f"ROW{i}": bar for i in range(UNIVERSE_SIZE - 1)}
    bars["MISSING"] = None
    payload = {"cutoff": cutoff.isoformat(), "bars": bars}
    report = measure(payload, cutoff, cutoff, cutoff - INTERVAL, set(bars))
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
    if passed and args.stay_alive:
        signal.pause()
    return int(not passed)


if __name__ == "__main__":
    raise SystemExit(main())
