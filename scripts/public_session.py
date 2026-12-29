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
from datetime import UTC, date, datetime, time, timedelta
from functools import partial
from hashlib import sha256
from os import getenv
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Event, Lock, Thread
from time import monotonic, sleep
from urllib.request import HTTPRedirectHandler, Request, build_opener
from zoneinfo import ZoneInfo

INTERVAL = timedelta(minutes=5)
MINUTE = timedelta(minutes=1)
UNIVERSE_SIZE = 500
MIN_FRESH_PERCENT = 95
MIN_PASS_PERCENT = 95
THROTTLE_LIMIT = 2
# A larger move between two passing sweeps is rare for an S&P 500 stock, so it is worth a look.
PRICE_JUMP_LIMIT = 0.10
# A storage call gets the publisher's 10-second budget plus slack, then sweeps go on.
STORAGE_WAIT_SECONDS = 15
# The briefing goes out an hour before a regular open.
BRIEF_TIME = time(8, 30)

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
SP500_CHANGES_ENV = "STOCK_VISION_SP500_CHANGES"
PUBLISH_DSN_ENV = "STOCK_VISION_PUBLISH_DSN"
ALPACA_ENVS = ("ALPACA_API_KEY_ID", "ALPACA_API_SECRET_KEY")
# The free feed is 15 minutes behind, so the close is there a minute after that.
INDEX_DELAY = timedelta(minutes=16)
HEARTBEAT_ENV = "STOCK_VISION_HEARTBEAT_URL"
HEARTBEAT_TIMEOUT_SECONDS = 5
NTFY_ENV = "STOCK_VISION_NTFY_TOPIC"
# Anyone who knows an ntfy.sh topic can read it, so a short, guessable one is refused.
NTFY_TOPIC = re.compile(r"[A-Za-z0-9_-]{24,64}")
NTFY_TIMEOUT_SECONDS = 5
FINNHUB_ENV = "FINNHUB_API_KEY"
# A late restart or a throttled provider must never run into the next open.
FUNDAMENTALS_SECONDS = 1800
# Checksum of the whole list from each announced index change's effective session on.
# Add a pin here and the change to the private setting together for each S&P DJI notice.
SP500_CHANGE_PINS = {
    "2026-12-21": "adcf3eea961f7b2644b7d836d2add9fbe6f4a573c8ddc65adfb55c21e0a1f06e",
}
HOSTED_UNIVERSES = ("@pilot", "@sp500")
IJR_TICKER = re.compile(r"[A-Z0-9]+(?:[ .-][A-Z0-9]+)?")
INDEX_TICKER = re.compile(r"[A-Z0-9]+(?:-[A-Z0-9]+)?")


def now():
    return datetime.now(UTC)


EMIT_LOCK = Lock()


def emit(report):
    # One write per record under a lock, so the ping thread never merges two JSON lines.
    line = json.dumps(report, default=datetime.isoformat) + "\n"
    with EMIT_LOCK:
        sys.stdout.write(line)
        sys.stdout.flush()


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


def eastern_today():
    return now().astimezone(ZoneInfo("America/New_York")).date()


def apply_sp500_changes(symbols, changes_text, day):
    """Apply the private notice's changes that are effective by ``day``; reject malformed ones."""
    changes = json.loads(changes_text) if changes_text else []
    if not isinstance(changes, list):
        message = "Invalid S&P 500 changes."
        raise TypeError(message)
    members = set(symbols)
    applied = False
    for change in sorted(changes, key=lambda item: str(item.get("effective_session", ""))):
        if not isinstance(change, dict) or change.keys() != {"effective_session", "add", "remove"}:
            message = "Invalid S&P 500 change."
            raise ValueError(message)
        effective = date.fromisoformat(change["effective_session"])
        add, remove = change["add"], change["remove"]
        tickers = [*add, *remove] if isinstance(add, list) and isinstance(remove, list) else None
        if (
            not tickers
            or not all(
                isinstance(ticker, str) and INDEX_TICKER.fullmatch(ticker) for ticker in tickers
            )
            or len(set(tickers)) != len(tickers)
        ):
            message = "Invalid S&P 500 change tickers."
            raise ValueError(message)
        if effective > day:
            continue
        if members & set(add) or not set(remove) <= members:
            message = "The S&P 500 change does not fit the list."
            raise ValueError(message)
        members = (members - set(remove)) | set(add)
        applied = True
    # Pinned lists are alphabetized; an untouched base keeps its own pinned order.
    return sorted(members) if applied else list(symbols)


