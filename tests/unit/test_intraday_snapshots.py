# ruff: noqa: INP001, S101 -- Pytest module.

from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from threading import Event
from unittest.mock import Mock, call

import pytest

from stock_vision.stocks.snapshots import IntradaySnapshots, PriceBars
from stock_vision.stocks.source import load_sample_stocks

END = datetime(2026, 11, 30, 14, 31, tzinfo=UTC)
NEXT_END = END + timedelta(minutes=1)
MAX_AGE = timedelta(minutes=5)
CLOSES = {"DEMOA": 12, "DEMOB": 23}


def make_source():
    sample = load_sample_stocks()
    reference = sample.model_copy(update={"items": sample.items[:2]})
    clock = Mock(return_value=END)
    source = IntradaySnapshots(
        reference,
        provenance="synthetic-intraday",
        source_name="Offline intraday replay",
        max_age=MAX_AGE,
        clock=clock,
    )
    return reference, clock, source


@pytest.mark.parametrize(
    "bars",
    [
        None,
        PriceBars("1d", NEXT_END, CLOSES),
        PriceBars("1m", END, CLOSES),
        PriceBars("1m", NEXT_END, {"DEMOA": 99}),
        PriceBars("1m", NEXT_END, CLOSES | {"DEMOB": float("nan")}),
    ],
)
def test_ineligible_batch_leaves_the_previous_snapshot_in_place(bars):
    reference, clock, source = make_source()
    assert source.read() is reference
    assert source.refresh(END, Mock(return_value=PriceBars("1m", END, CLOSES)))
    previous = source.read()
    clock.return_value = NEXT_END

    assert not source.refresh(NEXT_END, Mock(return_value=bars))
    assert source.read() is previous
    assert [stock.price for stock in previous.items] == [12, 23]


def test_expired_snapshot_keeps_its_timestamp_and_allows_a_later_retry():
    _, clock, source = make_source()
    assert source.refresh(END, Mock(return_value=PriceBars("1m", END, CLOSES)))
    clock.return_value = END + MAX_AGE
    assert source.read().stale is False
    clock.return_value += timedelta(minutes=1)
    new_end = clock.return_value
    fetch = Mock(side_effect=[TimeoutError, PriceBars("1m", new_end, CLOSES)])

    assert not source.refresh(END, fetch)
    fetch.assert_not_called()
    assert not source.refresh(new_end, fetch)
    assert source.read().stale is True
    assert source.read().as_of == END

    assert source.refresh(new_end, fetch)
    assert source.read().stale is False
    assert source.read().as_of == new_end
    assert fetch.call_args_list == [call(new_end), call(new_end)]


def test_overlapping_refresh_preserves_read_access_without_a_second_fetch():
    reference, _, source = make_source()
    started, release = Event(), Event()

    def fetch(end):
        started.set()
        assert release.wait(timeout=5)
        return PriceBars("1m", end, CLOSES)

    overlapping_fetch = Mock()
    with ThreadPoolExecutor(max_workers=1) as pool:
        first = pool.submit(source.refresh, END, fetch)
        try:
            assert started.wait(timeout=5)
            assert source.read() is reference
            assert not source.refresh(END, overlapping_fetch)
            overlapping_fetch.assert_not_called()
        finally:
            release.set()
        assert first.result(timeout=5)

    assert source.read().as_of == END
    assert [stock.price for stock in source.read().items] == [12, 23]


def test_batch_expiring_while_fetching_never_replaces_the_previous_snapshot():
    _, clock, source = make_source()
    assert source.refresh(END, Mock(return_value=PriceBars("1m", END, CLOSES)))
    fetch = Mock()
    assert not source.refresh(NEXT_END, fetch)
    fetch.assert_not_called()
    clock.return_value = NEXT_END

    def slow_fetch(end):
        clock.return_value = end + MAX_AGE + timedelta(seconds=1)
        return PriceBars("1m", end, CLOSES)

    assert not source.refresh(NEXT_END, slow_fetch)
    assert source.read().as_of == END
