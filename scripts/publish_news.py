# ruff: noqa: INP001 -- Standalone private job, run by the collector or by hand.
"""Fetch Finnhub company news into the owner-only table. Prints counts only."""

import argparse
import json
import sys
import time
from datetime import UTC, date, datetime, timedelta
from http import HTTPStatus

import httpx
from publish_fundamentals import KEY_ENV, PAUSE, secret
from publish_snapshot import DSN_ENV, Publisher, connector

URL = "https://finnhub.io/api/v1/company-news"
DAYS = 7
KEEP = 5  # Stories stored for each ticker.
HEADLINE, SOURCE, LINK = 300, 100, 1000  # The database refuses anything longer.
MESSAGES = {
    "no_tickers": "No snapshot tickers are available.",
    "key_refused": "Finnhub refused the API key.",
    "too_little_data": "Too little data came back; the stored headlines were kept.",
}


def to_item(story):
    """Return the fields the page shows, or None for a story it cannot link to."""
    if not isinstance(story, dict):
        return None
    headline, source, url, stamp = (
        story.get(name) for name in ("headline", "source", "url", "datetime")
    )
    if not (
        isinstance(headline, str)
        and headline.strip()
        and isinstance(source, str)
        and isinstance(url, str)
        and url.startswith("https://")
        and len(url) <= LINK
        and type(stamp) is int
        and stamp > 0
    ):
        return None
    try:
        published = datetime.fromtimestamp(stamp, UTC).isoformat()
    except OverflowError, OSError, ValueError:
        return None
    # A NUL cannot be stored in Postgres and would reject the whole payload.
    headline, source = (text.replace("\0", "").strip() for text in (headline, source))
    return {
        "headline": headline[:HEADLINE],
        "source": source[:SOURCE],
        "url": url,
        "published_at": published,
    }


def fetch(client, symbol, day, sleep):
    """Return the symbol's newest stories, or None if Finnhub did not answer."""
    params = {
        "symbol": symbol,
        "from": (day - timedelta(days=DAYS)).isoformat(),
        "to": day.isoformat(),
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
            stories = response.json()
        except httpx.HTTPError, ValueError:
            continue
        if not isinstance(stories, list):
            return None
        items = [item for story in stories if (item := to_item(story))]
        return sorted(items, key=lambda item: item["published_at"], reverse=True)[:KEEP]
    return None


def collect(client, symbols, day, sleep=time.sleep, deadline=None):
    """Return the answered symbols' rows, or None when too little came back to publish."""
    rows = []
    for symbol in sorted(symbols):
        if deadline is not None and time.monotonic() >= deadline:
            break
        items = fetch(client, symbol, day, sleep)
        if items is not None:
            rows.append({"symbol": symbol, "items": items})
    with_news = sum(bool(row["items"]) for row in rows)
    print(json.dumps({"symbols": len(symbols), "answered": len(rows), "with_news": with_news}))
    enough = len(rows) >= 0.9 * len(symbols) and with_news >= 0.5 * len(symbols)
    return rows if rows and enough else None


def run(key, publisher, day, deadline=None):
    """Fetch and publish the snapshot tickers' headlines; return a fixed result word."""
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
            rows = collect(client, symbols, day, deadline=deadline)
        except PermissionError:
            return "key_refused"
    return "too_little_data" if rows is None else publisher.publish_news(rows)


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
