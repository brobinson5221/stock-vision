# ruff: noqa: INP001 -- Standalone private job, run by the collector.
"""Fetch recent and announced stock splits from Alpaca. Never prints tickers."""

import math
from datetime import date, timedelta
from http import HTTPStatus
from operator import methodcaller

import httpx

URL = "https://data.alpaca.markets/v1/corporate-actions"
SWITCH_ENV = "STOCK_VISION_SPLITS"
# The stored price history is 90 days, so older splits cannot distort anything shown.
BEFORE, AFTER = timedelta(days=90), timedelta(days=14)
# Alpaca does not say which date `start` and `end` filter on, so ask wider and filter here.
MARGIN = timedelta(days=30)
KINDS = ("forward_splits", "reverse_splits")
PAGES = 10


def read_pages(client, params, read, next_token):
    """Hand each page's actions to ``read``; False unless every page was readable."""
    for _page in range(PAGES):
        try:
            response = client.get(URL, params=params)
            if response.status_code in (HTTPStatus.UNAUTHORIZED, HTTPStatus.FORBIDDEN):
                message = "Alpaca refused the API key."
                raise PermissionError(message)
            response.raise_for_status()
            body = response.json()
            read(body["corporate_actions"])
            token = next_token(body)
        except httpx.HTTPError, ValueError, KeyError, TypeError, AttributeError:
            return False
        if not token:
            return True
        params["page_token"] = token
    return False


def alpaca_client(key_id, secret):
    return httpx.Client(
        headers={"APCA-API-KEY-ID": key_id, "APCA-API-SECRET-KEY": secret},
        timeout=10,
        follow_redirects=False,
        trust_env=False,
    )


def to_row(item, names, first, last):
    """Return one split of a wanted stock inside the window, None outside it.

    Raises ValueError for a wanted stock's split that cannot be read, so a damaged
    answer never replaces the stored list.
    """
    if not isinstance(item, dict):
        message = "unreadable split"
        raise TypeError(message)
    name = item.get("symbol")
    symbol = names.get(name) if isinstance(name, str) else None
    if symbol is None:
        return None
    day, old, new = item.get("ex_date"), item.get("old_rate"), item.get("new_rate")
    if not isinstance(day, str) or not all(
        type(rate) in (int, float) and math.isfinite(rate) and rate > 0 for rate in (old, new)
    ):
        message = "unreadable split"
        raise ValueError(message)
    if not first <= date.fromisoformat(day) <= last or old == new:
        return None
    return {"symbol": symbol, "ex_date": day, "old_rate": old, "new_rate": new}


def collect(client, symbols, day: date):
    """Return the window's splits of ``symbols``, or None unless every page was readable."""
    # Alpaca writes class shares with a dot.
    names = {symbol.replace("-", "."): symbol for symbol in symbols}
    first, last = day - BEFORE, day + AFTER
    params = {
        "symbols": ",".join(sorted(names)),
        "types": "forward_split,reverse_split",
        "start": (first - MARGIN).isoformat(),
        "end": (last + MARGIN).isoformat(),
        "limit": 1000,
    }
    found = {}

    def read(actions):
        for kind in KINDS:
            for item in actions.get(kind) or []:
                if row := to_row(item, names, first, last):
                    found[row["ex_date"], row["symbol"]] = row

    if not read_pages(client, params, read, methodcaller("get", "next_page_token")):
        return None
    return [found[key] for key in sorted(found)]


def run(key_id, secret, publisher, day):
    """Fetch and publish; return a fixed result word."""
    symbols = publisher.snapshot_symbols()
    if not symbols:
        return "no_tickers"
    with alpaca_client(key_id, secret) as client:
        try:
            rows = collect(client, symbols, day)
        except PermissionError:
            return "key_refused"
    return "too_little_data" if rows is None else publisher.publish_splits(rows)
