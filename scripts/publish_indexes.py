# ruff: noqa: INP001 -- Standalone private job, run by the collector.
"""Fetch the three index funds' day move from Alpaca. Never prints prices or keys."""

import math
from datetime import date, datetime
from http import HTTPStatus

import httpx

URL = "https://data.alpaca.markets/v2/stocks/snapshots"
SWITCH_ENV = "STOCK_VISION_INDEXES"
# Funds that track the S&P 500, the Nasdaq-100 and the Dow, in the page's order.
FUNDS = ("SPY", "QQQ", "DIA")


def to_row(symbol, snapshot):
    """Return one fund's last regular price beside the previous close.

    Raises ValueError, KeyError or TypeError for anything that cannot be read.
    """
    daily, previous = snapshot["dailyBar"], snapshot["prevDailyBar"]
    for price in (daily["c"], previous["c"]):
        if type(price) not in (int, float) or not math.isfinite(price) or price <= 0:
            message = "unreadable price"
            raise ValueError(message)
    traded = datetime.fromisoformat(snapshot["latestTrade"]["t"])
    if traded.tzinfo is None:
        message = "unreadable time"
        raise ValueError(message)
    return {
        "symbol": symbol,
        "price": daily["c"],
        "previous": previous["c"],
        # The daily bar is stamped at midnight Eastern, so its date is the session's.
        "day": date.fromisoformat(daily["t"][:10]).isoformat(),
        "as_of": traded.isoformat(timespec="seconds"),
    }


def collect(client):
    """Return a row for every fund, or None unless all of them were readable."""
    try:
        # The free plan answers for every exchange only 15 minutes late.
        response = client.get(URL, params={"symbols": ",".join(FUNDS), "feed": "delayed_sip"})
        if response.status_code in (HTTPStatus.UNAUTHORIZED, HTTPStatus.FORBIDDEN):
            message = "Alpaca refused the API key."
            raise PermissionError(message)
        response.raise_for_status()
        body = response.json()
        return [to_row(symbol, body[symbol]) for symbol in FUNDS]
    except httpx.HTTPError, ValueError, KeyError, TypeError:
        return None


def run(key_id, secret, publisher):
    """Fetch and publish; return a fixed result word."""
    with httpx.Client(
        headers={"APCA-API-KEY-ID": key_id, "APCA-API-SECRET-KEY": secret},
        timeout=10,
        follow_redirects=False,
        trust_env=False,
    ) as client:
        try:
            rows = collect(client)
        except PermissionError:
            return "key_refused"
    return publisher.publish_indexes(rows) if rows else "bad_answer"
