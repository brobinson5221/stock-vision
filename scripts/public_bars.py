# ruff: noqa: INP001 -- Standalone private collector.
"""Fetch private, regular-session one-minute bars from Public."""

import argparse
import json
import os
import re
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from http import HTTPStatus
from http.client import HTTPException, HTTPSConnection
from math import isfinite


class PublicError(Exception):
    pass


def request(path, token):
    connection = HTTPSConnection("api.public.com", timeout=10)
    headers = {"Authorization": f"Bearer {token}"}
    try:
        connection.request("GET", path, headers=headers)
        response = connection.getresponse()
        if response.status != HTTPStatus.OK:
            # Provider errors can contain request details. Only expose the status.
            message = f"Public returned HTTP {response.status}."
            raise PublicError(message)
        return json.load(response)
    finally:
        connection.close()


def completed_bar(payload, cutoff):
    rows = (payload.get("regularMarket") or {}).get("bars") or []
    for row in reversed(rows):
        try:
            stamp = datetime.fromisoformat(row["timestamp"])
            close = float(row["close"])
        except (KeyError, TypeError, ValueError):
            continue
        if stamp.tzinfo is None:
            continue
        stamp = stamp.astimezone(UTC)
        if (
            stamp.date() == cutoff.date()
            and stamp < cutoff
            and stamp.second == stamp.microsecond == 0
            and isfinite(close)
            and close > 0
        ):
            return {"bar_start": stamp.isoformat(), "close": close}
    return None


def fetch(symbol, token, cutoff):
    path = f"/userapigateway/historicdata/EQUITY/{symbol}/DAY/ONE_MINUTE"
    return completed_bar(
        request(path + "?tradingSessionToggle=REGULAR_HOURS", token),
        cutoff,
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__, fromfile_prefix_chars="@")
    parser.add_argument("symbols", nargs="+", help="Tickers or @file with one ticker per line")
    args = parser.parse_args()
    symbols = list(dict.fromkeys(s.strip().upper() for s in args.symbols))
    if any(not re.fullmatch(r"[A-Z0-9]+(?:[.-][A-Z0-9]+)?", s) for s in symbols):
        parser.error("Expected equity ticker symbols.")
    try:
        token = os.getenv("PUBLIC_ACCESS_TOKEN")
        if not token:
            parser.error("Set PUBLIC_ACCESS_TOKEN in your local shell.")
        cutoff = datetime.now(UTC).replace(second=0, microsecond=0)
        bars = {}
        with ThreadPoolExecutor(max_workers=4) as pool:
            for index in range(0, len(symbols), 4):
                launch = time.monotonic()
                batch = symbols[index : index + 4]
                jobs = {s: pool.submit(fetch, s, token, cutoff) for s in batch}
                bars.update((s, job.result()) for s, job in jobs.items())
                if index + 4 < len(symbols):
                    time.sleep(max(0, 1.1 - (time.monotonic() - launch)))
        print(json.dumps({"cutoff": cutoff.isoformat(), "bars": bars}, allow_nan=False))
    except PublicError as error:
        print(error, file=sys.stderr)
        return 1
    except (HTTPException, OSError, KeyError, ValueError):
        print("Public request failed or returned an invalid response.", file=sys.stderr)
        return 1
    return int(not any(bars.values()))


if __name__ == "__main__":
    raise SystemExit(main())
