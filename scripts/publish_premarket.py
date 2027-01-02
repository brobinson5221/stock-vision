# ruff: noqa: INP001 -- Standalone private job, run by the collector.
"""Fetch each stock's latest price before the open from Alpaca. Never prints tickers or keys."""

import math
from datetime import datetime, time
from http import HTTPStatus
from zoneinfo import ZoneInfo

import httpx

URL = "https://data.alpaca.markets/v2/stocks/snapshots"
SWITCH_ENV = "STOCK_VISION_PREMARKET"
EASTERN = ZoneInfo("America/New_York")
PER_REQUEST = 200
# Pre-market trading: Eastern times at or after the first and before the second.
FIRST, OPEN = time(4), time(9, 30)


def positive(value):
    return type(value) in (int, float) and math.isfinite(value) and value > 0


def to_row(symbol, snapshot, day, previous_day):
    """Return a stock's latest pre-market price beside its previous close, or None.

    A minute bar ignores odd lots, which the latest trade does not.
    """
    try:
        minute = snapshot["minuteBar"]
        start = datetime.fromisoformat(minute["t"]).astimezone(EASTERN)
        if start.date().isoformat() != day or not FIRST <= start.time() < OPEN:
            return None
        # Before the open the daily bar is the previous session's; after a late
        # answer it can be today's, which leaves the one before as the previous.
        previous = next(
            bar["c"]
            for bar in (snapshot.get("dailyBar"), snapshot.get("prevDailyBar"))
            if bar and bar["t"][:10] == previous_day
        )
        if not (positive(minute["c"]) and positive(previous)):
            return None
    except StopIteration, ValueError, KeyError, TypeError, AttributeError:
        return None
    return {
        "symbol": symbol,
        "price": minute["c"],
        "previous": previous,
        "as_of": start.isoformat(timespec="seconds"),
    }


def collect(client, symbols, day, previous_day):
    """Return every stock's row that has one, or None unless every request was answered."""
    rows = []
    for first in range(0, len(symbols), PER_REQUEST):
        # Alpaca writes class shares with a dot.
        asked = {
            symbol.replace("-", "."): symbol for symbol in symbols[first : first + PER_REQUEST]
        }
        try:
            # The free plan answers for every exchange only 15 minutes late.
            response = client.get(URL, params={"symbols": ",".join(asked), "feed": "delayed_sip"})
            if response.status_code in (HTTPStatus.UNAUTHORIZED, HTTPStatus.FORBIDDEN):
                message = "Alpaca refused the API key."
                raise PermissionError(message)
            response.raise_for_status()
            body = response.json()
        except httpx.HTTPError, ValueError:
            return None
        if not isinstance(body, dict):
            return None
        for theirs, ours in asked.items():
            if row := to_row(ours, body.get(theirs), day, previous_day):
                rows.append(row)
    return rows


def run(key_id, secret, publisher, symbols, day, previous_day):  # noqa: PLR0913, PLR0917 -- Keys, storage, list and dates.
    """Fetch and publish; return a fixed result word."""
    with httpx.Client(
        headers={"APCA-API-KEY-ID": key_id, "APCA-API-SECRET-KEY": secret},
        timeout=10,
        follow_redirects=False,
        trust_env=False,
    ) as client:
        try:
            rows = collect(client, symbols, day, previous_day)
        except PermissionError:
            return "key_refused"
    if rows is None:
        return "bad_answer"
    if not rows:
        return "no_trades"
    return publisher.publish_premarket({"day": day, "rows": rows})