def load_pilot_manifest(selector="@pilot", day=None):
    if selector == "@sp500":
        return load_sp500_manifest(day or eastern_today())
    value = getenv(PILOT_ENV)
    symbols = value.split(",") if value else []
    manifest = pilot_manifest(symbols)
    passed = (
        len(symbols) == len(set(symbols)) == UNIVERSE_SIZE
        and sha256(manifest).hexdigest() == PILOT_SHA256
    )
    emit({"source_date": PILOT_SOURCE_DATE, "symbol_count": len(symbols), "passed": passed})
    return manifest if passed else None


def load_sp500_manifest(day):
    """Rebuild the session's list from the pinned base and the dated private changes."""
    pins = {SP500_SOURCE_DATE: SP500_SHA256, **SP500_CHANGE_PINS}
    # Sessions before the base list's date use the base list, as the fixed trial did.
    source_date = max(
        (pinned for pinned in pins if pinned <= day.isoformat()),
        default=SP500_SOURCE_DATE,
    )
    value = getenv(SP500_ENV)
    base = value.split(",") if value else []
    symbols = []
    passed = False
    if (
        len(base) == len(set(base)) == SP500_SIZE
        and sha256(pilot_manifest(base)).hexdigest() == SP500_SHA256
    ):
        try:
            symbols = apply_sp500_changes(base, getenv(SP500_CHANGES_ENV), day)
        except AttributeError, TypeError, ValueError:
            symbols = []
        passed = bool(symbols) and sha256(pilot_manifest(symbols)).hexdigest() == pins[source_date]
    emit(
        {
            "source_date": source_date,
            "session": day.isoformat(),
            "symbol_count": len(symbols) if passed else len(base),
            "passed": passed,
        },
    )
    return pilot_manifest(symbols) if passed else None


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
            payload = json.loads(result.stdout)
            report = measure(payload, started, now(), opened, expected_symbols)
        except KeyError, TypeError, ValueError:
            return {"status": "invalid_response"}
        if report["status"] == "passed":
            # Kept in memory for the private publisher; never written to the log.
            report["_bars"] = payload["bars"]
        if report["status"] != "invalid_response":
            # A bad close counts even when the sweep misses the coverage threshold.
            report["_bad_close"] = payload.get("bad_close", [])
        return report
    if result.stderr.strip() == "Public returned HTTP 429.":
        return {"status": "throttled"}
    return {"status": "collector_error"}


def check_prices(bars, last_close, flagged):
    """Note this sweep's large jumps; last_close also records every ticker asked."""
    for symbol, bar in bars.items():
        previous = last_close.setdefault(symbol, None)
        if bar is None:
            continue
        # Rounded so that an exact 10% move is not pushed over the limit by float error.
        if previous and round(abs(bar["close"] / previous - 1), 9) > PRICE_JUMP_LIMIT:
            flagged["price_jump"].add(symbol)
        last_close[symbol] = bar["close"]


def quality_report(sweeps, last_close, flagged):
    """Summarize the day as counts only, so logs never carry tickers or prices."""
    counts = {
        # Unknown, not zero, when no sweep passed.
        "never_priced": sum(close is None for close in last_close.values()) if sweeps else None,
        "bad_price": len(flagged["bad_price"]),
        "price_jump": len(flagged["price_jump"]),
    }
    return {
        "data_quality": "flagged" if any(counts.values()) else "ok",
        "sweeps_checked": sweeps,
        **counts,
    }


def report_quality(  # noqa: PLR0913 -- Inject time for offline scheduling tests.
    closed,
    collect,
    emit,
    *,
    sweeps,
    throttled,
    last_close,
    flagged,
    clock,
    wait,
):
    """Emit the day's record, after one fetch for the last five minutes no sweep sees."""
    close_checked = False
    if sweeps and not throttled:
        while (delay := (closed - clock()).total_seconds()) > 0:
            wait(min(delay, 60))
        report = collect(clock(), closed + INTERVAL)
        flagged["bad_price"].update(report.get("_bad_close", []))
        if "_bars" in report:
            check_prices(report["_bars"], last_close, flagged)
            # Passing allows bars a minute or more old, so require the final minute's too.
            final = report.get("exact", 0) * 100 >= MIN_FRESH_PERCENT * len(report["_bars"])
            close_checked = report.get("cutoff") == closed and final
    if sweeps or flagged["bad_price"]:
        emit(quality_report(sweeps, last_close, flagged) | {"close_checked": close_checked})


