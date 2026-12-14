# /// script
# requires-python = ">=3.15"
# dependencies = ["yfinance==1.8.0"]
# ///
import argparse
import json
from datetime import UTC, datetime, timedelta
from math import isfinite
from numbers import Real


def minute_end(value: str) -> datetime:
    try:
        end = datetime.fromisoformat(value)
    except ValueError as error:
        message = "Use an ISO 8601 timestamp with a timezone."
        raise argparse.ArgumentTypeError(message) from error
    if end.tzinfo is None or end.second or end.microsecond:
        message = "Use a minute boundary with a timezone, for example 2026-11-30T14:31:00Z."
        raise argparse.ArgumentTypeError(message)
    return end.astimezone(UTC)


def collect(symbols, end, download):
    start = end - timedelta(minutes=1)
    bars = download(
        tickers=list(symbols),
        start=start,
        end=end,
        interval="1m",
        prepost=False,
        auto_adjust=False,
        group_by="ticker",
        ignore_tz=False,
        multi_level_index=True,
        threads=False,
        progress=False,
        timeout=10,
    )
    observed_at = datetime.now(UTC)
    closes = {}
    for symbol in symbols:
        prices = bars.get((symbol, "Close")) if bars is not None else None
        close = prices.get(start) if prices is not None else None
        if isinstance(close, Real) and isfinite(close) and close > 0:
            closes[symbol] = float(close)

    return {
        "source": "yfinance",
        "bar_start": start.isoformat(),
        "bar_end": end.isoformat(),
        "observed_at": observed_at.isoformat(),
        "closes": closes,
        "missing": [symbol for symbol in symbols if symbol not in closes],
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Fetch one completed Yahoo Finance minute bar.")
    parser.add_argument("symbols", nargs="+", help="List of U.S. ticker symbols")
    parser.add_argument(
        "--bar-end",
        type=minute_end,
        help="Defaults to the latest completed minute",
    )
    args = parser.parse_args()
    latest = datetime.now(UTC).replace(second=0, microsecond=0)
    end = args.bar_end or latest
    if end > latest:
        parser.error("The requested bar has not closed yet.")

    # Only the standalone probe installs yfinance.
    from yfinance import download  # noqa: PLC0415  # ty: ignore[import-not-found]

    symbols = tuple(dict.fromkeys(symbol.upper() for symbol in args.symbols))
    report = collect(symbols, end, download)
    print(json.dumps(report, allow_nan=False))
    return int(not report["closes"])


if __name__ == "__main__":
    raise SystemExit(main())
