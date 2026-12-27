# ruff: noqa: INP001 -- Standalone private job, run by the collector.
"""Fetch announced cash dividends from Alpaca. Never prints tickers."""

import math
from datetime import date, timedelta
from http import HTTPStatus

import httpx

URL = "https://data.alpaca.markets/v1/corporate-actions"
SWITCH_ENV = "STOCK_VISION_DIVIDENDS"
# Alpaca filters on the date it processes a dividend, about the pay date, which can
# be months after it is announced.
AHEAD = timedelta(days=200)
PAGES = 10


def to_row(item, names, first):
    """Return one upcoming dividend of a wanted stock, None for anything else.

    Raises ValueError for a wanted stock's dividend that cannot be read, so a damaged
    answer never replaces the stored list.
    """
    if not isinstance(item, dict):
        message = "unreadable dividend"
        raise TypeError(message)
    name = item.get("symbol")
    symbol = names.get(name) if isinstance(name, str) else None
    if symbol is None:
        return None
    day, paid, rate = item.get("ex_date"), item.get("payable_date"), item.get("rate")
    special = item.get("special")
    if (
        not isinstance(day, str)
        or not (paid is None or isinstance(paid, str))
        or type(rate) not in (int, float)
        or not math.isfinite(rate)
        or rate < 0
        or type(special) is not bool
    ):
        message = "unreadable dividend"
        raise ValueError(message)
    if paid is not None:
        paid = date.fromisoformat(paid).isoformat()
    ex_date = date.fromisoformat(day)
    # A zero amount says nothing to wait for.
    if ex_date < first or rate == 0:
        return None
    return {
        "symbol": symbol,
        "ex_date": ex_date.isoformat(),
        "payable_date": paid,
        "rate": rate,
        "special": special,
    }


def collect(client, symbols, day: date):
    """Return the upcoming dividends of ``symbols``, or None unless every page was readable."""
    # Alpaca writes class shares with a dot.
    names = {symbol.replace("-", "."): symbol for symbol in symbols}
    params = {
        "symbols": ",".join(sorted(names)),
        "types": "cash_dividend",
        "start": day.isoformat(),
        "end": (day + AHEAD).isoformat(),
        "limit": 1000,
    }
    found = {}
    for _page in range(PAGES):
        try:
            response = client.get(URL, params=params)
            if response.status_code in (HTTPStatus.UNAUTHORIZED, HTTPStatus.FORBIDDEN):
                message = "Alpaca refused the API key."
                raise PermissionError(message)
            response.raise_for_status()
            body = response.json()
            for item in body["corporate_actions"].get("cash_dividends") or []:
                if row := to_row(item, names, day):
                    found[row["ex_date"], row["symbol"], row["special"], row["rate"]] = row
            token = body["next_page_token"]
        except httpx.HTTPError, ValueError, KeyError, TypeError, AttributeError:
            return None
        if not token:
            return [found[key] for key in sorted(found)]
        params["page_token"] = token
    return None


def run(key_id, secret, publisher, day):
    """Fetch and publish; return a fixed result word."""
    symbols = publisher.snapshot_symbols()
    if not symbols:
        return "no_tickers"
    with httpx.Client(
        headers={"APCA-API-KEY-ID": key_id, "APCA-API-SECRET-KEY": secret},
        timeout=10,
        follow_redirects=False,
        trust_env=False,
    ) as client:
        try:
            rows = collect(client, symbols, day)
        except PermissionError:
            return "key_refused"
    # Hundreds of stocks always have dividends ahead; none at all means a bad answer.
    return publisher.publish_dividends(rows) if rows else "too_little_data"
