# ruff: noqa: INP001 -- Standalone private job, run by the collector or by hand.
"""Fetch insiders' buys and sales from Finnhub into the owner-only table. Prints counts only."""

import argparse
import json
import sys
import time
from collections import Counter
from datetime import date, timedelta
from http import HTTPStatus

import httpx
from publish_fundamentals import KEY_ENV, PAUSE, secret
from publish_snapshot import DSN_ENV, Publisher, connector
from publish_surprises import due

URL = "https://finnhub.io/api/v1/stock/insider-transactions"
DAYS = 180
KEEP = 5  # Entries stored for each ticker; the totals cover every one.
NAME = 100  # The database refuses anything longer.
CENT = 0.01  # A lower average would round to zero and be refused by the database.
PRICE, SHARES = 1e7, 1e11  # Past any real share price or holding.
KINDS = {"P": "buy", "S": "sale"}  # Awards, exercises, tax and gifts are not a choice to trade.
MESSAGES = {
    "no_tickers": "No snapshot tickers are available.",
    "key_refused": "Finnhub refused the API key.",
    "too_little_data": "Too little data came back; the stored trades were kept.",
}


def to_trade(row, day):
    """Return one open-market buy or sale, or None for a row the page leaves out."""
    if not isinstance(row, dict) or row.get("isDerivative") is not False:
        return None
    code, name, change, price = (
        row.get(key) for key in ("transactionCode", "name", "change", "transactionPrice")
    )
    if not (
        isinstance(code, str)
        and code in KINDS
        and isinstance(name, str)
        and type(change) in (int, float)
        and 0 < abs(change) < SHARES
        and (change > 0) == (code == "P")
        and type(price) in (int, float)
        and CENT <= price < PRICE  # Zero means nothing changed hands; this also refuses NaN.
    ):
        return None
    try:
        traded, filed = (
            date.fromisoformat(str(row.get(key))[:10]) for key in ("transactionDate", "filingDate")
        )
    except ValueError:
        return None
    # A NUL cannot be stored in Postgres and would reject the whole payload.
    name = name.replace("\0", "").strip()[:NAME].strip()
    if not name or not day - timedelta(days=DAYS) <= traded <= day:
        return None
    return {
        "name": name,
        "kind": KINDS[code],
        "date": traded.isoformat(),
        "filed": filed.isoformat(),
        "shares": abs(change),
        "price": price,
        "filing": str(row.get("id")),
        "held": str(row.get("share")),
    }


def without_repeats(trades):
    """Drop lines a later filing repeats; identical lines inside one filing are both real."""
    filings: dict[tuple, dict[str, list[dict]]] = {}
    for trade in trades:
        line = tuple(trade[key] for key in ("name", "kind", "date", "shares", "price", "held"))
        filings.setdefault(line, {}).setdefault(trade["filing"], []).append(trade)
    return [trade for found in filings.values() for trade in max(found.values(), key=len)]


def summarize(trades):
    """Return the newest entries and the totals, one entry per person, day and direction."""
    days = {}
    for trade in without_repeats(trades):
        key = (trade["date"], trade["name"], trade["kind"])
        entry = days.setdefault(key, {"shares": 0, "value": 0.0, "filed": trade["filed"]})
        entry["shares"] += trade["shares"]
        entry["value"] += trade["shares"] * trade["price"]
        entry["filed"] = max(entry["filed"], trade["filed"])
    items = [
        {
            "name": name,
            "kind": kind,
            "date": traded,
            "filed": entry["filed"],
            "shares": entry["shares"],
            "price": round(entry["value"] / entry["shares"], 4),
        }
        for (traded, name, kind), entry in days.items()
    ]
    items.sort(key=lambda item: (item["date"], item["filed"], item["name"]), reverse=True)
    counts = Counter(kind for _, _, kind in days)
    value = Counter()
    for (_, _, kind), entry in days.items():
        value[kind] += entry["value"]
    totals = {
        "buys": counts["buy"],
        "bought": round(value["buy"], 2),
        "sales": counts["sale"],
        "sold": round(value["sale"], 2),
    }
    return items[:KEEP], totals


def fetch(client, symbol, day, sleep):
    """Return the symbol's raw rows, or None if Finnhub did not answer."""
    # Finnhub knows share classes by the SEC's spelling, BRK-B rather than BRK.B.
    params = {
        "symbol": symbol.replace(".", "-"),
        "from": (day - timedelta(days=DAYS)).isoformat(),
    }
    for attempt in range(2):
        sleep(PAUSE)
        try:
            response = client.get(URL, params=params)
            if response.status_code in (HTTPStatus.UNAUTHORIZED, HTTPStatus.FORBIDDEN):
                message = "Finnhub refused the API key."
                raise PermissionError(message)
            if response.status_code == HTTPStatus.TOO_MANY_REQUESTS and attempt == 0:
                sleep(60)
                continue
            response.raise_for_status()
            rows = response.json()["data"]
        except httpx.HTTPError, ValueError, KeyError, TypeError:
            continue
        return rows if isinstance(rows, list) else None
    return None


def collect(client, symbols, day, sleep=time.sleep, deadline=None):
    """Return the answered symbols' rows, or None when too little came back to publish."""
    rows, with_data, with_trades = [], 0, 0
    for symbol in sorted(symbols):
        if deadline is not None and time.monotonic() >= deadline:
            break
        found = fetch(client, symbol, day, sleep)
        if found is None:
            continue
        items, totals = summarize([trade for row in found if (trade := to_trade(row, day))])
        rows.append({"symbol": symbol, "items": items, "totals": totals})
        with_data += bool(found)
        with_trades += bool(items)
    counts = {"symbols": len(symbols), "answered": len(rows), "with_trades": with_trades}
    print(json.dumps(counts))
    # Judged on rows of any kind: a quiet half year without buys or sales is real.
    enough = len(rows) >= 0.9 * len(symbols) and with_data >= 0.5 * len(symbols)
    return rows if rows and enough else None


def run(key, publisher, day, deadline=None, *, every=False):
    """Fetch and publish that weekday's fifth of the tickers, or all; return a result word."""
    symbols = publisher.snapshot_symbols()
    if not symbols:
        return "no_tickers"
    symbols = sorted(symbols) if every else due(symbols, day)
    if not symbols:
        return "nothing_due"
    with httpx.Client(
        headers={"X-Finnhub-Token": key},
        timeout=20,
        follow_redirects=False,
        trust_env=False,
    ) as client:
        try:
            rows = collect(client, symbols, day, deadline=deadline)
        except PermissionError:
            return "key_refused"
    return "too_little_data" if rows is None else publisher.publish_insiders(rows)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ca", help="Supabase root certificate file")
    args = parser.parse_args()
    key = secret(KEY_ENV, "stock-vision.finnhub.io", "finnhub-api")
    dsn = secret(DSN_ENV, "stock-vision.supabase", "writer-dsn")
    if not key or not dsn:
        parser.error("Save the Finnhub key and writer connection string first (see the runbook).")
    try:
        result = run(key, Publisher(connector(dsn, args.ca)), date.today(), every=True)  # noqa: DTZ011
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