def run_session(  # noqa: PLR0913 -- Inject time for offline scheduling tests.
    opened,
    closed,
    collect,
    emit,
    *,
    clock=now,
    wait=sleep,
    after=None,
    ping=None,
):
    scheduled = opened + INTERVAL
    counts = Counter()
    consecutive_throttles = 0
    sustained_throttling = False
    checked = 0
    last_close = {}
    flagged = {"bad_price": set(), "price_jump": set()}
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
        bars = report.pop("_bars", None)
        bad_closes = report.pop("_bad_close", [])
        counts[report["status"]] += 1
        emit(report)
        if ping is not None and report["status"] == "passed":
            ping()
        if after is not None and bars is not None and report["status"] == "passed":
            after(report, bars)
        if bars is not None and report["status"] == "passed":
            checked += 1
            check_prices(bars, last_close, flagged)
        flagged["bad_price"].update(bad_closes)
        scheduled += INTERVAL
    report_quality(
        closed,
        collect,
        emit,
        sweeps=checked,
        throttled=sustained_throttling,
        last_close=last_close,
        flagged=flagged,
        clock=clock,
        wait=wait,
    )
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


def storage_call(call, failed):
    """Run one storage write beside collection so a hang or crash never delays a sweep."""
    results = []

    def run():
        try:
            results.append(call())
        except Exception:  # noqa: BLE001 -- Storage problems must never stop collection.
            results.append(failed | {"reason": "error"})

    worker = Thread(target=run, daemon=True)
    worker.start()
    worker.join(STORAGE_WAIT_SECONDS)
    return results[0] if results else failed | {"reason": "timeout"}


class NoRedirects(HTTPRedirectHandler):
    def redirect_request(self, *_args, **_kwargs):  # noqa: ANN003
        return None


def send_ping(url):
    """Send the bare heartbeat; the URL is a secret, so nothing here may echo it."""
    request = Request(url, method="GET")  # noqa: S310 -- Scheme checked in load_heartbeat.
    with build_opener(NoRedirects).open(request, timeout=HEARTBEAT_TIMEOUT_SECONDS):
        return {"heartbeat": "sent"}


def start_ping(url, sender=send_ping):
    """Ping from a daemon thread that nobody waits for, so a slow ping never delays a sweep."""

    def run():
        try:
            result = sender(url)
        except Exception:  # noqa: BLE001 -- A ping problem must never stop collection.
            result = {"heartbeat": "failed"}  # Never log the exception: it may carry the URL.
        emit(result)

    worker = Thread(target=run, daemon=True)
    worker.start()
    return worker


def load_heartbeat():
    """Ping after each passing sweep only when the private setting holds an https URL."""
    url = (getenv(HEARTBEAT_ENV) or "").strip()
    if not url:
        return None
    if not url.startswith("https://"):
        emit({"heartbeat": "disabled", "reason": "not_https"})
        return None
    return lambda: start_ping(url)


def send_notification(topic, message):
    """Post to the private ntfy.sh topic; the topic is a secret, so nothing may echo it."""
    request = Request(
        f"https://ntfy.sh/{topic}",
        data=message.encode(),
        headers={"Title": "Stock Vision price alert"},
        method="POST",
    )
    with build_opener(NoRedirects).open(request, timeout=NTFY_TIMEOUT_SECONDS):
        pass


FILTER_NAMED = 10


def alert_message(alert):
    """Word one reached level, percent move, unusual move, sector move or saved filter match."""
    if alert["side"] == "filter":
        symbols = alert["symbols"]
        listed = ", ".join(symbols[:FILTER_NAMED])
        if len(symbols) > FILTER_NAMED:
            listed += f" and {len(symbols) - FILTER_NAMED} more"
        way = "matches" if len(symbols) == 1 else "match"
        return f'{listed} now {way} your saved filter "{alert["filter"]}".'
    if alert["side"] == "sector":
        way = "down" if alert["change"] < 0 else "up"
        return (
            f"{alert['sector']} is {way} {abs(alert['change']):.2f}% from the previous close "
            f"(its middle stock; your alert: {alert['level']:g}%)."
        )
    price = f"{alert['symbol']} is at ${alert['close']:,.2f}"
    if alert["side"] == "move":
        way = "down" if alert["change"] < 0 else "up"
        return (
            f"{price}, {way} {abs(alert['change']):.2f}% from the previous close "
            f"(your alert: {alert['level']:g}%)."
        )
    if alert["side"] == "unusual":
        way = "down" if alert["change"] < 0 else "up"
        times = abs(alert["change"]) / alert["level"]
        return (
            f"{price}, {way} {abs(alert['change']):.2f}% from the previous close, "
            f"{times:.1f} times its usual daily move of {alert['level']:.2f}%."
        )
    return f"{price}, at or {alert['side']} your ${alert['level']:,.2f}."


