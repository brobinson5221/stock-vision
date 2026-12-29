# ruff: noqa: INP001 -- Standalone private snapshot publisher for the collector.
"""Publish passing S&P 500 sweeps to the owner-only Supabase schema."""

import json
import ssl
from contextlib import suppress
from datetime import datetime, timedelta
from os import getenv
from time import monotonic
from typing import NamedTuple
from urllib.parse import unquote, urlsplit

DSN_ENV = "STOCK_VISION_PUBLISH_DSN"
CA_ENV = "STOCK_VISION_PUBLISH_CA"
BUDGET_SECONDS = 10
MINUTE = timedelta(minutes=1)
DAY_STATUSES = ("collecting", "start_window_missed", "universe_invalid")


class Session(NamedTuple):
    opened: datetime
    closed: datetime
    universe_sha256: str


def build_payload(bars, cutoff, fresh, session):
    """Keep each close with its own bar end; a bar outside the session becomes missing."""
    rows = []
    for symbol in sorted(bars):
        bar = bars[symbol]
        end = datetime.fromisoformat(bar["bar_start"]) + MINUTE if bar else None
        if end is None or not session.opened < end <= cutoff:
            rows.append({"symbol": symbol, "close": None, "bar_end": None})
        else:
            rows.append({"symbol": symbol, "close": bar["close"], "bar_end": end.isoformat()})
    return {
        "session_date": session.opened.date().isoformat(),
        "session_open": session.opened.isoformat(),
        "session_close": session.closed.isoformat(),
        "cutoff": cutoff.isoformat(),
        "universe_sha256": session.universe_sha256,
        "fresh": fresh,
        "rows": rows,
    }


def build_volumes(payload, bars):
    """Total volume by symbol, only for the symbols whose price the snapshot kept."""
    return {
        row["symbol"]: bars[row["symbol"]]["volume"]
        for row in payload["rows"]
        if row["close"] is not None and "volume" in bars[row["symbol"]]
    }


def connector(dsn, ca_path):
    """Return a function that opens a verified TLS connection as the writer role."""
    import pg8000.native  # noqa: PLC0415 -- Only the publishing worker needs the driver.

    parts = urlsplit(dsn)
    if parts.scheme not in ("postgres", "postgresql") or not parts.hostname or not parts.username:
        message = "Publish DSN must be a postgresql:// URL with a user and host."
        raise ValueError(message)
    context = ssl.create_default_context(cafile=ca_path)

    def connect(timeout):
        return pg8000.native.Connection(
            unquote(parts.username),
            host=parts.hostname,
            port=parts.port or 5432,
            database=parts.path.lstrip("/") or "postgres",
            password=unquote(parts.password or ""),
            ssl_context=context,
            timeout=timeout,
            application_name="stock-vision-collector",
        )

    return connect


