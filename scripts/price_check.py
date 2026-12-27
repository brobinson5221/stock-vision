# ruff: noqa: INP001 -- Standalone private check, run by the collector.
"""Compare a few collected closes with Alpaca's free consolidated bars. Logs counts only."""

import json
from datetime import datetime, timedelta
from urllib.parse import urlencode
from urllib.request import Request

URL = "https://data.alpaca.markets/v2/stocks/bars"
SAMPLE = 20
# The free plan answers for the consolidated (SIP) feed only 15 minutes after the fact.
DELAY = timedelta(minutes=16)
# Both sides price the same minute, so a gap this wide is worth a look.
TOLERANCE = 0.01
TIMEOUT_SECONDS = 10


class PriceCheck:
    """Hold a small sample of each passing sweep until the free feed can answer for it."""

    def __init__(self, key_id, secret, open_url):
        self._headers = {"APCA-API-KEY-ID": key_id, "APCA-API-SECRET-KEY": secret}
        self._open = open_url
        self._pending = []
        self._offset = 0

    def keep(self, bars):
        """Sample the next tickers in turn, so a day of sweeps covers the whole list."""
        priced = sorted(symbol for symbol, bar in bars.items() if bar is not None)
        if not priced:
            return
        picked = [priced[(self._offset + n) % len(priced)] for n in range(min(SAMPLE, len(priced)))]
        self._offset += len(picked)
        self._pending.append(
            {
                symbol: (datetime.fromisoformat(bars[symbol]["bar_start"]), bars[symbol]["close"])
                for symbol in picked
            },
        )

    def due(self, current):
        """Return the oldest sample the free feed can answer for, or None."""
        if not self._pending:
            return None
        newest = max(stamp for stamp, _ in self._pending[0].values())
        return self._pending.pop(0) if newest <= current - DELAY else None

    def compare(self, sample):
        stamps = [stamp for stamp, _ in sample.values()]
        query = urlencode(
            {
                "symbols": ",".join(symbol.replace("-", ".") for symbol in sample),
                "timeframe": "1Min",
                "start": min(stamps).isoformat(),
                "end": max(stamps).isoformat(),
                "limit": 10000,
                "adjustment": "raw",
                "feed": "sip",
            },
        )
        request = Request(f"{URL}?{query}", headers=self._headers)  # noqa: S310 -- Fixed https URL.
        with self._open(request, timeout=TIMEOUT_SECONDS) as response:
            found = json.load(response)["bars"]
        verdicts = []
        for symbol, (stamp, close) in sample.items():
            for bar in found.get(symbol.replace("-", "."), []):
                if datetime.fromisoformat(bar["t"]) == stamp:
                    verdicts.append(
                        {
                            "symbol": symbol,
                            "bar_start": stamp.isoformat(),
                            "differs": abs(close / bar["c"] - 1) > TOLERANCE,
                        },
                    )
                    break
        compared = len(verdicts)
        differed = sum(verdict["differs"] for verdict in verdicts)
        return {
            # Nothing to compare says nothing about our prices, so it is not "ok".
            "price_check": "flagged" if differed else "ok" if compared else "empty",
            "compared": compared,
            "differed": differed,
            "unmatched": len(sample) - compared,
            # Names tickers: the caller takes it out before logging.
            "_verdicts": verdicts,
        }
