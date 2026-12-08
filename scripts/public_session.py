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
from zoneinfo import ZoneInfo

INTERVAL = timedelta(minutes=5)
MINUTE = timedelta(minutes=1)
UNIVERSE_SIZE = 500
MIN_FRESH_PERCENT = 95
MIN_PASS_PERCENT = 95
THROTTLE_LIMIT = 2

# https://www.nyse.com/trade/hours-calendars
# shortcut: published regular calendar only, extend before the last listed year ends.
NYSE_HOLIDAYS = {
    2026: ["0101", "0119", "0216", "0403", "0525", "0619", "0703", "0907", "1126", "1225"],
    2027: ["0101", "0118", "0215", "0326", "0531", "0618", "0705", "0906", "1125", "1224"],
    2028: ["0117", "0221", "0414", "0529", "0619", "0704", "0904", "1123", "1225"],
}
NYSE_EARLY_CLOSES = {2026: {"1127", "1224"}, 2027: {"1126"}, 2028: {"0703", "1124"}}
WEEKEND_START = 5
PILOT_ENV = "STOCK_VISION_PILOT_SYMBOLS"
PILOT_SOURCE_DATE = "2026-11-27"
PILOT_SHA256 = "fffd1cd0e36ad642ee575788933490ab98b015fe960d4578c67390e9a5cb47f4"
SP500_ENV = "STOCK_VISION_SP500_SYMBOLS"
SP500_SOURCE_DATE = "2026-12-07"
SP500_SIZE = 503
SP500_SHA256 = "881b86cad7a1d67a7372c5203ae7fb937f3223b30db0f20f007a48e7750f68b7"
HOSTED_UNIVERSES = ("@pilot", "@sp500")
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


def load_pilot_manifest(selector="@pilot"):
    if selector == "@sp500":
        setting, source_date, expected_size, expected_hash = (
            SP500_ENV,
            SP500_SOURCE_DATE,
            SP500_SIZE,
            SP500_SHA256,
        )
    else:
        setting, source_date, expected_size, expected_hash = (
            PILOT_ENV,
            PILOT_SOURCE_DATE,
            UNIVERSE_SIZE,
            PILOT_SHA256,
        )
    value = getenv(setting)
    symbols = value.split(",") if value else []
    manifest = pilot_manifest(symbols)
    passed = (
        len(symbols) == len(set(symbols)) == expected_size
        and sha256(manifest).hexdigest() == expected_hash
    )
    emit({"source_date": source_date, "symbol_count": len(symbols), "passed": passed})
    return manifest if passed else None


def wait_for_shutdown(status):
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(status))
    Event().wait()


def measure(payload, started, finished, opened, expected_symbols):
    cutoff = datetime.fromisoformat(payload["cutoff"])
    bars = payload["bars"]
    if (
        not isinstance(bars, dict)
        or bars.keys() != expected_symbols
        or cutoff != started.replace(second=0, microsecond=0)
    ):
        return {"status": "invalid_response"}
    ends = [
        datetime.fromisoformat(bar["bar_start"]) + MINUTE
        for bar in bars.values()
        if bar is not None
    ]
    ages = [
        (finished - end).total_seconds() for end in ends if opened < end <= min(cutoff, finished)
    ]
    fresh = sum(age <= INTERVAL.total_seconds() for age in ages)
    symbol_count = len(expected_symbols)
    return {
        "status": "passed"
        if fresh * 100 >= MIN_FRESH_PERCENT * symbol_count and finished - started <= INTERVAL
        else "low_coverage",
        "cutoff": cutoff,
        "exact": ends.count(cutoff),
        "fresh": fresh,
        "missing": symbol_count - len(ages),
        "oldest_bar_age_seconds": max(ages, default=None),
    }