def send_alerts(due, mark, topic, sender):
    """Send each due notification, and record only the ones that went out."""
    delivered = []
    for alert in due:
        try:
            sender(topic, alert_message(alert))
        except Exception:  # noqa: BLE001 -- Never logged: it may carry the topic. Retried next sweep.
            break
        delivered.append(alert)
    if delivered:
        mark(delivered)
    return len(delivered), len(due) - len(delivered)


def send_price_alerts(publisher, topic, sender=send_notification):
    """Send price and sector alerts, then saved filter matches."""
    today = datetime.now(ZoneInfo("America/New_York")).date()
    due = publisher.due_price_alerts(previous_session(today))
    if due is None:
        return {"price_alerts": "unavailable"}
    sent, failed = send_alerts(due, publisher.mark_price_alerts, topic, sender)
    # Asked for after the marks, so the daily limit counts them. None until migrated.
    matches = None if failed else publisher.due_filter_alerts()
    if matches:
        more, lost = send_alerts(matches, publisher.mark_filter_alerts, topic, sender)
        sent, failed = sent + more, lost
    if not due and not matches:
        return {"price_alerts": "none"}
    return {"price_alerts": "sent", "sent": sent, "failed": failed}


def start_price_alerts(publisher, topic):
    """Check alerts on a daemon thread that nobody waits for, so a sweep is never delayed."""

    def run():
        try:
            result = send_price_alerts(publisher, topic)
        except Exception:  # noqa: BLE001 -- An alert problem must never stop collection.
            result = {"price_alerts": "failed"}
        emit(result)

    worker = Thread(target=run, daemon=True)
    worker.start()
    return worker


def load_price_alerts(publisher):
    """Alert only when the private setting holds a long random ntfy.sh topic."""
    topic = (getenv(NTFY_ENV) or "").strip()
    if not topic:
        return None
    if not NTFY_TOPIC.fullmatch(topic):
        emit({"price_alerts": "disabled", "reason": "weak_topic"})
        return None
    return lambda: start_price_alerts(publisher, topic)


def after_publish(alerts, result):
    """Levels are checked against the stored prices, so only once they are stored."""
    if alerts is not None and result["publish"] in ("published", "duplicate"):
        alerts()


def load_price_check():
    """Cross-check a few closes against Alpaca only when both private keys are set."""
    key_id, secret = ((getenv(name) or "").strip() for name in ALPACA_ENVS)
    if not key_id or not secret:
        return None
    from price_check import PriceCheck  # noqa: PLC0415 -- Private only.

    return PriceCheck(key_id, secret, build_opener(NoRedirects).open)


def start_price_check(check, bars, publisher=None):
    """Ask from a daemon thread that nobody waits for, so a sweep is never delayed."""

    def run(sample):
        try:
            result = check.compare(sample)
            verdicts = result.pop("_verdicts")
            # The page marks the tickers that differed; a failed write never touches the sweep.
            if (
                publisher is not None
                and verdicts
                and (reason := publisher.publish_price_check(verdicts))
            ):
                result["store"] = reason
        except Exception:  # noqa: BLE001 -- A check problem must never stop collection.
            result = {"price_check": "failed"}  # Never log the exception: it may carry tickers.
        emit(result)

    try:
        check.keep(bars)
        sample = check.due(now())
        if sample is None:
            return None
        worker = Thread(target=run, args=(sample,), daemon=True)
        worker.start()
    except Exception:  # noqa: BLE001 -- As above.
        emit({"price_check": "failed"})
        return None
    return worker


def add_price_check(extra, publisher=None):
    """Run the cross-check after each passing sweep's publish, when it is set up."""
    if (check := load_price_check()) is None:
        return
    publish = extra.get("after")

    def after(report, bars):
        if publish is not None:
            publish(report, bars)
        start_price_check(check, bars, publisher)

    extra["after"] = after


def load_index_fetch(publisher):
    """Return the index funds' fetch when it is switched on and set up, else None."""
    key_id, secret = ((getenv(name) or "").strip() for name in ALPACA_ENVS)
    if publisher is None or not key_id or not secret or getenv("STOCK_VISION_INDEXES") != "on":
        return None

    def fetch():
        try:
            from publish_indexes import run  # noqa: PLC0415 -- Private only.

            result = run(key_id, secret, publisher)
        except Exception:  # noqa: BLE001 -- A fetch problem must never stop collection.
            result = "error"  # Never log the exception: it may carry a key or DSN.
        emit({"indexes": result})

    return fetch


