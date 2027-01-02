# ruff: noqa: INP001 -- Standalone private collector.
"""Fetch private, regular-session one-minute bars from Public."""

import argparse
import asyncio
import json
import os
import re
import sys
import time
from datetime import UTC, datetime
from getpass import GetPassWarning, getpass
from http import HTTPStatus
from math import isfinite
from warnings import catch_warnings, simplefilter

import httpx
from public_api_sdk import (
    APIError,
    ApiKeyAuthConfig,
    AsyncPublicApiClient,
    BarAggregation,
    BarPeriod,
    TradingSessionToggle,
)

# Public allows 10 requests a second per account, across all endpoints. The floor keeps
# the collector at 8 or fewer, so other use of the account still has room.
DEFAULT_REQUEST_INTERVAL = 0.275
MIN_REQUEST_INTERVAL = 0.125


def request_interval():
    """Return the seconds between requests; an unreadable or out-of-range setting is ignored."""
    try:
        seconds = float(os.getenv("STOCK_VISION_REQUEST_INTERVAL", ""))
    except ValueError:
        return DEFAULT_REQUEST_INTERVAL
    if MIN_REQUEST_INTERVAL <= seconds <= DEFAULT_REQUEST_INTERVAL:
        return seconds
    return DEFAULT_REQUEST_INTERVAL


def add_volume(total, row):
    """Return the running total, or None once any bar's volume is unreadable."""
    try:
        traded = int(row.volume)
    except (AttributeError, TypeError, ValueError, OverflowError):
        return None
    return None if total is None or traded < 0 else total + traded


def completed_bar(rows, cutoff):
    """Return the day's newest usable bar, noting any zero or unusable close before the cutoff.

    ``volume`` totals the day's completed bars, and is left out if any bar's is unreadable.
    """
    latest = latest_stamp = None
    bad_close = False
    volume = 0
    for row in rows:
        try:
            stamp = datetime.fromisoformat(row.timestamp)
        except (TypeError, ValueError):
            continue
        if stamp.tzinfo is None:
            continue
        stamp = stamp.astimezone(UTC)
        if (
            stamp.date() == cutoff.date()
            and stamp < cutoff
            and stamp.second == stamp.microsecond == 0
        ):
            try:
                close = float(row.close)
            except (TypeError, ValueError):
                close = 0.0  # Counted below as an unusable close.
            volume = add_volume(volume, row)
            if not (isfinite(close) and close > 0):
                bad_close = True
            elif latest_stamp is None or stamp >= latest_stamp:
                latest_stamp = stamp
                latest = {"bar_start": stamp.isoformat(), "close": close}
    if latest and volume is not None:
        latest["volume"] = volume
    # With no usable bar at all, keep only the flag; main() turns it into a missing bar.
    if bad_close:
        return (latest or {}) | {"bad_close": True}
    return latest


async def fetch(client, symbol, cutoff):
    response = await client.get_bars(
        symbol.replace("-", "."),  # Public writes class shares with a period.
        BarPeriod.DAY,
        aggregation=BarAggregation.ONE_MINUTE,
        trading_session_toggle=TradingSessionToggle.REGULAR_HOURS,
    )
    return completed_bar(response.regular_market.bars, cutoff)


async def fetch_extra(client, symbol, cutoff):
    """Leave an extra ticker Public cannot answer without a price; rate limits still stop all."""
    try:
        return await fetch(client, symbol, cutoff)
    except Exception as error:
        if getattr(error, "status_code", None) == HTTPStatus.TOO_MANY_REQUESTS:
            raise
        return None


async def fetch_all(client, symbols, cutoff, extras=()):
    """Fetch every symbol at once: the request pacing alone sets the speed.

    Waiting for groups to finish let a slow provider use up the five-minute sweep.
    The first failure cancels the requests that have not finished.
    """
    jobs = [asyncio.create_task(fetch(client, symbol, cutoff)) for symbol in symbols]
    # Last in line, so the request pacing never makes a listed stock wait for an extra one.
    jobs += [asyncio.create_task(fetch_extra(client, symbol, cutoff)) for symbol in extras]
    try:
        results = await asyncio.gather(*jobs)
    finally:
        for job in jobs:
            job.cancel()
        await asyncio.gather(*jobs, return_exceptions=True)
    return dict(zip([*symbols, *extras], results, strict=True))