def sweep(manifest_path, started, deadline, opened, expected_symbols):
    cutoff = started.replace(second=0, microsecond=0)
    command = [
        sys.executable,
        str(Path(__file__).with_name("public_bars.py")),
        f"@{manifest_path}",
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
            return measure(json.loads(result.stdout), started, now(), opened, expected_symbols)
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


def market_session(day, eastern):
    month_day = day.strftime("%m%d")
    if day.weekday() >= WEEKEND_START or month_day in NYSE_HOLIDAYS[day.year]:
        return None
    close_hour = 13 if month_day in NYSE_EARLY_CLOSES[day.year] else 16
    return (
        datetime.combine(day, time(9, 30), eastern),
        datetime.combine(day, time(close_hour), eastern),
    )


def run_market_days(path, manifest):
    eastern = ZoneInfo("America/New_York")
    while True:
        current = now()
        day = current.astimezone(eastern).date()
        if day.year not in NYSE_HOLIDAYS:
            emit({"date": day.isoformat(), "status": "calendar_unavailable"})
            return 1
        session = market_session(day, eastern)
        if session is None:
            emit({"date": day.isoformat(), "status": "market_closed"})
        elif current >= session[0] + INTERVAL:
            emit({"date": day.isoformat(), "status": "start_window_missed"})
        else:
            run_pilot(path, manifest, *session, single_sweep=False)

        next_day = datetime.combine(day + timedelta(days=1), time(), eastern).astimezone(UTC)
        while (delay := (next_day - now()).total_seconds()) > 0:
            sleep(min(delay, 60))


def run_recurring():
    manifest = load_pilot_manifest()
    if manifest is None:
        return 1
    with TemporaryDirectory() as directory:
        path = Path(directory) / "symbols.txt"
        path.write_bytes(manifest)
        return run_market_days(path, manifest)


def parse_args():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--recurring", action="store_true", help="Run each NYSE trading session")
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
        help="Wait for shutdown after validation or collection",
    )
    parser.add_argument(
        "symbols",
        nargs="?",
        help="Local ticker file, @pilot for IJR, or @sp500 for the one-time trial",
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
    if args.stay_alive and args.prepare_ijr:
        parser.error("--stay-alive cannot be used with --prepare-ijr.")
    if args.prepare_ijr and args.symbols is not None:
        parser.error("--prepare-ijr does not take a symbol file or session dates.")
    if args.validate_universe and (
        args.symbols not in (None, *HOSTED_UNIVERSES) or args.open or args.close
    ):
        parser.error("--validate-universe accepts @pilot or @sp500 without session dates.")
    if args.recurring and (args.symbols != "@pilot" or args.open or args.close):
        parser.error("Recurring collection requires @pilot and no explicit session dates.")
    return parser, args


def main():
    parser, args = parse_args()
    if args.prepare_ijr:
        return prepare_ijr(args.prepare_ijr)
    if args.recurring:
        status = run_recurring()
    elif args.validate_universe:
        status = int(load_pilot_manifest(args.symbols or "@pilot") is None)
    else:
        status = run_live(parser, args)
    if args.stay_alive:
        wait_for_shutdown(status)
    return status


def run_live(parser, args):
    if None in (args.symbols, args.open, args.close):
        parser.error("Supply a symbol file or hosted universe, the session open, and the close.")
    opened, closed = args.open, args.close
    current = now()
    eastern_offsets = (timedelta(hours=-5), timedelta(hours=-4))
    if (
        opened.utcoffset() not in eastern_offsets
        or opened.utcoffset() != closed.utcoffset()
        or opened.date() != closed.date()
        or opened.time() != time(9, 30)
        or closed.time() not in (time(13), time(16))
        or closed <= current
    ):
        parser.error(
            "Supply a current or future exchange session with confirmed Eastern trading hours.",
        )
    if args.symbols == "@sp500":
        eastern = ZoneInfo("America/New_York")
        if opened.year not in NYSE_HOLIDAYS or market_session(opened.date(), eastern) != (
            opened,
            closed,
        ):
            parser.error("Supply a supported NYSE trading session for @sp500.")
        if not args.single_sweep and current >= opened + INTERVAL:
            emit({"date": opened.date().isoformat(), "status": "start_window_missed"})
            return 1
    if args.symbols in HOSTED_UNIVERSES:
        manifest = load_pilot_manifest(args.symbols)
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
    expected_symbols = {symbol.strip().upper() for symbol in manifest.decode().splitlines()}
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
        report = sweep(path, started, deadline, opened, expected_symbols)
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
            lambda started, deadline: sweep(path, started, deadline, opened, expected_symbols),
            emit,
        ),
    )


if __name__ == "__main__":
    sys.exit(main())