def add_index_fetch(extra, publisher):
    """Fetch after each passing sweep, from a thread nobody waits for."""
    if (fetch := load_index_fetch(publisher)) is None:
        return
    earlier = extra.get("after")

    def after(report, bars):
        if earlier is not None:
            earlier(report, bars)
        try:
            Thread(target=fetch, daemon=True).start()
        except RuntimeError:
            emit({"indexes": "error"})

    extra["after"] = after


def load_closing_indexes(publisher, closed):
    """Once the delayed feed reaches the close, fetch the day's final figures."""
    if (fetch := load_index_fetch(publisher)) is None:
        return
    while (delay := (closed + INDEX_DELAY - now()).total_seconds()) > 0:
        sleep(min(delay, 60))
    fetch()


def start_closing_indexes(publisher, session):
    """Fetch a session's final figures from a thread of their own, which may wait."""
    if session is not None:
        Thread(target=load_closing_indexes, args=(publisher, session[1]), daemon=True).start()


def record_day(publisher, day, status):
    if publisher is not None:
        emit(
            storage_call(
                lambda: publisher.record_day(day, status),
                {"collector_day": status, "date": day.isoformat()},
            ),
        )


def previous_session(day):
    """Return the trading day before ``day`` as text, or "" past the calendar's years."""
    for back in range(1, 8):
        earlier = day - timedelta(days=back)
        if earlier.year not in NYSE_HOLIDAYS:
            break
        if market_session(earlier, UTC):
            return earlier.isoformat()
    return ""