class Publisher:
    """Write one snapshot per passing sweep; failures never fail the sweep."""

    def __init__(self, connect, *, clock=monotonic, budget=BUDGET_SECONDS):
        self._connect = connect
        self._clock = clock
        self._budget = budget

    session = staticmethod(Session)

    @classmethod
    def from_env(cls) -> Publisher | None:
        dsn = getenv(DSN_ENV)
        if not dsn:
            return None
        return cls(connector(dsn, getenv(CA_ENV) or None))

    def publish_sweep(self, bars, cutoff, fresh, session):
        deadline = self._clock() + self._budget
        payload = build_payload(bars, cutoff, fresh, session)
        record = self.publish(payload, deadline)
        volumes = build_volumes(payload, bars)
        if record["publish"] != "failed" and volumes:
            # A separate write within the same budget: the prices are already stored.
            stored = self._call(
                "SELECT private_prices.publish_volume("
                "CAST(:day AS date), CAST(:cutoff AS timestamptz), CAST(:volumes AS jsonb))",
                deadline,
                day=payload["session_date"],
                cutoff=payload["cutoff"],
                volumes=json.dumps(volumes),
            )
            if "reason" in stored:
                record["volume"] = stored["reason"]
        return record

    def publish(self, payload, deadline=None):
        result = self._call(
            "SELECT private_prices.publish_snapshot(CAST(:payload AS jsonb))",
            deadline,
            payload=json.dumps(payload, allow_nan=False),
        )
        return {"publish": result.get("result", "failed"), "cutoff": payload["cutoff"]} | (
            {"reason": result["reason"]} if "reason" in result else {}
        )

    def record_day(self, day, status):
        if status not in DAY_STATUSES:
            message = f"Unknown collector day status: {status}"
            raise ValueError(message)
        result = self._call(
            "SELECT private_prices.record_collector_day(CAST(:day AS date), :status)",
            day=day.isoformat(),
            status=status,
        )
        return {"collector_day": status, "date": day.isoformat()} | (
            {"reason": result["reason"]} if "reason" in result else {}
        )

    def sweep_counts(self, first, last):
        """Return stored sweeps and day status by date, or None if unavailable."""
        result = self._call(
            "SELECT private_prices.sweep_counts(CAST(:first AS date), CAST(:last AS date))",
            first=first.isoformat(),
            last=last.isoformat(),
        )
        return json.loads(result["result"]) if "result" in result else None

    def morning_brief(self, day):
        """Return the moves stored before ``day``, or None if unavailable."""
        result = self._call(
            "SELECT private_prices.morning_brief(CAST(:day AS date))",
            day=day.isoformat(),
        )
        return json.loads(result["result"]) if "result" in result else None

    def record_email(self, report, day, sent):
        """Record whether an email went out; return the failure reason, if any."""
        result = self._call(
            "SELECT private_prices.record_email(:report, CAST(:day AS date), "
            "CAST(:sent AS boolean))",
            report=report,
            day=day.isoformat(),
            sent=str(sent).lower(),
        )
        return result.get("reason")

    def snapshot_symbols(self):
        """Return the newest snapshot's tickers, or None if unavailable."""
        result = self._call("SELECT private_prices.snapshot_symbols()")
        return json.loads(result["result"]) if "result" in result else None

    def due_price_alerts(self, previous=""):
        """Return the owner's reached alerts, or None if unavailable.

        Percent and sector moves are measured from ``previous``, the session before today.
        """
        result = self._call(
            "WITH given AS MATERIALIZED"
            " (SELECT set_config('stock_vision.previous_session', :previous, true))"
            " SELECT private_prices.due_price_alerts()::text FROM given",
            previous=previous,
        )
        return json.loads(result["result"]) if "result" in result else None

    def mark_price_alerts(self, delivered):
        """Record delivered notifications so they are not sent again."""
        self._call(
            "SELECT private_prices.mark_price_alerts(CAST(:delivered AS jsonb))::text",
            delivered=json.dumps(delivered, allow_nan=False),
        )

    def due_filter_alerts(self):
        """Return the newly matched saved filters, or None if unavailable."""
        result = self._call("SELECT private_prices.due_filter_alerts()::text")
        return json.loads(result["result"]) if "result" in result else None

    def mark_filter_alerts(self, delivered):
        """Record delivered filter notifications so they are not sent again."""
        self._call(
            "SELECT private_prices.mark_filter_alerts(CAST(:delivered AS jsonb))::text",
            delivered=json.dumps(delivered, allow_nan=False),
        )

    def weekend_recap(self, first, last):
        """Return the week's moves, or None if unavailable."""
        result = self._call(
            "SELECT private_prices.weekend_recap(CAST(:first AS date), CAST(:last AS date))",
            first=first.isoformat(),
            last=last.isoformat(),
        )
        return json.loads(result["result"]) if "result" in result else None

    def monthly_recap(self, first, last):
        """Return the month's moves, or None if unavailable."""
        result = self._call(
            "SELECT private_prices.monthly_recap(CAST(:first AS date), CAST(:last AS date))",
            first=first.isoformat(),
            last=last.isoformat(),
        )
        return json.loads(result["result"]) if "result" in result else None

    def publish_fundamentals(self, rows):
        """Store the answered symbols' fundamentals; return 'published' or a failure reason."""
        result = self._call(
            "SELECT private_prices.publish_fundamentals(CAST(:payload AS jsonb))",
            payload=json.dumps(rows, allow_nan=False),
        )
        return result.get("result") or result.get("reason", "failed")

    def stale_analyst_symbols(self, wanted):
        """Return the tickers whose analyst counts are oldest, or None if unavailable."""
        result = self._call(
            "SELECT private_prices.stale_analyst_symbols(CAST(:wanted AS integer))",
            wanted=str(wanted),
        )
        return json.loads(result["result"]) if "result" in result else None

    def publish_analyst_ratings(self, rows):
        """Store the answered symbols' analyst counts; return 'published' or a failure reason."""
        result = self._call(
            "SELECT private_prices.publish_analyst_ratings(CAST(:payload AS jsonb))",
            payload=json.dumps(rows, allow_nan=False),
        )
        return result.get("result") or result.get("reason", "failed")

    def publish_news(self, rows):
        """Store the answered symbols' headlines; return 'published' or a failure reason."""
        result = self._call(
            "SELECT private_prices.publish_news(CAST(:payload AS jsonb))",
            payload=json.dumps(rows, allow_nan=False),
        )
        return result.get("result") or result.get("reason", "failed")

    def publish_filings(self, rows):
        """Store the answered symbols' filings; return 'published' or a failure reason."""
        result = self._call(
            "SELECT private_prices.publish_filings(CAST(:payload AS jsonb))",
            payload=json.dumps(rows, allow_nan=False),
        )
        return result.get("result") or result.get("reason", "failed")

    def publish_insiders(self, rows):
        """Store the answered symbols' insider trades; return 'published' or a failure reason."""
        result = self._call(
            "SELECT private_prices.publish_insiders(CAST(:payload AS jsonb))",
            payload=json.dumps(rows, allow_nan=False),
        )
        return result.get("result") or result.get("reason", "failed")

    def publish_surprises(self, rows):
        """Store the asked symbols' past quarters; return 'published' or a failure reason."""
        result = self._call(
            "SELECT private_prices.publish_surprises(CAST(:payload AS jsonb))",
            payload=json.dumps(rows, allow_nan=False),
        )
        return result.get("result") or result.get("reason", "failed")

    def publish_companies(self, rows):
        """Store the answered symbols' company details; return 'published' or a failure reason."""
        result = self._call(
            "SELECT private_prices.publish_companies(CAST(:payload AS jsonb))",
            payload=json.dumps(rows, allow_nan=False),
        )
        return result.get("result") or result.get("reason", "failed")

    def publish_splits(self, rows):
        """Replace the stored splits; return 'published' or a failure reason."""
        result = self._call(
            "SELECT private_prices.publish_splits(CAST(:payload AS jsonb))",
            payload=json.dumps(rows, allow_nan=False),
        )
        return result.get("result") or result.get("reason", "failed")

    def publish_dividends(self, rows):
        """Replace the stored dividends; return 'published' or a failure reason."""
        result = self._call(
            "SELECT private_prices.publish_dividends(CAST(:payload AS jsonb))",
            payload=json.dumps(rows, allow_nan=False),
        )
        return result.get("result") or result.get("reason", "failed")

    def publish_indexes(self, rows):
        """Replace the stored index funds; return 'published' or a failure reason."""
        result = self._call(
            "SELECT private_prices.publish_indexes(CAST(:payload AS jsonb))",
            payload=json.dumps(rows, allow_nan=False),
        )
        return result.get("result") or result.get("reason", "failed")

    def publish_earnings(self, payload):
        """Replace the stored earnings window; return 'published' or a failure reason."""
        result = self._call(
            "SELECT private_prices.publish_earnings(CAST(:payload AS jsonb))",
            payload=json.dumps(payload, allow_nan=False),
        )
        return result.get("result") or result.get("reason", "failed")

    def publish_price_check(self, verdicts):
        """Store which checked tickers differ; return the failure reason, if any."""
        result = self._call(
            "SELECT private_prices.publish_price_check(CAST(:payload AS jsonb))",
            payload=json.dumps(verdicts),
        )
        return result.get("reason")

    def _call(self, sql, deadline=None, **params: str):
        import pg8000.exceptions  # noqa: PLC0415 -- Imported with the driver.

        if deadline is None:
            deadline = self._clock() + self._budget
        reason = "timeout"
        # A lost acknowledgment is safe to retry: the database treats a replay as a duplicate.
        for _attempt in range(2):
            remaining = deadline - self._clock()
            if remaining <= 0:
                break
            connection = None
            try:
                connection = self._connect(remaining)
                rows = connection.run(sql, **params)
            except pg8000.exceptions.DatabaseError:
                return {"reason": "rejected"}
            except pg8000.exceptions.InterfaceError, OSError, TimeoutError:
                reason = "connection"
                continue
            finally:
                if connection is not None:
                    with suppress(pg8000.exceptions.InterfaceError, OSError):
                        connection.close()
            value = rows[0][0] if rows else None
            return {"result": value} if isinstance(value, str) else {}
        return {"reason": reason}
