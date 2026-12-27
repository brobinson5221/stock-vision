# ruff: noqa: INP001, S101 -- Offline tests for the private filings job.
import sys
from datetime import date
from pathlib import Path

import httpx
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
import publish_filings

DAY = date(2026, 12, 27)
THROTTLE_WAIT = 60


def filing(day=1, form="8-K", **changes: object):
    return {
        "form": form,
        "filedDate": f"2026-12-{day:02d} 00:00:00",
        "filingUrl": f"https://www.sec.gov/Archives/{form}/{day}",
    } | changes


def run(handler, symbols=("BBB", "AAA"), waits=None):
    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        record = ([] if waits is None else waits).append
        return publish_filings.collect(client, symbols, DAY, record)


def test_keeps_the_newest_company_filings(capsys):
    seen = []

    def handler(request):
        seen.append(dict(request.url.params))
        reports = [filing(day) for day in range(1, 8)]
        return httpx.Response(200, json=[filing(20, "4"), filing(21, "424B2"), *reports])

    rows = run(handler, ("BBB", "AA.B"))
    assert [row["symbol"] for row in rows] == ["AA.B", "BBB"]
    assert seen[0] == {"symbol": "AA-B", "from": "2025-11-22"}
    days = [item["filed"] for item in rows[0]["items"]]
    assert days == [f"2026-12-{day:02d}" for day in range(7, 2, -1)]
    assert set(rows[0]["items"][0]) == {"form", "filed", "url"}
    assert "BBB" not in capsys.readouterr().out


def test_asks_by_form_when_a_full_answer_hides_reports():
    def handler(request):
        form = request.url.params.get("form")
        if form is None:
            return httpx.Response(200, json=[filing(25, "424B2")] * 499 + [filing(9)])
        return httpx.Response(200, json=[filing({"10-K": 2, "10-Q": 3, "8-K": 9}[form], form)])

    (row,) = run(handler, ("AAA",))
    assert [item["form"] for item in row["items"]] == ["8-K", "10-Q", "10-K"]


def test_a_failed_follow_up_counts_as_no_answer():
    def handler(request):
        if "form" in request.url.params:
            return httpx.Response(500)
        return httpx.Response(200, json=[filing(25, "424B2")] * 500)

    assert run(handler, ("AAA",)) is None


@pytest.mark.parametrize(
    "bad",
    [
        "text",
        filing(form="4"),
        filing(form=["8-K"]),
        filing(filingUrl="javascript:alert(1)"),
        filing(filingUrl="https://www.sec.gov.example.test/a"),
        filing(filingUrl="https://www.sec.gov/" + "a" * 1000),
        filing(filingUrl="https://www.sec.gov/a\0"),
        filing(filedDate="soon"),
        filing(filedDate=None),
    ],
)
def test_skips_a_row_it_cannot_show(bad):
    assert publish_filings.to_item(bad) is None


@pytest.mark.parametrize(
    "reply",
    [httpx.Response(500), httpx.Response(200, json=[]), httpx.Response(200, json={"error": "x"})],
)
def test_keeps_stored_filings_when_too_little_comes_back(reply):
    assert run(lambda _request: reply) is None


def test_refused_key_stops_at_once():
    with pytest.raises(PermissionError):
        run(lambda _request: httpx.Response(403))


def test_retries_once_after_throttling():
    replies = iter([httpx.Response(429), httpx.Response(200, json=[filing()])])
    waits = []
    assert run(lambda _request: next(replies), ("AAA",), waits)
    assert THROTTLE_WAIT in waits
