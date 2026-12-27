# ruff: noqa: INP001, S101 -- Offline tests for the private stock split job.
import sys
from datetime import date
from pathlib import Path

import httpx
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
import publish_splits

DAY = date(2026, 12, 16)
SYMBOLS = ("AAA", "BRK-B")


def split(symbol, ex_date="2026-12-15", old=1, new=4):
    return {"symbol": symbol, "ex_date": ex_date, "old_rate": old, "new_rate": new}


def reply(forward=(), reverse=(), after=None):
    body = {"forward_splits": list(forward), "reverse_splits": list(reverse)}
    return httpx.Response(200, json={"corporate_actions": body, "next_page_token": after})


def collect(handler):
    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        return publish_splits.collect(client, SYMBOLS, DAY)


def test_keeps_known_stocks_inside_the_window_across_pages():
    asked = []

    def handler(request):
        asked.append(request.url.params)
        if "page_token" not in request.url.params:
            return reply([split("AAA"), split("ZZZ"), split("AAA", "2027-03-01")], after="next")
        # One announced, one older than the stored history, and a repeat of page one.
        return reply(
            [split("AAA")],
            [split("BRK.B", "2026-12-26", 10, 1), split("BRK.B", "2026-09-01")],
        )

    assert collect(handler) == [split("AAA"), split("BRK-B", "2026-12-26", 10, 1)]
    assert asked[0]["symbols"] == "AAA,BRK.B"
    assert [params.get("page_token") for params in asked] == [None, "next"]


def test_no_splits_is_an_answer_not_a_failure():
    empty = {"corporate_actions": {}, "next_page_token": None}
    assert collect(lambda _request: httpx.Response(200, json=empty)) == []


@pytest.mark.parametrize(
    "answer",
    [
        httpx.Response(500),
        httpx.Response(429),
        httpx.Response(302, headers={"location": "https://example.test/"}),
        httpx.Response(200, text="<html>"),
        httpx.Response(200, json={}),
        httpx.Response(200, json=[]),
        httpx.Response(200, json={"corporate_actions": None}),
        httpx.Response(200, json={"corporate_actions": []}),
        httpx.Response(200, json={"corporate_actions": {"forward_splits": [None]}}),
        reply([split("AAA", old=0)]),
        reply([split("AAA", new="4")]),
        reply([split("AAA", new=True)]),
        reply([split("AAA", "December 15")]),
        reply([{"symbol": "AAA"}]),
        reply(after="again"),  # Pages that never end.
    ],
)
def test_an_answer_that_cannot_be_trusted_publishes_nothing(answer):
    assert collect(lambda _request: answer) is None


def test_a_lost_connection_publishes_nothing():
    def handler(request):
        message = "down"
        raise httpx.ConnectError(message, request=request)

    assert collect(handler) is None


@pytest.mark.parametrize("status", [401, 403])
def test_refused_key_stops_at_once(status):
    with pytest.raises(PermissionError):
        collect(lambda _request: httpx.Response(status))


class Publisher:
    def __init__(self, symbols):
        self.symbols = symbols

    def snapshot_symbols(self):
        return self.symbols


def test_without_stored_tickers_nothing_is_asked():
    assert publish_splits.run("id", "secret", Publisher(None), DAY) == "no_tickers"
