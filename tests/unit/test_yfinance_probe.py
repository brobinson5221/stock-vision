# ruff: noqa: INP001, S101 -- Pytest module.

from datetime import UTC, datetime, timedelta
from pathlib import Path
from runpy import run_path
from unittest.mock import Mock

probe_path = Path(__file__).resolve().parents[2] / "scripts/probe_yfinance.py"
collect = run_path(str(probe_path))["collect"]


def test_probe_keeps_only_valid_closes_for_the_requested_minute():
    end = datetime(2026, 11, 30, 14, 31, tzinfo=UTC)
    start = end - timedelta(minutes=1)
    download = Mock(
        return_value={
            ("AAPL", "Close"): {start: 100, end: 101},
            ("CHCO", "Close"): {start - timedelta(minutes=1): 55},
            ("GFF", "Close"): {start: float("nan")},
        },
    )

    report = collect(("AAPL", "CHCO", "GFF", "MSFT"), end, download)

    assert report["closes"] == {"AAPL": 100.0}
    assert report["missing"] == ["CHCO", "GFF", "MSFT"]
    assert report["bar_end"] == end.isoformat()
    assert datetime.fromisoformat(report["observed_at"]).utcoffset() == timedelta(0)
    assert download.call_count == 1
    assert download.call_args.kwargs["interval"] == "1m"
    assert download.call_args.kwargs["start"] == start
    assert download.call_args.kwargs["end"] == end
    assert download.call_args.kwargs["auto_adjust"] is False
    assert download.call_args.kwargs["prepost"] is False


def test_probe_reports_every_symbol_missing_when_download_returns_no_data():
    end = datetime(2026, 11, 30, 14, 31, tzinfo=UTC)

    report = collect(("AAPL", "CHCO"), end, Mock(return_value=None))

    assert report["closes"] == {}
    assert report["missing"] == ["AAPL", "CHCO"]
