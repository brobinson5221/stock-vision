# ruff: noqa: INP001 -- Standalone private session runner.
"""Measure the Public collector over one regular U.S. equity session."""

import argparse
import csv
import json
import re
import signal
import subprocess
import sys
from collections import Counter
from datetime import UTC, datetime, time, timedelta
from hashlib import sha256
from os import getenv
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Event
from time import sleep

INTERVAL = timedelta(minutes=5)
MINUTE = timedelta(minutes=1)
UNIVERSE_SIZE = 500
MIN_FRESH = 475
MIN_PASS_PERCENT = 95
THROTTLE_LIMIT = 2
PILOT_ENV = "STOCK_VISION_PILOT_SYMBOLS"
PILOT_SOURCE_DATE = "2026-11-27"
PILOT_SHA256 = "fffd1cd0e36ad642ee575788933490ab98b015fe960d4578c67390e9a5cb47f4"
IJR_TICKER = re.compile(r"[A-Z0-9]+(?:[ .-][A-Z0-9]+)?")


def now():
    return datetime.now(UTC)


def emit(report):
    print(json.dumps(report, default=datetime.isoformat), flush=True)


def pilot_manifest(symbols):
    # Match the archived Windows manifest even when running in Linux.
    return ("\r\n".join(symbols) + "\r\n").encode()


def ijr_symbols(holdings):
    with holdings.open(encoding="utf-8-sig", newline="") as file:
        rows = csv.reader(file, strict=True)
        as_of = None
        for row in rows:
            if row[:1] == ["Fund Holdings as of"]:
                as_of = row[1:]
            if row and row[0] == "Ticker":
                header = row
                break
        else:
            return []
        if as_of != ["Nov 27, 2026"] or not {"Ticker", "Asset Class", "Location"} <= set(header):
            return []
        ticker = header.index("Ticker")
        asset_class = header.index("Asset Class")
        location = header.index("Location")
        candidates = (
            re.sub(r"[ .]", "-", row[ticker].strip())
            for row in rows
            if len(row) == len(header)
            and row[asset_class] == "Equity"
            and row[location] == "United States"
            and IJR_TICKER.fullmatch(row[ticker].strip())
        )
        return list(dict.fromkeys(candidates))[:UNIVERSE_SIZE]


def prepare_ijr(holdings):
    try:
        symbols = ijr_symbols(holdings)
    except OSError, UnicodeError, csv.Error:
        symbols = []
    if len(symbols) != UNIVERSE_SIZE or sha256(pilot_manifest(symbols)).hexdigest() != PILOT_SHA256:
        sys.stderr.write("The IJR holdings did not reproduce the pinned pilot manifest.\n")
        return 1
    print(",".join(symbols))
    return 0


def load_pilot_manifest():
    value = getenv(PILOT_ENV)
    symbols = value.split(",") if value else []
    manifest = pilot_manifest(symbols)
    passed = (
        len(symbols) == len(set(symbols)) == UNIVERSE_SIZE
        and sha256(manifest).hexdigest() == PILOT_SHA256
    )
    emit({"source_date": PILOT_SOURCE_DATE, "symbol_count": len(symbols), "passed": passed})
    return manifest if passed else None


def wait_for_shutdown(status):
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(status))
    Event().wait()


def measure(payload, started, finished, opened):
    cutoff = datetime.fromisoformat(payload["cutoff"])
    ends = [
        datetime.fromisoformat(bar["bar_start"]) + MINUTE
        for bar in payload["bars"].values()
        if bar is not None
    ]
    if len(payload["bars"]) != UNIVERSE_SIZE or cutoff != started.replace(second=0, microsecond=0):
        return {"status": "invalid_response"}
    ages = [
        (finished - end).total_seconds() for end in ends if opened < end <= min(cutoff, finished)
    ]
    fresh = sum(age <= INTERVAL.total_seconds() for age in ages)
    return {
        "status": "passed"
        if fresh >= MIN_FRESH and finished - started <= INTERVAL
        else "low_coverage",
        "cutoff": cutoff,
        "exact": ends.count(cutoff),
        "fresh": fresh,
        "missing": UNIVERSE_SIZE - len(ages),
        "oldest_bar_age_seconds": max(ages, default=None),
    }


def sweep(symbols, started, deadline, opened):
    cutoff = started.replace(second=0, microsecond=0)
    command = [
        sys.executable,
        str(Path(__file__).with_name("public_bars.py")),
        f"@{symbols}",
        "--cutoff",
        cutoff.isoformat(),
    ]
    try:
        result = subprocess.run(  # noqa: S603 -- Fixed local script and validated manifest path.
            command,
            stdin=subprocess.DEVNULL,
            capture_output=True,
            text=True,
            timeout=max(0, (deadline - now()).total_seconds()),
            check=False,
        )
    except subprocess.TimeoutExpired:
        return {"status": "timeout"}
    if result.stdout:
        try:
            return measure(json.loads(result.stdout), started, now(), opened)
        except KeyError, TypeError, ValueError:
            return {"status": "invalid_response"}
    if result.stderr.strip() == "Public returned HTTP 429.":
        return {"status": "throttled"}
    return {"status": "collector_error"}