async def stop_on_throttle(response):
    if response.status_code == HTTPStatus.TOO_MANY_REQUESTS:
        message = "Public rate limited the collector."
        raise APIError(message, response.status_code)


async def collect(secret, symbols, cutoff, extras=()):
    pace_lock = asyncio.Lock()
    next_request = 0.0
    interval = request_interval()

    async def pace_request(_request):
        nonlocal next_request
        # Count authentication and SDK retries against the same request budget.
        async with pace_lock:
            await asyncio.sleep(max(0, next_request - time.monotonic()))
            next_request = time.monotonic() + interval

    async with (
        httpx.AsyncClient(
            timeout=10,
            follow_redirects=False,
            trust_env=False,
            event_hooks={"request": [pace_request], "response": [stop_on_throttle]},
        ) as http,
        AsyncPublicApiClient(
            ApiKeyAuthConfig(secret, validity_minutes=60),
            http_client=http,
        ) as client,
    ):
        await client.auth_manager.refresh_token_if_needed()
        return await fetch_all(client, symbols, cutoff, extras)


def stored_secret():
    if sys.platform != "win32":
        return None
    from keyring.backends.Windows import WinVaultKeyring  # noqa: PLC0415 -- Windows-only dependency.

    return WinVaultKeyring().get_password("stock-vision.public.com", "public-api")


def split_extras(bars, extras):
    """Take the extra tickers out of ``bars``, so the list is judged on its own."""
    found = {symbol: bars.pop(symbol) for symbol in extras}
    for bar in found.values():
        if bar:
            bar.pop("bad_close", None)  # The day's data-quality record covers the list only.
    return {symbol: bar or None for symbol, bar in found.items()}


def main():
    parser = argparse.ArgumentParser(description=__doc__, fromfile_prefix_chars="@")
    parser.add_argument("symbols", nargs="+", help="Tickers or @file with one ticker per line")
    parser.add_argument(
        "--cutoff",
        type=datetime.fromisoformat,
        help="Completed bar cutoff as an ISO 8601 minute with a UTC offset",
    )
    parser.add_argument(
        "--extra",
        nargs="+",
        default=[],
        help="Tickers reported apart, whose failures never fail the run",
    )
    args = parser.parse_args()
    symbols = list(dict.fromkeys(s.strip().upper() for s in args.symbols))
    extras = [s for s in dict.fromkeys(s.strip().upper() for s in args.extra) if s not in symbols]
    if any(not re.fullmatch(r"[A-Z0-9]+(?:[.-][A-Z0-9]+)?", s) for s in symbols + extras):
        parser.error("Expected equity ticker symbols.")
    try:
        secret = os.getenv("PUBLIC_SECRET_KEY") or stored_secret()
        if not secret:
            if sys.platform == "win32":
                parser.error("Save your key in Windows Credential Manager using the setup guide.")
            with catch_warnings():
                simplefilter("error", GetPassWarning)
                secret = getpass("Public.com secret key: ")
        if not secret:
            parser.error("A Public.com secret key is required.")
        current_minute = datetime.now(UTC).replace(second=0, microsecond=0)
        cutoff = args.cutoff or current_minute
        if (
            cutoff.utcoffset() is None
            or cutoff.second
            or cutoff.microsecond
            or cutoff > current_minute
        ):
            parser.error("The cutoff must be a completed minute with a UTC offset.")
        cutoff = cutoff.astimezone(UTC)
        bars = asyncio.run(collect(secret, symbols, cutoff, extras))
        extra_bars = split_extras(bars, extras)
        bad = [symbol for symbol, bar in bars.items() if bar and bar.pop("bad_close", False)]
        bars = {symbol: bar or None for symbol, bar in bars.items()}
        report = {"cutoff": cutoff.isoformat(), "bars": bars} | ({"bad_close": bad} if bad else {})
        if extras:
            report["extra"] = extra_bars
        print(json.dumps(report, allow_nan=False))
    except APIError as error:
        message = (
            f"Public returned HTTP {error.status_code}."
            if error.status_code
            else "Public request failed."
        )
        print(message, file=sys.stderr)
        return 1
    except (EOFError, GetPassWarning):
        print("Use an interactive terminal or supply PUBLIC_SECRET_KEY locally.", file=sys.stderr)
        return 1
    except (OSError, TypeError, ValueError):
        print("Public request failed or returned an invalid response.", file=sys.stderr)
        return 1
    return int(not any(bars.values()))


if __name__ == "__main__":
    raise SystemExit(main())
