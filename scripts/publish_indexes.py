# ruff: noqa: INP001 -- Standalone private job, run by the collector.
"""Fetch the index, rate, oil and gold funds' day move from Alpaca. Never prints prices or keys."""

import math
from contextlib import suppress
from datetime import date, datetime
from http import HTTPStatus

import httpx

URL = "https://data.alpaca.markets/v2/stocks/snapshots"
SWITCH_ENV = "STOCK_VISION_INDEXES"
# Funds that track the S&P 500, the Nasdaq-100 and the Dow, in the page's order.
FUNDS = ("SPY", "QQQ", "DIA")
# Funds standing in for long interest rates, oil and gold. Each may be missing on its own.
OUTSIDE_FUNDS = ("TLT", "USO", "GLD")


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
    """Return the funds' rows, or None unless every index fund was readable."""
    try:
        # The free plan answers for every exchange only 15 minutes late.
        response = client.get(
            URL,
            params={"symbols": ",".join(FUNDS + OUTSIDE_FUNDS), "feed": "delayed_sip"},
        )
        if response.status_code in (HTTPStatus.UNAUTHORIZED, HTTPStatus.FORBIDDEN):
            message = "Alpaca refused the API key."
            raise PermissionError(message)
        response.raise_for_status()
        body = response.json()
        rows = [to_row(symbol, body[symbol]) for symbol in FUNDS]
    except httpx.HTTPError, ValueError, KeyError, TypeError:
        return None
    for symbol in OUTSIDE_FUNDS:
        # An unreadable outside fund is left out; it never costs the index funds.
        with suppress(ValueError, KeyError, TypeError):
            rows.append(to_row(symbol, body[symbol]))
    return rows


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
    if not rows:
        return "bad_answer"
    result = publisher.publish_indexes(rows)
    # Until migration 20261228120000 is applied the database takes only the index funds.
    if result == "rejected" and len(rows) > len(FUNDS):
        result = publisher.publish_indexes(rows[: len(FUNDS)])
        if result == "published":
            return "published_without_outside"
    return result