def week_sessions(day, eastern):
    """Return ``(date, scheduled sweeps)`` for each trading day of ``day``'s week."""
    monday = day - timedelta(days=day.weekday())
    found = []
    for offset in range(WEEKEND_START):
        current = monday + timedelta(days=offset)
        if current.year in NYSE_HOLIDAYS and (session := market_session(current, eastern)):
            found.append((current, (session[1] - session[0]) // INTERVAL - 1))
    return found


def email_emit(publisher, day):
    """Log each email result and keep it for the private status page."""

    def record(result):
        emit(result)
        report = next(iter(result))
        sent = result[report] in ("sent", "already_sent")
        failed = {"email_record": "failed"}
        outcome = storage_call(
            lambda: (
                {"email_record": "failed", "reason": reason}
                if (reason := publisher.record_email(report, day, sent))
                else {}
            ),
            failed,
        )
        if outcome:
            emit(outcome)

    return record


def send_weekly_report(publisher, day, closed, deadline, eastern):
    """After the week's last close, email the stored sweep counts if set up."""
    sessions = week_sessions(day, eastern)
    if publisher is None or sessions[-1][0] != day:
        return
    from weekly_report import deliver, load_settings, post_email  # noqa: PLC0415 -- Private only.

    if (settings := load_settings()) is None:
        return
    while (delay := (closed - now()).total_seconds()) > 0:
        sleep(min(delay, 60))
    week = (day - timedelta(days=day.weekday())).isoformat()
    open_url = build_opener(NoRedirects).open
    deliver(
        sessions,
        publisher.sweep_counts,
        lambda subject, text: post_email(settings, week, subject, text, open_url),
        deadline,
        bounded=storage_call,
        emit=email_emit(publisher, day),
        clock=now,
        wait=sleep,
    )


def send_morning_brief(publisher, day, session, eastern):
    """Before the open, email the last session's moves if set up; give up at the open."""
    opened = session[0]
    if publisher is None or now() >= opened:
        return
    from weekly_report import build_brief, deliver, load_settings, post_email  # noqa: PLC0415 -- Private only.

    if (settings := load_settings()) is None:
        return
    send_at = datetime.combine(day, BRIEF_TIME, eastern)
    while (delay := (send_at - now()).total_seconds()) > 0:
        sleep(min(delay, 60))
    open_url = build_opener(NoRedirects).open
    deliver(
        [(day, session)],
        lambda first, _last: publisher.morning_brief(first),
        lambda subject, text: post_email(
            settings,
            day.isoformat(),
            subject,
            text,
            open_url,
            report="morning_brief",
        ),
        opened,
        bounded=storage_call,
        emit=email_emit(publisher, day),
        clock=now,
        wait=sleep,
        build=build_brief,
        name="morning_brief",
    )


def load_fundamentals(publisher, day, closed):
    """After the close, fetch market cap and P/E once if the private key is set."""
    key = (getenv(FINNHUB_ENV) or "").strip()
    if publisher is None or not key:
        return
    while (delay := (closed - now()).total_seconds()) > 0:
        sleep(min(delay, 60))
    try:
        from publish_fundamentals import run  # noqa: PLC0415 -- Private only.

        result = run(key, publisher, monotonic() + FUNDAMENTALS_SECONDS)
    except Exception:  # noqa: BLE001 -- A fetch problem must never stop collection.
        result = "error"  # Never log the exception: it may carry the key or DSN.
    emit({"fundamentals": result, "date": day.isoformat()})


def load_earnings(publisher, day):
    """Once after the close, fetch this week's earnings dates if switched on.

    Runs after load_fundamentals, which has already waited for the close.
    """
    key = (getenv(FINNHUB_ENV) or "").strip()
    if publisher is None or not key or getenv("STOCK_VISION_EARNINGS") != "on":
        return
    try:
        from publish_earnings import run  # noqa: PLC0415 -- Private only.

        result = run(key, publisher, day)
    except Exception:  # noqa: BLE001 -- A fetch problem must never stop collection.
        result = "error"  # Never log the exception: it may carry the key or DSN.
    emit({"earnings": result, "date": day.isoformat()})


def load_news(publisher, day):
    """Once after the close, fetch each stock's recent headlines if switched on.

    Runs after load_fundamentals, which has already waited for the close.
    """
    key = (getenv(FINNHUB_ENV) or "").strip()
    if publisher is None or not key or getenv("STOCK_VISION_NEWS") != "on":
        return
    try:
        from publish_news import run  # noqa: PLC0415 -- Private only.

        result = run(key, publisher, day, monotonic() + FUNDAMENTALS_SECONDS)
    except Exception:  # noqa: BLE001 -- A fetch problem must never stop collection.
        result = "error"  # Never log the exception: it may carry the key or DSN.
    emit({"news": result, "date": day.isoformat()})


def load_filings(publisher, day):
    """Once after the close, fetch each stock's recent SEC filings if switched on.

    Runs after load_fundamentals, which has already waited for the close.
    """
    key = (getenv(FINNHUB_ENV) or "").strip()
    if publisher is None or not key or getenv("STOCK_VISION_FILINGS") != "on":
        return
    try:
        from publish_filings import run  # noqa: PLC0415 -- Private only.

        result = run(key, publisher, day, monotonic() + FUNDAMENTALS_SECONDS)
    except Exception:  # noqa: BLE001 -- A fetch problem must never stop collection.
        result = "error"  # Never log the exception: it may carry the key or DSN.
    emit({"filings": result, "date": day.isoformat()})


def load_surprises(publisher, day):
    """Once after the close, fetch a fifth of the stocks' past earnings if switched on.

    Runs after load_fundamentals, which has already waited for the close.
    """
    key = (getenv(FINNHUB_ENV) or "").strip()
    if publisher is None or not key or getenv("STOCK_VISION_SURPRISES") != "on":
        return
    try:
        from publish_surprises import run  # noqa: PLC0415 -- Private only.

        result = run(key, publisher, day, monotonic() + FUNDAMENTALS_SECONDS)
    except Exception:  # noqa: BLE001 -- A fetch problem must never stop collection.
        result = "error"  # Never log the exception: it may carry the key or DSN.
    emit({"surprises": result, "date": day.isoformat()})


def load_insiders(publisher, day):
    """Once after the close, fetch insiders' buys and sales if switched on.

    Runs after load_fundamentals, which has already waited for the close.
    """
    key = (getenv(FINNHUB_ENV) or "").strip()
    if publisher is None or not key or getenv("STOCK_VISION_INSIDERS") != "on":
        return
    try:
        from publish_insiders import run  # noqa: PLC0415 -- Private only.

        result = run(key, publisher, day, monotonic() + FUNDAMENTALS_SECONDS)
    except Exception:  # noqa: BLE001 -- A fetch problem must never stop collection.
        result = "error"  # Never log the exception: it may carry the key or DSN.
    emit({"insiders": result, "date": day.isoformat()})


def load_splits(publisher, day):
    """Once after the close, fetch recent and announced stock splits if switched on.

    Runs after load_fundamentals, which has already waited for the close.
    """
    key_id, secret = ((getenv(name) or "").strip() for name in ALPACA_ENVS)
    if publisher is None or not key_id or not secret or getenv("STOCK_VISION_SPLITS") != "on":
        return
    try:
        from publish_splits import run  # noqa: PLC0415 -- Private only.

        result = run(key_id, secret, publisher, day)
    except Exception:  # noqa: BLE001 -- A fetch problem must never stop collection.
        result = "error"  # Never log the exception: it may carry a key or DSN.
    emit({"splits": result, "date": day.isoformat()})


def load_dividends(publisher, day):
    """Once after the close, fetch announced cash dividends if switched on.

    Runs after load_fundamentals, which has already waited for the close.
    """
    key_id, secret = ((getenv(name) or "").strip() for name in ALPACA_ENVS)
    if publisher is None or not key_id or not secret or getenv("STOCK_VISION_DIVIDENDS") != "on":
        return
    try:
        from publish_dividends import run  # noqa: PLC0415 -- Private only.

        result = run(key_id, secret, publisher, day)
    except Exception:  # noqa: BLE001 -- A fetch problem must never stop collection.
        result = "error"  # Never log the exception: it may carry a key or DSN.
    emit({"dividends": result, "date": day.isoformat()})


def load_analyst_ratings(publisher, day):
    """Once after the close, refresh some stocks' analyst counts if switched on.

    Runs after load_fundamentals, which has already waited for the close.
    """
    key = (getenv(FINNHUB_ENV) or "").strip()
    if publisher is None or not key or getenv("STOCK_VISION_ANALYSTS") != "on":
        return
    try:
        from publish_analyst_ratings import PER_DAY, run  # noqa: PLC0415 -- Private only.

        result = run(key, publisher, PER_DAY, monotonic() + FUNDAMENTALS_SECONDS)
    except Exception:  # noqa: BLE001 -- A fetch problem must never stop collection.
        result = "error"  # Never log the exception: it may carry the key or DSN.
    emit({"analysts": result, "date": day.isoformat()})


def send_weekend_recap(publisher, day, closed, deadline, eastern):
    """After the week's last close, email the week's biggest movers if set up."""
    sessions = week_sessions(day, eastern)
    if publisher is None or sessions[-1][0] != day:
        return
    from weekly_report import build_recap, deliver, load_settings, post_email  # noqa: PLC0415 -- Private only.

    if (settings := load_settings()) is None:
        return
    while (delay := (closed - now()).total_seconds()) > 0:
        sleep(min(delay, 60))
    week = (day - timedelta(days=day.weekday())).isoformat()
    open_url = build_opener(NoRedirects).open
    deliver(
        sessions,
        publisher.weekend_recap,
        lambda subject, text: post_email(
            settings,
            f"recap-{week}",
            subject,
            text,
            open_url,
            report="weekend_recap",
        ),
        deadline,
        bounded=storage_call,
        emit=email_emit(publisher, day),
        clock=now,
        wait=sleep,
        build=build_recap,
        name="weekend_recap",
    )


def month_sessions(day, eastern):
    """Return ``(date, session)`` for each trading day of ``day``'s month."""
    first = day.replace(day=1)
    days = (first + timedelta(days=offset) for offset in range(31))
    return [
        (current, session)
        for current in days
        if current.month == day.month and (session := market_session(current, eastern))
    ]


def send_monthly_recap(publisher, day, closed, deadline, eastern):
    """After the month's last close, email the month's movers and sectors if set up."""
    sessions = month_sessions(day, eastern)
    if publisher is None or sessions[-1][0] != day:
        return
    from weekly_report import build_month, deliver, load_settings, post_email  # noqa: PLC0415 -- Private only.

    if (settings := load_settings()) is None:
        return
    while (delay := (closed - now()).total_seconds()) > 0:
        sleep(min(delay, 60))
    previous = day.replace(day=1) - timedelta(days=1)
    while market_session(previous, eastern) is None:
        previous -= timedelta(days=1)
    open_url = build_opener(NoRedirects).open
    deliver(
        sessions,
        publisher.monthly_recap,
        lambda subject, text: post_email(
            settings,
            f"recap-month-{day:%Y-%m}",
            subject,
            text,
            open_url,
            report="monthly_recap",
        ),
        deadline,
        bounded=storage_call,
        emit=email_emit(publisher, day),
        clock=now,
        wait=sleep,
        build=partial(build_month, previous),
        name="monthly_recap",
    )


def cover_closed_hours(start, eastern):
    """Keep checking in while the market is closed but the heartbeat schedule expects it."""
    if start is None or (ping := load_heartbeat()) is None:
        return
    # The monitor expects one every five minutes from 10:00 to 15:55 Eastern on weekdays.
    day = start.astimezone(eastern).date()
    slot, end = (datetime.combine(day, time(hour), eastern) for hour in (10, 16))
    while slot < end:
        if slot >= start:
            while (delay := (slot - now()).total_seconds()) > 0:
                sleep(min(delay, 60))
            ping()
        slot += INTERVAL


def run_market_days(path, manifest, selector="@pilot", publisher=None):
    eastern = ZoneInfo("America/New_York")
    while True:
        current = now()
        day = current.astimezone(eastern).date()
        if day.year not in NYSE_HOLIDAYS:
            emit({"date": day.isoformat(), "status": "calendar_unavailable"})
            return 1
        session = market_session(day, eastern)
        closed_from = None
        if session is None:
            emit({"date": day.isoformat(), "status": "market_closed"})
            if day.weekday() < WEEKEND_START:
                closed_from = current
        elif current >= session[0] + INTERVAL:
            emit({"date": day.isoformat(), "status": "start_window_missed"})
            record_day(publisher, day, "start_window_missed")
        elif selector == "@sp500" and (manifest := load_pilot_manifest(selector, day)) is None:
            # Announced changes take effect by date; never sweep a list that misses its pin.
            emit({"date": day.isoformat(), "status": "universe_invalid"})
            record_day(publisher, day, "universe_invalid")
        else:
            path.write_bytes(manifest)
            record_day(publisher, day, "collecting")
            send_morning_brief(publisher, day, session, eastern)
            # Only the pinned S&P 500 list reaches the private screener.
            extra = {"publisher": publisher} if publisher is not None else {}
            if run_pilot(path, manifest, *session, single_sweep=False, **extra) == 0:
                closed_from = session[1]  # An early close leaves slots; 4:00 PM leaves none.
        start_closing_indexes(publisher, session)
        cover_closed_hours(closed_from, eastern)

        next_day = datetime.combine(day + timedelta(days=1), time(), eastern).astimezone(UTC)
        if session is not None:
            send_weekly_report(publisher, day, session[1], next_day, eastern)
            load_fundamentals(publisher, day, session[1])
            load_earnings(publisher, day)
            load_news(publisher, day)
            load_filings(publisher, day)
            load_surprises(publisher, day)
            load_insiders(publisher, day)
            load_splits(publisher, day)
            load_dividends(publisher, day)
            load_analyst_ratings(publisher, day)
            send_weekend_recap(publisher, day, session[1], next_day, eastern)
            send_monthly_recap(publisher, day, session[1], next_day, eastern)
        while (delay := (next_day - now()).total_seconds()) > 0:
            sleep(min(delay, 60))


def load_publisher(selector):
    """Publish only the pinned S&P 500 list, and only when the private setting exists."""
    if selector != "@sp500" or not getenv(PUBLISH_DSN_ENV):
        return None
    from publish_snapshot import Publisher  # noqa: PLC0415 -- Optional private dependency.

    return Publisher.from_env()


def run_recurring(selector="@pilot"):
    manifest = load_pilot_manifest(selector)
    if manifest is None:
        return 1
    publisher = load_publisher(selector)
    with TemporaryDirectory() as directory:
        path = Path(directory) / "symbols.txt"
        path.write_bytes(manifest)
        if publisher is None:
            return run_market_days(path, manifest, selector)
        return run_market_days(path, manifest, selector, publisher)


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
        help="Local ticker file, @pilot for IJR, or @sp500 for the dated S&P 500 list",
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
    if args.recurring and (args.symbols not in HOSTED_UNIVERSES or args.open or args.close):
        parser.error(
            "Recurring collection requires @pilot or @sp500 and no explicit session dates.",
        )
    return parser, args


def main():
    parser, args = parse_args()
    if args.prepare_ijr:
        return prepare_ijr(args.prepare_ijr)
    if args.recurring:
        status = run_recurring(args.symbols)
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
        manifest = load_pilot_manifest(args.symbols, opened.date())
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


def run_pilot(path, manifest, opened, closed, *, single_sweep, publisher=None):  # noqa: PLR0913 -- Session boundaries plus the optional private publisher.
    expected_symbols = {symbol.strip().upper() for symbol in manifest.decode().splitlines()}
    universe_sha256 = sha256(manifest).hexdigest()
    emit({"open": opened, "close": closed, "universe_sha256": universe_sha256})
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
        report.pop("_bars", None)
        report.pop("_bad_close", None)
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
    extra = {}
    if (heartbeat := load_heartbeat()) is not None:
        extra["ping"] = heartbeat
    if publisher is not None:
        session = publisher.session(opened, closed, universe_sha256)
        alerts = load_price_alerts(publisher)

        def publish(report, bars):
            result = storage_call(
                lambda: publisher.publish_sweep(
                    bars,
                    report["cutoff"],
                    report["fresh"],
                    session,
                ),
                {"publish": "failed", "cutoff": report["cutoff"]},
            )
            emit(result)
            after_publish(alerts, result)

        extra["after"] = publish
    add_price_check(extra, publisher)
    add_index_fetch(extra, publisher)
    return int(
        not run_session(
            opened,
            closed,
            lambda started, deadline: sweep(path, started, deadline, opened, expected_symbols),
            emit,
            **extra,
        ),
    )


if __name__ == "__main__":
    sys.exit(main())
