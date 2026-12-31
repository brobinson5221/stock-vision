# ruff: noqa: INP001 -- Standalone owner script, run once from the owner's PC.
"""Load past sessions' last prices into the daily history, from Alpaca. Prints counts only.

Without --write it only reads: the tickers from the database and the prices from Alpaca.
"""

import argparse
import json
import math
import os
import re
import subprocess
import sys
from datetime import date, datetime, timedelta
from getpass import getpass
from http import HTTPStatus
from zoneinfo import ZoneInfo

import backup_history
import httpx
import public_session

URL = "https://data.alpaca.markets/v2/stocks/bars"
EASTERN = ZoneInfo("America/New_York")
# What the daily history view shows.
SESSIONS = 63
# Recent index additions have no older price; fewer than this many means a bad answer.
MIN_PRICED_PERCENT = 90
MINUTE = timedelta(minutes=1)
PAGES = 10
SYMBOL = re.compile(r"[A-Z][A-Z0-9.-]*")
SYMBOLS_SQL = (
    "select item ->> 'symbol' as symbol"
    " from (select rows from private_prices.snapshot order by cutoff desc limit 1) as latest,"
    " jsonb_array_elements(latest.rows) as item"
)
COUNT_SQL = "select count(*) as count from private_prices.past_close"


class LoadError(Exception):
    """A reason to stop before anything is written; safe to print."""


def past_sessions(today, count=SESSIONS):
    """Return ``(day, close time)`` for the last ``count`` trading days before ``today``."""
    found, day = [], today
    for _ in range(count):
        earlier = public_session.previous_session(day)
        if not earlier:
            message = "The holiday calendar does not reach back far enough."
            raise LoadError(message)
        day = date.fromisoformat(earlier)
        found.append((day, public_session.market_session(day, EASTERN)[1]))
    return found[::-1]


def closes_at(client, names, close):
    """Return each stock's last one-minute price of the session closing at ``close``.

    The same rule as the daily history view: a bar that ended within 5 minutes of the close.
    """
    # Bars are named by their start, and both ends of the request are inclusive.
    first, last = close - 6 * MINUTE, close - MINUTE
    params = {
        "symbols": ",".join(sorted(names)),
        "timeframe": "1Min",
        "start": first.isoformat(),
        "end": last.isoformat(),
        "limit": 10000,
        # As traded: the collector stores prices unadjusted, and split warnings cover them.
        "adjustment": "raw",
        "feed": "sip",
    }
    found = {}
    for _page in range(PAGES):
        response = client.get(URL, params=params)
        if response.status_code in (HTTPStatus.UNAUTHORIZED, HTTPStatus.FORBIDDEN):
            message = "Alpaca refused the API key."
            raise LoadError(message)
        response.raise_for_status()
        body = response.json()
        for name, bars in (body["bars"] or {}).items():
            symbol = names.get(name)
            for bar in bars if symbol else []:
                stamp, price = datetime.fromisoformat(bar["t"]), bar["c"]
                if (
                    first <= stamp <= last
                    and type(price) in (int, float)
                    and math.isfinite(price)
                    and price > 0
                    and (symbol not in found or stamp > found[symbol][0])
                ):
                    found[symbol] = (stamp, price)
        if not body.get("next_page_token"):
            return {symbol: found[symbol][1] for symbol in sorted(found)}
        params["page_token"] = body["next_page_token"]
    message = "Alpaca sent more pages than one session can hold."
    raise LoadError(message)


def collect(client, symbols, sessions):
    """Return one row per session, or raise before any of them is written."""
    if not symbols or not all(SYMBOL.fullmatch(symbol) for symbol in symbols):
        message = "No stored tickers to load prices for."
        raise LoadError(message)
    # Alpaca writes class shares with a dot.
    names = {symbol.replace("-", "."): symbol for symbol in symbols}
    rows = []
    for day, close in sessions:
        closes = closes_at(client, names, close)
        if len(closes) * 100 < len(symbols) * MIN_PRICED_PERCENT:
            message = f"{day}: only {len(closes)} of {len(symbols)} stocks have a price."
            raise LoadError(message)
        rows.append(
            {"session_date": day.isoformat(), "cutoff": close.isoformat(), "closes": closes},
        )
    return rows


def insert_statement(data):
    """Add the sessions not yet loaded. Tickers, numbers and dates only, so no quote to escape."""
    return (
        "insert into private_prices.past_close (session_date, cutoff, closes) "  # noqa: S608
        "select session_date, cutoff, closes "
        f"from jsonb_to_recordset('{data}'::jsonb) "
        "as given (session_date date, cutoff timestamptz, closes jsonb) "
        "on conflict (session_date) do nothing"
    )


def load(read, client, today, write=None):
    """Fetch the sessions and, only when given ``write``, store them. Returns lines to print."""
    symbols = [row["symbol"] for row in read(SYMBOLS_SQL)]
    rows = collect(client, symbols, past_sessions(today))
    data = json.dumps(rows, separators=(",", ":"), allow_nan=False)
    missing = sum(len(symbols) - len(row["closes"]) for row in rows)
    lines = [
        f"{len(rows)} sessions, {rows[0]['session_date']} to {rows[-1]['session_date']}",
        f"{len(symbols)} stocks, {missing} prices missing across all sessions",
        f"About {len(data) // 1000} KB to store",
    ]
    if write is None:
        return [*lines, "Dry run: nothing was written. Add --write to store it."]
    before = read(COUNT_SQL)[0]["count"]
    write(insert_statement(data))
    added = read(COUNT_SQL)[0]["count"] - before
    return [*lines, f"Sessions added: {added}; already loaded: {len(rows) - added}"]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--remote", required=True, help="project ref or database URL")
    parser.add_argument("--write", action="store_true", help="store the prices")
    args = parser.parse_args()
    if not backup_history.REMOTE.fullmatch(args.remote):
        parser.error("--remote takes a project ref or a database URL without '&' or '%'")
    key_id = os.getenv("ALPACA_API_KEY_ID") or getpass("Alpaca key id: ")
    secret = os.getenv("ALPACA_API_SECRET_KEY") or getpass("Alpaca secret key: ")
    write = backup_history.cli_query(args.remote, write=True) if args.write else None
    try:
        with httpx.Client(
            headers={"APCA-API-KEY-ID": key_id, "APCA-API-SECRET-KEY": secret},
            timeout=30,
            follow_redirects=False,
            trust_env=False,
        ) as client:
            today = datetime.now(EASTERN).date()
            lines = load(backup_history.cli_query(args.remote), client, today, write)
    except (LoadError, RuntimeError) as error:
        sys.exit(f"Failed: {error}")
    # Their text can hold the request's tickers or a price, so only the kind is printed.
    except (
        httpx.HTTPError,
        OSError,
        subprocess.TimeoutExpired,
        ValueError,
        KeyError,
        TypeError,
        AttributeError,
    ) as error:
        sys.exit(f"Failed: {type(error).__name__}")
    print("\n".join(lines))


if __name__ == "__main__":
    main()
