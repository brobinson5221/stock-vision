# ruff: noqa: INP001, S101 -- Offline tests for the private insider trades job.
import sys
from datetime import date, timedelta
from pathlib import Path

import httpx
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
import publish_insiders

DAY = date(2026, 12, 27)
THROTTLE_WAIT = 60
BOTH = 200  # Two lines of 100 shares.
NOTHING = {"buys": 0, "bought": 0, "sales": 0, "sold": 0}


def line(**changes: object):
    return {
        "name": "Made Up Person",
        "share": 500,
        "change": -100,
        "filingDate": "2026-12-03",
        "transactionDate": "2026-12-01",
        "transactionCode": "S",
        "transactionPrice": 10.0,
        "id": "0000000000-26-000001",
        "isDerivative": False,
        "source": "sec",
    } | changes


def answer(*rows):
    return httpx.Response(200, json={"data": list(rows), "symbol": "AAA"})


def run(handler, symbols=("BBB", "AAA"), waits=None):
    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        record = ([] if waits is None else waits).append
        return publish_insiders.collect(client, symbols, DAY, record)


def summary(*rows):
    (row,) = run(lambda _request: answer(*rows), ("AAA",))
    return row["items"], row["totals"]


def test_asks_for_the_last_180_days_in_the_secs_spelling(capsys):
    seen = []

    def handler(request):
        seen.append((dict(request.url.params), request.url.path))
        return answer(line())

    rows = run(handler, ("BBB", "AA.B"))
    assert [row["symbol"] for row in rows] == ["AA.B", "BBB"]
    assert seen[0] == (
        {"symbol": "AA-B", "from": "2026-06-30"},
        "/api/v1/stock/insider-transactions",
    )
    out = capsys.readouterr().out
    assert "BBB" not in out
    assert "Made Up" not in out


def test_one_persons_day_is_one_entry_at_the_average_price():
    items, totals = summary(
        line(change=-100, transactionPrice=10, share=900),
        line(change=-300, transactionPrice=14, share=600, filingDate="2026-12-04"),
    )
    assert items == [
        {
            "name": "Made Up Person",
            "kind": "sale",
            "date": "2026-12-01",
            "filed": "2026-12-04",
            "shares": 400,
            "price": 13.0,
        },
    ]
    assert totals == NOTHING | {"sales": 1, "sold": 5200}


def test_keeps_the_newest_five_but_totals_every_entry():
    buy = line(transactionCode="P", change=50, transactionDate="2026-07-01")
    sales = [line(transactionDate=f"2026-12-{day:02d}", share=day) for day in range(1, 8)]
    items, totals = summary(buy, *sales)
    assert [item["date"] for item in items] == [f"2026-12-{day:02d}" for day in range(7, 2, -1)]
    assert totals == {"buys": 1, "bought": 500, "sales": 7, "sold": 7000}


def test_buys_and_sales_on_one_day_stay_apart():
    items, _ = summary(line(), line(transactionCode="P", change=100))
    assert {item["kind"] for item in items} == {"buy", "sale"}


def test_identical_lines_in_one_filing_both_count():
    # Two holding companies can sell the same number of shares and be left with the same number.
    items, totals = summary(line(), line())
    assert (items[0]["shares"], totals["sold"]) == (BOTH, BOTH * 10)


@pytest.mark.parametrize("copies", [1, 2])
def test_an_amendment_does_not_count_a_line_again(copies):
    first = [line()] * copies
    again = [line(id="0000000000-26-000002", filingDate="2026-12-09")] * copies
    items, _ = summary(*first, *again)
    assert items[0]["shares"] == 100 * copies


def test_the_same_trade_from_another_holding_is_not_a_repeat():
    items, _ = summary(line(), line(id="0000000000-26-000002", share=77))
    assert items[0]["shares"] == BOTH


