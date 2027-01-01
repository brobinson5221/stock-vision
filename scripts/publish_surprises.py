# ruff: noqa: INP001 -- Standalone private job, run by the collector or by hand.
"""Fetch past earnings against expectations into the owner-only table. Prints counts only."""

import json
import time
from datetime import date

import httpx
from publish_fundamentals import LARGEST, command, get_json

URL = "https://finnhub.io/api/v1/stock/earnings"
KEEP = 4  # What the free plan returns.
DAYS = 5  # One part of the list each weekday.
MESSAGES = {
    "no_tickers": "No snapshot tickers are available.",
    "key_refused": "Finnhub refused the API key.",
    "too_little_data": "Too little data came back; the stored quarters were kept.",
}


def to_item(row):
    """Return the quarter the page shows, or None for a row it leaves out."""
    if not isinstance(row, dict):
        return None
    period, actual, estimate = (row.get(name) for name in ("period", "actual", "estimate"))
    # The range also refuses NaN and infinity.
    if not all(type(n) in (int, float) and -LARGEST < n < LARGEST for n in (actual, estimate)):
        return None
    try:
        period = date.fromisoformat(period).isoformat()
    except TypeError, ValueError:
        return None
    return {"period": period, "actual": actual, "estimate": estimate}


def fetch(client, symbol, sleep):
    """Return the symbol's newest quarters, or None if Finnhub did not answer."""
    rows = get_json(client, URL, {"symbol": symbol}, sleep)
    if not isinstance(rows, list):
        return None
    unique = {item["period"]: item for row in rows if (item := to_item(row))}
    return [unique[period] for period in sorted(unique, reverse=True)[:KEEP]]


def collect(client, symbols, sleep=time.sleep, deadline=None):
    """Return the answered symbols' rows, or None when too little came back to publish."""
    rows = []
    for symbol in sorted(symbols):
        if deadline is not None and time.monotonic() >= deadline:
            break
        items = fetch(client, symbol, sleep)
        if items is not None:
            rows.append({"symbol": symbol, "items": items})
    with_quarters = sum(bool(row["items"]) for row in rows)
    counts = {"symbols": len(symbols), "answered": len(rows), "with_quarters": with_quarters}
    print(json.dumps(counts))
    enough = len(rows) >= 0.9 * len(symbols) and with_quarters >= 0.5 * len(symbols)
    return rows if rows and enough else None


def due(symbols, day):
    """Return the part of the list this weekday asks for; a week covers it all."""
    return sorted(symbols)[day.weekday() :: DAYS]


def run(key, publisher, day=None, deadline=None):
    """Fetch and publish that day's part, or every ticker without a day."""
    symbols = publisher.snapshot_symbols()
    if not symbols:
        return "no_tickers"
    symbols = sorted(symbols) if day is None else due(symbols, day)
    if not symbols:
        return "nothing_due"
    with httpx.Client(
        headers={"X-Finnhub-Token": key},
        timeout=10,
        follow_redirects=False,
        trust_env=False,
    ) as client:
        try:
            rows = collect(client, symbols, deadline=deadline)
        except PermissionError:
            return "key_refused"
    return "too_little_data" if rows is None else publisher.publish_surprises(rows)


def main():
    return command(__doc__, MESSAGES, run)


if __name__ == "__main__":
    raise SystemExit(main())