def run_session(opened, closed, collect, emit, *, clock=now, wait=sleep):  # noqa: PLR0913 -- Inject time for offline scheduling tests.
    scheduled = opened + INTERVAL
    counts = Counter()
    consecutive_throttles = 0
    sustained_throttling = False
    while scheduled < closed:
        while (delay := (scheduled - clock()).total_seconds()) > 0:
            wait(min(delay, 60))
        started = clock()
        if started >= scheduled + MINUTE:
            report = {"status": "missed", "scheduled": scheduled}
        elif sustained_throttling:
            report = {"status": "halted", "scheduled": scheduled}
        else:
            report = collect(started, scheduled + INTERVAL)
            finished = clock()
            if finished > scheduled + INTERVAL and report["status"] == "passed":
                report["status"] = "timeout"
            report.update(
                scheduled=scheduled,
                started=started,
                finished=finished,
                elapsed_seconds=(finished - started).total_seconds(),
            )
            consecutive_throttles = (
                consecutive_throttles + 1 if report["status"] == "throttled" else 0
            )
            sustained_throttling = consecutive_throttles >= THROTTLE_LIMIT
        counts[report["status"]] += 1
        emit(report)
        scheduled += INTERVAL
    total = counts.total()
    passed = counts["passed"] * 100 >= MIN_PASS_PERCENT * total and not sustained_throttling
    emit(
        {
            "scheduled_sweeps": total,
            "outcomes": dict(counts),
            "sustained_throttling": sustained_throttling,
            "passed": passed,
        },
    )
    return passed


def parse_args():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument(
        "--single-sweep",
        action="store_true",
        help="Run one aggregate-only sweep at a completed minute during the supplied session",
    )
    mode.add_argument(
        "--prepare-ijr",
        type=Path,
        help="Convert the archived IJR CSV for private setup",
    )
    mode.add_argument(
        "--validate-universe",
        action="store_true",
        help="Verify the pilot list offline",
    )
    parser.add_argument(
        "--stay-alive",
        action="store_true",
        help="Wait for shutdown after validation or a single sweep",
    )
    parser.add_argument(
        "symbols",
        nargs="?",
        help="Local ticker file or @pilot for the hosted list",
    )
    parser.add_argument(
        "open",
        nargs="?",
        type=datetime.fromisoformat,
        help="Exchange open, ISO 8601 with ET offset",
    )
    parser.add_argument(
        "close",
        nargs="?",
        type=datetime.fromisoformat,
        help="Exchange close, ISO 8601 with ET offset",
    )
    args = parser.parse_args()
    if args.stay_alive and not (args.validate_universe or args.single_sweep):
        parser.error("--stay-alive requires --validate-universe or --single-sweep.")
    if (args.prepare_ijr or args.validate_universe) and args.symbols is not None:
        parser.error("Offline commands do not take a symbol file or session dates.")
    return parser, args


def main():
    parser, args = parse_args()
    if args.prepare_ijr:
        return prepare_ijr(args.prepare_ijr)
    status = (
        int(load_pilot_manifest() is None) if args.validate_universe else run_live(parser, args)
    )
    if args.stay_alive:
        wait_for_shutdown(status)
    return status


def run_live(parser, args):
    if None in (args.symbols, args.open, args.close):
        parser.error("Supply a symbol file or @pilot, the session open, and the session close.")
    opened, closed = args.open, args.close
    eastern_offsets = (timedelta(hours=-5), timedelta(hours=-4))
    if (
        opened.utcoffset() not in eastern_offsets
        or opened.utcoffset() != closed.utcoffset()
        or opened.date() != closed.date()
        or opened.time() != time(9, 30)
        or closed.time() not in (time(13), time(16))
        or closed <= now()
    ):
        parser.error(
            "Supply a current or future exchange session with confirmed Eastern trading hours.",
        )
    if args.symbols == "@pilot":
        manifest = load_pilot_manifest()
        if manifest is None:
            return 1
        with TemporaryDirectory() as directory:
            path = Path(directory) / "symbols.txt"
            path.write_bytes(manifest)
            return run_pilot(path, manifest, opened, closed, single_sweep=args.single_sweep)

    path = Path(args.symbols)
    try:
        manifest = path.read_bytes()
        symbols = manifest.decode("utf-8").splitlines()
    except OSError, UnicodeError:
        parser.error("Could not read the UTF-8 symbol file.")
    if (
        len(symbols) != UNIVERSE_SIZE
        or len({symbol.strip().upper() for symbol in symbols}) != UNIVERSE_SIZE
    ):
        parser.error("The symbol file must have exactly 500 unique tickers.")

    return run_pilot(path, manifest, opened, closed, single_sweep=args.single_sweep)


def run_pilot(path, manifest, opened, closed, *, single_sweep):
    emit({"open": opened, "close": closed, "universe_sha256": sha256(manifest).hexdigest()})
    if single_sweep:
        started = now()
        cutoff = started.replace(second=0, microsecond=0)
        if cutoff < started:
            cutoff += MINUTE
        cutoff = max(cutoff, opened + MINUTE)
        deadline = cutoff + INTERVAL
        if started < opened or deadline > closed:
            sys.stderr.write(
                "Start during the session with five minutes remaining after the sweep cutoff.\n",
            )
            return 2
        while started < cutoff:
            sleep((cutoff - started).total_seconds())
            started = now()
        if started >= cutoff + MINUTE:
            emit({"status": "missed", "cutoff": cutoff})
            return 1
        report = sweep(path, started, deadline, opened)
        finished = now()
        if finished > deadline and report["status"] == "passed":
            report["status"] = "timeout"
        emit(
            {
                **report,
                "started": started,
                "finished": finished,
                "elapsed_seconds": (finished - started).total_seconds(),
            },
        )
        return int(report["status"] != "passed")
    return int(
        not run_session(
            opened,
            closed,
            lambda started, deadline: sweep(path, started, deadline, opened),
            emit,
        ),
    )


if __name__ == "__main__":
    sys.exit(main())
