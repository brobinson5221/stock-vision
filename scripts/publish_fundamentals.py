# ruff: noqa: INP001 -- Standalone private job run on the owner's PC.
"""Fetch Finnhub fundamentals and replace the owner-only table. Prints counts only."""

import argparse
import json
import sys
import time
from http import HTTPStatus
from math import isfinite
from os import getenv

import httpx
from publish_snapshot import DSN_ENV, Publisher, connector

URL = "https://finnhub.io/api/v1/stock/metric"
KEY_ENV = "FINNHUB_API_KEY"
PAUSE = 1.05  # The free plan allows 60 calls a minute.
# Column: Finnhub metric name and multiplier. Market cap arrives in millions.
FIELDS = {
    "market_cap": ("marketCapitalization", 1_000_000),
    "pe_ratio": ("peTTM", 1),
    "eps": ("epsTTM", 1),
    "dividend_yield": ("dividendYieldIndicatedAnnual", 1),
    "week52_high": ("52WeekHigh", 1),
    "week52_low": ("52WeekLow", 1),
}
POSITIVE = ("market_cap", "week52_high", "week52_low")


def to_row(symbol, metric):
    row = {"symbol": symbol}
    for column, (name, scale) in FIELDS.items():
        value = metric.get(name)
        usable = (
            type(value) in (int, float)
            and isfinite(value)
            and (value > 0 or column not in POSITIVE)
        )
        row[column] = value * scale if usable else None
    return row


def fetch(client, symbol, sleep):
    """Return the symbol's metrics, or None if Finnhub did not answer."""
    for attempt in range(2):
        sleep(PAUSE)
        try:
            response = client.get(URL, params={"symbol": symbol, "metric": "all"})
            if response.status_code in (HTTPStatus.UNAUTHORIZED, HTTPStatus.FORBIDDEN):
                message = "Finnhub refused the API key."
                raise PermissionError(message)
            if response.status_code == HTTPStatus.TOO_MANY_REQUESTS and attempt == 0:
                sleep(60)
                continue
            response.raise_for_status()
            metric = response.json()["metric"]
        except httpx.HTTPError, ValueError, KeyError, TypeError:
            continue
        return metric if isinstance(metric, dict) else None
    return None


def collect(client, symbols, sleep=time.sleep):
    """Return rows to publish, or None when too little came back to replace the table."""
    rows, answered = [], 0
    for symbol in sorted(symbols):
        metric = fetch(client, symbol, sleep)
        answered += metric is not None
        rows.append(to_row(symbol, metric or {}))
    counts = {column: sum(row[column] is not None for row in rows) for column in FIELDS}
    print(json.dumps({"symbols": len(rows), "answered": answered, "with_value": counts}))
    enough = (
        answered >= 0.9 * len(rows)
        and counts["market_cap"] >= 0.5 * len(rows)
        and counts["pe_ratio"] >= 0.5 * len(rows)
    )
    return rows if rows and enough else None


def secret(env, service, user):
    if value := getenv(env):
        return value
    if sys.platform != "win32":
        return None
    from keyring.backends.Windows import WinVaultKeyring  # noqa: PLC0415 -- Windows-only.

    return WinVaultKeyring().get_password(service, user)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ca", help="Supabase root certificate file")
    args = parser.parse_args()
    key = secret(KEY_ENV, "stock-vision.finnhub.io", "finnhub-api")
    dsn = secret(DSN_ENV, "stock-vision.supabase", "writer-dsn")
    if not key or not dsn:
        parser.error("Save the Finnhub key and writer connection string first (see the runbook).")
    try:
        publisher = Publisher(connector(dsn, args.ca))
        symbols = publisher.snapshot_symbols()
        if not symbols:
            print("No snapshot tickers are available.", file=sys.stderr)
            return 1
        with httpx.Client(
            headers={"X-Finnhub-Token": key},
            timeout=10,
            follow_redirects=False,
            trust_env=False,
        ) as client:
            rows = collect(client, symbols)
    except PermissionError as error:
        print(error, file=sys.stderr)
        return 1
    except OSError, ValueError:
        # Never echo exception text: it can carry the connection string.
        print("Check the certificate file and connection string.", file=sys.stderr)
        return 1
    if rows is None:
        print("Too little data came back; the stored values were kept.", file=sys.stderr)
        return 1
    result = publisher.publish_fundamentals(rows)
    print(json.dumps({"publish": result}))
    return int(result != "published")


if __name__ == "__main__":
    raise SystemExit(main())
