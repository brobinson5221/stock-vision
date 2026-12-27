# ruff: noqa: INP001, S101 -- Offline tests for the private dividends job.
import sys
from datetime import date
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
import publish_dividends

DAY = date(2026, 12, 28)


def item(symbol="AAA", ex_date="2027-01-06", **changes: object):
    return {
        "symbol": symbol,
        "ex_date": ex_date,
        "payable_date": "2027-01-31",
        "rate": 0.5,
        "special": False,
    } | changes


def reply(*items, more=None):
    body = {"corporate_actions": {"cash_dividends": list(items)}, "next_page_token": more}
    return httpx.Response(200, json=body)


def collect(handler):
    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        return publish_dividends.collect(client, ("AAA", "BRK-B"), DAY)


def test_keeps_listed_stocks_upcoming_dividends_across_pages():
    asked = []

    def handler(request):
        asked.append(dict(request.url.params))
        if "page_token" not in request.url.params:
            return reply(
                item(ex_date="2026-12-27"),  # Already past.
                item("ZZZ", rate="junk"),  # Not on the list, so its damage is ignored.
                item("BRK.B", payable_date=None),
                more="p2",
            )
        return reply(item(ex_date="2026-12-28"), item(), item(), item(rate=0))

    rows = collect(handler)
    assert asked[0]["symbols"] == "AAA,BRK.B"
    assert (asked[0]["start"], asked[0]["types"]) == ("2026-12-28", "cash_dividend")
    assert [(row["symbol"], row["ex_date"], row["payable_date"]) for row in rows] == [
        ("AAA", "2026-12-28", "2027-01-31"),
        ("AAA", "2027-01-06", "2027-01-31"),
        ("BRK-B", "2027-01-06", None),
    ]


@pytest.mark.parametrize(
    "bad",
    [
        httpx.Response(429),
        httpx.Response(500),
        httpx.Response(302, headers={"location": "https://example.test"}),
        httpx.Response(200, content=b'{"corporate_actions": '),
        httpx.Response(200, json=[]),
        httpx.Response(200, json=None),
        httpx.Response(200, json={}),
        httpx.Response(200, json={"corporate_actions": None, "next_page_token": None}),
        httpx.Response(200, json={"corporate_actions": []}),
        # A cut-off reply without the paging field must not count as complete.
        httpx.Response(200, json={"corporate_actions": {"cash_dividends": [item()]}}),
        httpx.Response(200, json={"corporate_actions": {"cash_dividends": 5}}),
        reply("text"),
        reply(item(ex_date=None)),
        reply(item(ex_date="2027-02-30")),
        reply(item(ex_date="soon")),
        reply(item(payable_date="never")),
        reply(item(payable_date=5)),
        reply(item(rate="1.00")),
        reply(item(rate=True)),
        reply(item(rate=-1)),
        reply(item(special="no")),
        httpx.Response(
            200,
            content=b'{"corporate_actions": {"cash_dividends": [{"symbol": "AAA", "ex_date":'
            b' "2027-01-06", "rate": NaN, "special": false}]}, "next_page_token": null}',
        ),
    ],
)
def test_a_damaged_answer_publishes_nothing(bad):
    assert collect(lambda _request: bad) is None


def test_a_timeout_on_the_second_page_publishes_nothing():
    def handler(request):
        if "page_token" in request.url.params:
            message = "slow"
            raise httpx.ReadTimeout(message, request=request)
        return reply(item(), more="p2")

    assert collect(handler) is None


def test_endless_pages_publish_nothing():
    assert collect(lambda _request: reply(item(), more="p2")) is None


@pytest.mark.parametrize(
    ("response", "word"),
    [
        (reply(), "too_little_data"),
        (httpx.Response(401), "key_refused"),
        (reply(item()), "published"),
    ],
)
def test_run_publishes_only_a_believable_list(monkeypatch, response, word):
    client = httpx.Client
    transport = httpx.MockTransport(lambda _request: response)
    monkeypatch.setattr(
        publish_dividends.httpx,
        "Client",
        lambda **kw: client(transport=transport, **kw),
    )
    publisher = SimpleNamespace(
        snapshot_symbols=lambda: ["AAA"],
        publish_dividends=lambda _rows: "published",
    )
    assert publish_dividends.run("id", "secret", publisher, DAY) == word
    publisher.snapshot_symbols = lambda: None
    assert publish_dividends.run("id", "secret", publisher, DAY) == "no_tickers"
