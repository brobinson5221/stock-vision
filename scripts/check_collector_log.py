# ruff: noqa: INP001 -- Standalone offline log checker.
"""Summarize one trading day from chronological collector JSON Lines."""

import argparse
import json
import sys
from collections import Counter
from datetime import date, datetime, time
from pathlib import Path

from public_session import INTERVAL, MIN_PASS_PERCENT


def read_records(lines):
    for number, line in enumerate(lines, 1):
        if not line.strip():
            continue
        try:
            record = json.loads(line)
        except json.JSONDecodeError:
            message = f"Invalid JSON on line {number}."
            raise ValueError(message) from None
        if not isinstance(record, dict):
            message = f"Expected an object on line {number}."
            raise TypeError(message)
        yield record


def scheduled_slots(record, trading_date):
    opened = datetime.fromisoformat(record["open"])
    if opened.date() != trading_date:
        return set()
    closed = datetime.fromisoformat(record["close"])
    if (
        opened.utcoffset() is None
        or opened.utcoffset() != closed.utcoffset()
        or closed.date() != trading_date
        or opened.time() != time(9, 30)
        or closed.time() not in (time(13), time(16))
    ):
        message = "Invalid session boundaries."
        raise ValueError(message)
    return {opened + INTERVAL * slot for slot in range(1, (closed - opened) // INTERVAL)}


def summarize(records, trading_date):  # noqa: C901 -- One pass keeps restart attempts aligned.
    attempts = extra_summaries = 0
    matching_session = first_attempt = conflict = False
    slots = set()
    sweeps = {}
    publishes = Counter()
    summary = None
    for record in records:
        if "open" in record:
            window = scheduled_slots(record, trading_date)
            matching_session = bool(window)
            attempts += matching_session
            first_attempt = matching_session and attempts == 1
            if first_attempt:
                slots = window
        elif "scheduled_sweeps" in record and matching_session:
            if first_attempt and summary is None:
                summary = record
            else:
                extra_summaries += 1
        elif first_attempt and "publish" in record:
            # Private publishing is reported beside the sweep verdict, never inside it.
            publishes[
                "published" if record["publish"] in ("published", "duplicate") else "failed"
            ] += 1
        elif first_attempt and "scheduled" in record:
            slot = datetime.fromisoformat(record["scheduled"])
            outcome = record["status"]
            if slot not in slots or not isinstance(outcome, str) or not outcome:
                message = "Invalid scheduled sweep record."
                raise ValueError(message)
            conflict |= sweeps.setdefault(slot, outcome) != outcome

    outcomes = Counter(sweeps.values())
    status = "incomplete"
    throttled = None
    if (
        summary is not None
        and not conflict
        and len(sweeps) == len(slots) == summary.get("scheduled_sweeps")
        and outcomes == summary.get("outcomes")
        and isinstance(summary.get("sustained_throttling"), bool)
    ):
        sustained = summary["sustained_throttling"]
        passed = outcomes["passed"] * 100 >= MIN_PASS_PERCENT * len(slots) and not sustained
        if summary.get("passed") is passed:
            status = "passed" if passed else "failed"
            throttled = sustained
    return {
        "date": trading_date.isoformat(),
        "status": status,
        "scheduled_sweeps": len(slots),
        "observed_sweeps": len(sweeps),
        "outcomes": dict(outcomes),
        "extra_summaries": extra_summaries,
        "sustained_throttling": throttled,
        "publishes": dict(publishes),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("date", type=date.fromisoformat, help="Trading date in Eastern time")
    parser.add_argument("log", type=Path, help="Local aggregate JSON Lines file")
    args = parser.parse_args()
    try:
        with args.log.open(encoding="utf-8-sig") as log:
            result = summarize(read_records(log), args.date)
    except OSError, UnicodeError, ValueError, TypeError, KeyError:
        parser.error("Could not read valid aggregate collector JSON Lines.")
    print(json.dumps(result, sort_keys=True))
    return int(result["status"] != "passed")


if __name__ == "__main__":
    sys.exit(main())
