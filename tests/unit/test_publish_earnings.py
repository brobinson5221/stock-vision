# ruff: noqa: INP001, S101 -- Offline tests for the private earnings job.
import sys
from datetime import date
from pathlib import Path

import httpx
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
import publish_earnings

WEDNESDAY = date(2026, 12, 16)
CALLS = 14


def collect(handler):
    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        return publish_earnings.collect(client, ("AAA", "BBB"), WEDNESDAY, lambda _seconds: None)


def reply(*entries):
    return httpx.Response(200, json={"earningsCalendar": list(entries)})


def test_asks_each_day_of_two_weeks_and_keeps_known_tickers():
    days = []

    def handler(request):
        day = request.url.params["from"]
        days.append(day)
        entries = {
            "2026-12-15": [
                {"symbol": "BBB", "date": day, "hour": "bmo"},
                {"symbol": "ZZZ", "date": day, "hour": "amc"},
                {"symbol": "AAA", "date": "2027-01-01", "hour": "amc"},
            ],
            "2026-12-27": [{"symbol": "AAA", "date": day, "hour": "later"}],
        }
        return reply(*entries.get(day, []))

    payload = collect(handler)
    assert (len(days), payload["from"], payload["to"]) == (CALLS, "2026-12-14", "2026-12-27")
    assert payload["rows"] == [
        {"symbol": "BBB", "date": "2026-12-15", "hour": "bmo"},
        {"symbol": "AAA", "date": "2026-12-27", "hour": ""},
    ]


@pytest.mark.parametrize(
    "bad",
    [httpx.Response(500), httpx.Response(200, json={}), httpx.Response(200, json=[])],
)
def test_one_unanswered_day_publishes_nothing(bad):
    assert collect(lambda _request: bad) is None


@pytest.mark.parametrize("status", [401, 403])
def test_refused_key_stops_at_once(status):
    with pytest.raises(PermissionError):
        collect(lambda _request: httpx.Response(status))
