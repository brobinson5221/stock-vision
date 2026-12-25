# ruff: noqa: INP001 -- Standalone private job, run by the collector.
"""Fetch this week's and next week's earnings dates from Finnhub. Never prints tickers."""

import time
from datetime import date, timedelta
from http import HTTPStatus

import httpx

URL = "https://finnhub.io/api/v1/calendar/earnings"
SWITCH_ENV = "STOCK_VISION_EARNINGS"
PAUSE = 1.05  # The free plan allows 60 calls a minute.
DAYS = 14
# Before market open, after market close, during market hours, or not given.
HOURS = {"bmo", "amc", "dmh", ""}


def fetch(client, day, sleep):
    """Return Finnhub's entries for one day, or None if it did not answer."""
    params = {"from": day.isoformat(), "to": day.isoformat()}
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
            entries = response.json()["earningsCalendar"]
        except httpx.HTTPError, ValueError, KeyError, TypeError:
            continue
        return entries if isinstance(entries, list) else None
    return None


def collect(client, symbols, day: date, sleep=time.sleep):
    """Return the payload for this week and next, or None unless every day answered.

    One request a day, so a busy week is never cut off by the reply's size limit.
    """
    monday = day - timedelta(days=day.weekday())
    wanted = set(symbols)
    found = {}
    for offset in range(DAYS):
        current = (monday + timedelta(days=offset)).isoformat()
        entries = fetch(client, monday + timedelta(days=offset), sleep)
        if entries is None:
            return None
        for entry in entries:
            if not isinstance(entry, dict) or entry.get("date") != current:
                continue
            symbol, hour = entry.get("symbol"), entry.get("hour")
            if symbol in wanted:
                hour = hour if hour in HOURS else ""
                found[current, symbol] = {"symbol": symbol, "date": current, "hour": hour}
    return {
        "from": monday.isoformat(),
        "to": (monday + timedelta(days=DAYS - 1)).isoformat(),
        "rows": [found[key] for key in sorted(found)],
    }


def run(key, publisher, day):
    """Fetch and publish; return a fixed result word."""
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
            payload = collect(client, symbols, day)
        except PermissionError:
            return "key_refused"
    return "too_little_data" if payload is None else publisher.publish_earnings(payload)
