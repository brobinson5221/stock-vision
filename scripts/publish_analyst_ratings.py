# ruff: noqa: INP001 -- Standalone private job, run by the collector or by hand.
"""Fetch Finnhub analyst recommendation counts into the owner-only table. Prints counts only."""

import argparse
import json
import sys
import time
from datetime import date
from http import HTTPStatus

import httpx
from publish_fundamentals import KEY_ENV, PAUSE, secret
from publish_snapshot import DSN_ENV, Publisher, connector

URL = "https://finnhub.io/api/v1/stock/recommendation"
PER_DAY = 100  # The collector's share: the whole list about once a week.
EVERY = 1000  # A run by hand fetches every snapshot ticker.
KEEP = 4  # Months stored for each ticker.
LARGEST = 100_000  # The database refuses anything longer than five digits.
# Page heading: the Finnhub counts added into it.
GROUPS = {"buy": ("strongBuy", "buy"), "hold": ("hold",), "sell": ("sell", "strongSell")}
MESSAGES = {
    "no_tickers": "No snapshot tickers are available.",
    "key_refused": "Finnhub refused the API key.",
    "too_little_data": "Too little data came back; the stored counts were kept.",
}


def to_month(entry):
    """Return one month's buy, hold and sell counts, or None if it cannot be trusted."""
    if not isinstance(entry, dict):
        return None
    try:
        period = date.fromisoformat(entry.get("period")).isoformat()
    except TypeError, ValueError:
        return None
    counts = {}
    for column, names in GROUPS.items():
        values = [entry.get(name) for name in names]
        if not all(type(value) is int and 0 <= value < LARGEST for value in values):
            return None
        counts[column] = sum(values)
    return {"period": period} | counts if 0 < sum(counts.values()) < LARGEST else None


def fetch(client, symbol, sleep):
    """Return the symbol's newest months, or None if Finnhub did not answer."""
    for attempt in range(2):
        sleep(PAUSE)
        try:
            response = client.get(URL, params={"symbol": symbol})
            if response.status_code in (HTTPStatus.UNAUTHORIZED, HTTPStatus.FORBIDDEN):
                message = "Finnhub refused the API key."
                raise PermissionError(message)
            if response.status_code == HTTPStatus.TOO_MANY_REQUESTS and attempt == 0:
                sleep(60)
                continue
            response.raise_for_status()
            entries = response.json()
        except httpx.HTTPError, ValueError:
            continue
        if not isinstance(entries, list):
            return None
        months = {month["period"]: month for entry in entries if (month := to_month(entry))}
        return [months[period] for period in sorted(months, reverse=True)[:KEEP]]
    return None


def collect(client, symbols, sleep=time.sleep, deadline=None):
    """Return the answered symbols' rows, or None when too little came back to publish.

    A symbol left out keeps its stored row, and the database keeps the stored
    months of an empty one, so a partial run loses nothing.
    """
    rows = []
    for symbol in sorted(symbols):
        if deadline is not None and time.monotonic() >= deadline:
            break
        months = fetch(client, symbol, sleep)
        if months is not None:
            rows.append({"symbol": symbol, "months": months})
    rated = sum(bool(row["months"]) for row in rows)
    print(json.dumps({"symbols": len(symbols), "answered": len(rows), "with_ratings": rated}))
    return rows if rows and rated >= 0.5 * len(symbols) else None


def run(key, publisher, wanted=PER_DAY, deadline=None):
    """Fetch and publish the longest-unfetched tickers' counts; return a fixed result word."""
    symbols = publisher.stale_analyst_symbols(wanted)
    if not symbols:
        return "no_tickers"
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
    return "too_little_data" if rows is None else publisher.publish_analyst_ratings(rows)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ca", help="Supabase root certificate file")
    args = parser.parse_args()
    key = secret(KEY_ENV, "stock-vision.finnhub.io", "finnhub-api")
    dsn = secret(DSN_ENV, "stock-vision.supabase", "writer-dsn")
    if not key or not dsn:
        parser.error("Save the Finnhub key and writer connection string first (see the runbook).")
    try:
        result = run(key, Publisher(connector(dsn, args.ca)), EVERY)
    except OSError, ValueError:
        # Never echo exception text: it can carry the connection string.
        print("Check the certificate file and connection string.", file=sys.stderr)
        return 1
    if result in MESSAGES:
        print(MESSAGES[result], file=sys.stderr)
        return 1
    print(json.dumps({"publish": result}))
    return int(result != "published")


if __name__ == "__main__":
    raise SystemExit(main())
