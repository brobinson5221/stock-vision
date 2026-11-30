from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, timedelta
from threading import Lock
from typing import TYPE_CHECKING

from pydantic import ValidationError

from stock_vision.stocks.schemas import Stock, StockDataset

if TYPE_CHECKING:
    from collections.abc import Callable, Mapping
    from datetime import datetime


@dataclass(frozen=True)
class PriceBars:
    interval: str
    end: datetime
    closes: Mapping[str, float]


class IntradaySnapshots:
    def __init__(
        self,
        reference: StockDataset,
        *,
        provenance: str,
        source_name: str,
        max_age: timedelta,
        clock: Callable[[], datetime],
    ) -> None:
        self._reference = reference
        self._provenance = provenance
        self._source_name = source_name
        self._max_age = max_age
        self._clock = clock
        # shortcut: snapshots are process-local, use shared storage before adding workers.
        self._snapshot: StockDataset | None = None
        self._snapshot_lock = Lock()
        self._refresh_lock = Lock()

    def read(self) -> StockDataset:
        with self._snapshot_lock:
            snapshot = self._snapshot
        if snapshot is None:
            return self._reference
        if snapshot.as_of is not None and self._clock() - snapshot.as_of > self._max_age:
            return snapshot.model_copy(update={"stale": True})
        return snapshot

    def refresh(self, end: datetime, fetch: Callable[[datetime], PriceBars | None]) -> bool:
        """Publish a complete minute. A later call can retry an unsuccessful refresh."""
        if end.utcoffset() is None or not self._refresh_lock.acquire(blocking=False):
            return False
        try:
            end = end.astimezone(UTC)
            with self._snapshot_lock:
                previous_end = self._snapshot.as_of if self._snapshot is not None else None
            if (
                end.second
                or end.microsecond
                or (previous_end is not None and end <= previous_end)
                or not self._is_current(end)
            ):
                return False

            bars = fetch(end)
            if bars is None or bars.interval != "1m" or bars.end != end:
                return False
            items = tuple(
                Stock.model_validate(stock.model_dump() | {"price": bars.closes.get(stock.symbol)})
                for stock in self._reference.items
            )
            if not items or not self._is_current(end):
                return False
            snapshot = StockDataset(
                provenance=self._provenance,
                source_name=self._source_name,
                as_of=end,
                stale=False,
                items=items,
            )
        except TimeoutError, ValidationError:
            return False
        else:
            with self._snapshot_lock:
                self._snapshot = snapshot
            return True
        finally:
            self._refresh_lock.release()

    def _is_current(self, end: datetime) -> bool:
        return timedelta(0) <= self._clock() - end <= self._max_age
