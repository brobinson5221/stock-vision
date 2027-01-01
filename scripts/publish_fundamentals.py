# ruff: noqa: INP001 -- Standalone private job, run by the collector or by hand.
"""Fetch Finnhub fundamentals into the owner-only table. Prints counts only."""

import argparse
import json
import sys
import time
from http import HTTPStatus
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
    "revenue_growth": ("revenueGrowthTTMYoy", 1),  # Percent.
    "net_margin": ("netProfitMarginTTM", 1),  # Percent.
    "debt_to_equity": ("totalDebt/totalEquityQuarterly", 1),  # A multiple, not percent.
}
POSITIVE = ("market_cap", "week52_high", "week52_low")
# Below zero the company owes more than it owns, and would sort as if it had little debt.
NOT_NEGATIVE = ("debt_to_equity",)
LARGEST = 1e15  # Far past any real figure; a bigger one cannot be stored.
MESSAGES = {
    "no_tickers": "No snapshot tickers are available.",
    "key_refused": "Finnhub refused the API key.",
    "too_little_data": "Too little data came back; the stored values were kept.",
}


def to_row(symbol, metric):
    row = {"symbol": symbol}
    for column, (name, scale) in FIELDS.items():
        value = metric.get(name)
        usable = (
            type(value) in (int, float)
            and -LARGEST < value < LARGEST  # Also refuses NaN and infinity.
            and (value > 0 or column not in POSITIVE)
            and (value >= 0 or column not in NOT_NEGATIVE)
        )
        row[column] = value * scale if usable else None
    return row


def get_json(client, url, params, sleep, key=None):
    """Return a Finnhub answer, or its ``key``, trying twice; None if it did not answer."""
    for attempt in range(2):
        sleep(PAUSE)
        try:
            response = client.get(url, params=params)
            if response.status_code in (HTTPStatus.UNAUTHORIZED, HTTPStatus.FORBIDDEN):
                message = "Finnhub refused the API key."
                raise PermissionError(message)
            if response.status_code == HTTPStatus.TOO_MANY_REQUESTS and attempt == 0:
                sleep(60)
                continue
            response.raise_for_status()
            return response.json() if key is None else response.json()[key]
        except httpx.HTTPError, ValueError, KeyError, TypeError:
            continue
    return None


def fetch(client, symbol, sleep):
    """Return the symbol's metrics, or None if Finnhub did not answer."""
    metric = get_json(client, URL, {"symbol": symbol, "metric": "all"}, sleep, "metric")
    return metric if isinstance(metric, dict) else None


def collect(client, symbols, sleep=time.sleep, deadline=None, clock=time.monotonic):
    """Return the answered symbols' rows, or None when too little came back to publish."""
    rows = []
    for symbol in sorted(symbols):
        if deadline is not None and clock() >= deadline:
            break
        metric = fetch(client, symbol, sleep)
        if metric is not None:
            rows.append(to_row(symbol, metric))
    counts = {column: sum(row[column] is not None for row in rows) for column in FIELDS}
    print(json.dumps({"symbols": len(symbols), "answered": len(rows), "with_value": counts}))
    enough = (
        len(rows) >= 0.9 * len(symbols)
        and counts["market_cap"] >= 0.5 * len(symbols)
        and counts["pe_ratio"] >= 0.5 * len(symbols)
    )
    return rows if rows and enough else None


def secret(env, service, user):
    if value := getenv(env):
        return value
    if sys.platform != "win32":
        return None
    from keyring.backends.Windows import WinVaultKeyring  # noqa: PLC0415 -- Windows-only.

    return WinVaultKeyring().get_password(service, user)


def run(key, publisher, deadline=None):
    """Fetch and publish the snapshot tickers' metrics; return a fixed result word."""
    symbols = publisher.snapshot_symbols()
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
    return "too_little_data" if rows is None else publisher.publish_fundamentals(rows)


def command(doc, messages, run, *args, **options: object):
    """Run a publish job by hand: read the secrets, publish, return the exit code."""
    parser = argparse.ArgumentParser(description=doc)
    parser.add_argument("--ca", help="Supabase root certificate file")
    ca = parser.parse_args().ca
    key = secret(KEY_ENV, "stock-vision.finnhub.io", "finnhub-api")
    dsn = secret(DSN_ENV, "stock-vision.supabase", "writer-dsn")
    if not key or not dsn:
        parser.error("Save the Finnhub key and writer connection string first (see the runbook).")
    try:
        result = run(key, Publisher(connector(dsn, ca)), *args, **options)
    except OSError, ValueError:
        # Never echo exception text: it can carry the connection string.
        print("Check the certificate file and connection string.", file=sys.stderr)
        return 1
    if result in messages:
        print(messages[result], file=sys.stderr)
        return 1
    print(json.dumps({"publish": result}))
    return int(result != "published")


def main():
    return command(__doc__, MESSAGES, run)


if __name__ == "__main__":
    raise SystemExit(main())
