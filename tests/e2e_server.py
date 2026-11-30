# ruff: noqa: INP001 -- Test server runs as a standalone script.
from datetime import UTC, datetime, timedelta

import uvicorn

from stock_vision.main import app
from stock_vision.stocks.schemas import StockDataset
from stock_vision.stocks.snapshots import IntradaySnapshots, PriceBars
from stock_vision.stocks.source import load_sample_stocks


def paginated_sample() -> StockDataset:
    sample = load_sample_stocks()
    # Extend the six packaged rows past the browser's 50-row page boundary.
    extra = tuple(
        sample.items[0].model_copy(update={"symbol": f"TEST{index:02d}"}) for index in range(1, 46)
    )
    return StockDataset(
        provenance="synthetic-fixture",
        source_name="Offline synthetic test universe",
        items=sample.items + extra[:-1] + (extra[-1].model_copy(update={"sector": "Utilities"}),),
    )


if __name__ == "__main__":
    reference = paginated_sample()
    end = datetime(2026, 11, 24, 15, tzinfo=UTC)
    now = end
    snapshots = IntradaySnapshots(
        reference,
        provenance="synthetic-fixture",
        source_name="Offline synthetic test universe",
        max_age=timedelta(minutes=5),
        clock=lambda: now,
    )
    closes = {stock.symbol: stock.price for stock in reference.items}
    if not snapshots.refresh(end, lambda minute: PriceBars("1m", minute, closes)):
        message = "Unable to publish the browser test snapshot."
        raise RuntimeError(message)
    now += timedelta(minutes=6)
    app.dependency_overrides[load_sample_stocks] = snapshots.read
    uvicorn.run(app, host="127.0.0.1", port=8000)
