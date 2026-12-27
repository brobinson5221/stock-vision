# ruff: noqa: INP001 -- Standalone private job, run by the collector or by hand.
"""Fetch company SEC filings from Finnhub into the owner-only table. Prints counts only.

Nothing here asks the SEC for anything: the page only links to sec.gov.
"""

import argparse
import json
import sys
import time
from datetime import date, timedelta
from http import HTTPStatus

import httpx
from publish_fundamentals import KEY_ENV, PAUSE, secret
from publish_snapshot import DSN_ENV, Publisher, connector

URL = "https://finnhub.io/api/v1/stock/filings"
DAYS = 400  # Long enough to hold the last annual report.
KEEP = 5  # Filings stored for each ticker.
FULL = 500  # An answer this long was cut off; a large bank's is mostly prospectuses.
FORMS = ("10-K", "10-Q", "8-K")
SHOWN = {form + suffix for form in FORMS for suffix in ("", "/A")}
SITE, LINK = "https://www.sec.gov/", 1000  # The database refuses anything else.
MESSAGES = {
    "no_tickers": "No snapshot tickers are available.",
    "key_refused": "Finnhub refused the API key.",
    "too_little_data": "Too little data came back; the stored filings were kept.",
}


def to_item(row):
    """Return the fields the page shows, or None for a row it leaves out."""
    if not isinstance(row, dict):
        return None
    form, stamp, url = (row.get(name) for name in ("form", "filedDate", "filingUrl"))
    if not (
        isinstance(form, str)
        and form in SHOWN
        and isinstance(stamp, str)
        and isinstance(url, str)
        and url.startswith(SITE)
        and len(url) <= LINK
        and "\0" not in url  # Postgres cannot store it and would reject the whole payload.
    ):
        return None
    try:
        filed = date.fromisoformat(stamp[:10]).isoformat()
    except ValueError:
        return None
    return {"form": form, "filed": filed, "url": url}


def ask(client, params, sleep):
    """Return one answer's rows, or None if Finnhub did not answer."""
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
            rows = response.json()
        except httpx.HTTPError, ValueError:
            continue
        return rows if isinstance(rows, list) else None
    return None


def fetch(client, symbol, day, sleep):
    """Return the symbol's newest company filings, or None if Finnhub did not answer."""
    # Finnhub knows share classes by the SEC's spelling, BRK-B rather than BRK.B.
    params = {
        "symbol": symbol.replace(".", "-"),
        "from": (day - timedelta(days=DAYS)).isoformat(),
    }
    rows = ask(client, params, sleep)
    if rows is None:
        return None
    items = [item for row in rows if (item := to_item(row))]
    kinds = {item["form"].removesuffix("/A") for item in items}
    if len(rows) >= FULL and not kinds.issuperset(FORMS):
        for form in FORMS:
            more = ask(client, params | {"form": form}, sleep)
            if more is None:
                return None
            items += [item for row in more if (item := to_item(row))]
    unique = {item["url"]: item for item in items}.values()
    return sorted(unique, key=lambda item: item["filed"], reverse=True)[:KEEP]


def collect(client, symbols, day, sleep=time.sleep, deadline=None):
    """Return the answered symbols' rows, or None when too little came back to publish."""
    rows = []
    for symbol in sorted(symbols):
        if deadline is not None and time.monotonic() >= deadline:
            break
        items = fetch(client, symbol, day, sleep)
        if items is not None:
            rows.append({"symbol": symbol, "items": items})
    with_filings = sum(bool(row["items"]) for row in rows)
    counts = {"symbols": len(symbols), "answered": len(rows), "with_filings": with_filings}
    print(json.dumps(counts))
    enough = len(rows) >= 0.9 * len(symbols) and with_filings >= 0.5 * len(symbols)
    return rows if rows and enough else None


def run(key, publisher, day, deadline=None):
    """Fetch and publish the snapshot tickers' filings; return a fixed result word."""
    symbols = publisher.snapshot_symbols()
    if not symbols:
        return "no_tickers"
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
    return "too_little_data" if rows is None else publisher.publish_filings(rows)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ca", help="Supabase root certificate file")
    args = parser.parse_args()
    key = secret(KEY_ENV, "stock-vision.finnhub.io", "finnhub-api")
    dsn = secret(DSN_ENV, "stock-vision.supabase", "writer-dsn")
    if not key or not dsn:
        parser.error("Save the Finnhub key and writer connection string first (see the runbook).")
    try:
        result = run(key, Publisher(connector(dsn, args.ca)), date.today())  # noqa: DTZ011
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