@pytest.mark.parametrize(
    "changes",
    [
        {"transactionCode": "M"},
        {"transactionCode": "A"},
        {"transactionCode": "F"},
        {"transactionCode": "G"},
        {"transactionCode": ["S"]},
        {"isDerivative": True},
        {"isDerivative": None},
        {"name": " \0 "},
        {"name": None},
        {"change": 0},
        {"change": 100},  # A sale that adds shares.
        {"transactionCode": "P"},  # A buy that removes them.
        {"change": "-100"},
        {"change": -(10**12)},
        {"transactionPrice": 0},
        {"transactionPrice": -1},
        {"transactionPrice": 0.00001},  # Would round to zero and be refused by the database.
        {"transactionPrice": "10"},
        {"transactionPrice": True},
        {"transactionPrice": 1e8},
        {"transactionDate": "soon"},
        {"transactionDate": None},
        {"filingDate": ""},
        {"transactionDate": "2026-12-28"},  # Tomorrow.
        {"transactionDate": "2026-06-29"},  # One day too old.
    ],
)
def test_skips_a_row_that_is_not_a_plain_buy_or_sale(changes):
    assert publish_insiders.to_trade(line(**changes), DAY) is None


def test_skips_a_row_that_is_not_an_object():
    assert publish_insiders.to_trade("text", DAY) is None


@pytest.mark.parametrize("day", ["2026-06-30", "2026-12-27"])
def test_keeps_both_ends_of_the_window(day):
    assert publish_insiders.to_trade(line(transactionDate=day), DAY)


def test_cuts_a_name_the_database_would_refuse():
    trade = publish_insiders.to_trade(line(name="x\0" + "y" * 200), DAY)
    assert trade["name"] == "x" + "y" * 99


def test_a_stock_with_no_buys_or_sales_is_stored_as_none():
    assert summary(line(transactionCode="A")) == ([], NOTHING)


@pytest.mark.parametrize(
    "reply",
    [
        httpx.Response(500),
        httpx.Response(200, json={"data": []}),
        httpx.Response(200, json={"data": "x"}),
        httpx.Response(200, json={"error": "x"}),
        httpx.Response(200, json=[]),
        httpx.Response(200, text="not json"),
    ],
)
def test_keeps_stored_trades_when_too_little_comes_back(reply):
    assert run(lambda _request: reply) is None


def test_stops_at_the_deadline_and_publishes_nothing():
    def handler(_request):
        return answer(line())

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        assert publish_insiders.collect(client, ("AAA",), DAY, lambda _: None, deadline=0) is None


def test_refused_key_stops_at_once():
    with pytest.raises(PermissionError):
        run(lambda _request: httpx.Response(401))


def test_retries_once_after_throttling():
    replies = iter([httpx.Response(429), answer(line())])
    waits = []
    assert run(lambda _request: next(replies), ("AAA",), waits)
    assert THROTTLE_WAIT in waits


def test_publishes_what_it_collected(monkeypatch):
    client = httpx.Client
    reply = httpx.MockTransport(lambda _request: answer(line()))
    monkeypatch.setattr(
        publish_insiders.httpx,
        "Client",
        lambda **kw: client(transport=reply, **kw),
    )
    monkeypatch.setattr(publish_insiders.collect, "__defaults__", (lambda _: None, None))
    sent = []

    class Stored:
        def snapshot_symbols(self):
            return ["AAA"]

        def publish_insiders(self, rows):
            sent.extend(rows)
            return "published"

    assert publish_insiders.run("made-up", Stored(), DAY, every=True) == "published"
    assert set(sent[0]) == {"symbol", "items", "totals"}
    assert set(sent[0]["items"][0]) == {"name", "kind", "date", "filed", "shares", "price"}


def test_the_collector_asks_about_that_weekdays_fifth_of_the_list(monkeypatch):
    asked = []

    def collect(_client, symbols, *_args, **_kwargs: object):
        asked.append(list(symbols))

    class Stored:
        def snapshot_symbols(self):
            return ["GGG", "FFF", "EEE", "DDD", "CCC", "BBB", "AAA"]

    monkeypatch.setattr(publish_insiders, "collect", collect)
    monday = date(2026, 12, 28)
    for offset in range(5):
        publish_insiders.run("made-up", Stored(), monday + timedelta(days=offset))
    publish_insiders.run("made-up", Stored(), monday, every=True)

    assert asked[:5] == [["AAA", "FFF"], ["BBB", "GGG"], ["CCC"], ["DDD"], ["EEE"]]
    assert asked[5] == sorted(Stored().snapshot_symbols())


def test_counts_a_fraction_of_a_share():
    items, totals = summary(line(change=-100.5, transactionPrice=10.0))
    assert (items[0]["shares"], totals["sold"]) == (100.5, 1005.0)
