# ruff: noqa: INP001, S101 -- Offline tests for the private analyst ratings job.
import sys
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
import publish_analyst_ratings as job
import publish_fundamentals

THROTTLE_WAIT = 60


def entry(period="2026-12-01", **changes: object):
    counts = {"strongBuy": 5, "buy": 4, "hold": 3, "sell": 2, "strongSell": 1}
    return {"period": period, "symbol": "AAA"} | counts | changes


def run(handler, symbols=("BBB", "AAA"), waits=None):
    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        record = ([] if waits is None else waits).append
        return job.collect(client, symbols, record)


def test_adds_the_strong_counts_and_keeps_the_newest_four_months(capsys):
    months = [entry(f"2026-{month:02}-01") for month in (8, 12, 9, 11, 10)]
    rows = run(lambda _request: httpx.Response(200, json=months))
    assert [row["symbol"] for row in rows] == ["AAA", "BBB"]
    assert [month["period"] for month in rows[0]["months"]] == [
        "2026-12-01",
        "2026-11-01",
        "2026-10-01",
        "2026-09-01",
    ]
    assert rows[0]["months"][0] == {"period": "2026-12-01", "buy": 9, "hold": 3, "sell": 3}
    assert "AAA" not in capsys.readouterr().out


@pytest.mark.parametrize(
    "bad",
    [
        None,
        "text",
        entry(period=None),
        entry(period="soon"),
        entry(period="2026-13-01"),
        entry(buy=None),
        entry(buy="4"),
        entry(buy=4.5),
        entry(buy=True),
        entry(hold=-1),
        entry(sell=10**6),
        entry(strongBuy=60_000, buy=60_000),
        entry(strongBuy=0, buy=0, hold=0, sell=0, strongSell=0),
        {key: value for key, value in entry().items() if key != "hold"},
    ],
)
def test_skips_a_month_it_cannot_trust(bad):
    assert job.to_month(bad) is None


def test_a_stock_without_coverage_still_counts_as_asked():
    rows = run(
        lambda request: httpx.Response(
            200,
            json=[entry()] if request.url.params["symbol"] == "AAA" else [],
        ),
    )
    assert rows == [
        {"symbol": "AAA", "months": [job.to_month(entry())]},
        {"symbol": "BBB", "months": []},
    ]


@pytest.mark.parametrize(
    "reply",
    [
        httpx.Response(500),
        httpx.Response(200, json=[]),
        httpx.Response(200, json={"error": "x"}),
        httpx.Response(200, text="<html>"),
    ],
)
def test_publishes_nothing_when_too_little_comes_back(reply):
    assert run(lambda _request: reply) is None


def test_refused_key_stops_at_once():
    with pytest.raises(PermissionError):
        run(lambda _request: httpx.Response(403))


def test_retries_once_after_throttling():
    replies = iter([httpx.Response(429), httpx.Response(200, json=[entry()])])
    waits = []
    assert run(lambda _request: next(replies), ("AAA",), waits)
    assert THROTTLE_WAIT in waits


def test_stops_at_the_deadline():
    with httpx.Client(
        transport=httpx.MockTransport(lambda _request: httpx.Response(200)),
    ) as client:
        assert job.collect(client, ["AAA"], lambda _: None, deadline=0) is None


def test_asks_only_for_its_share_and_publishes_the_answers(monkeypatch):
    client = httpx.Client
    reply = httpx.MockTransport(lambda _request: httpx.Response(200, json=[entry()]))
    monkeypatch.setattr(job.httpx, "Client", lambda **kw: client(transport=reply, **kw))
    monkeypatch.setattr(job.collect, "__defaults__", (lambda _: None, None))
    wanted, sent = [], []

    def stale(number):
        wanted.append(number)
        return ["AAA"]

    publisher = SimpleNamespace(
        stale_analyst_symbols=stale,
        publish_analyst_ratings=lambda rows: sent.append(rows) or "published",
    )
    assert job.run("made-up", publisher) == "published"
    assert wanted == [job.PER_DAY]
    assert [row["symbol"] for row in sent[0]] == ["AAA"]


@pytest.mark.parametrize(("status", "word"), [(403, "key_refused"), (500, "too_little_data")])
def test_a_refused_or_broken_provider_writes_nothing(monkeypatch, status, word):
    client = httpx.Client
    seen = {}

    reply = httpx.MockTransport(lambda _request: httpx.Response(status))

    def made(**options):  # noqa: ANN003 -- Passed straight to the real client.
        seen.update(options)
        return client(transport=reply, **options)

    monkeypatch.setattr(job.httpx, "Client", made)
    monkeypatch.setattr(job.collect, "__defaults__", (lambda _: None, None))
    monkeypatch.setattr(job.fetch, "__defaults__", None)
    publisher = SimpleNamespace(stale_analyst_symbols=lambda _n: ["AAA"])  # No publish method.
    assert job.run("made-up", publisher) == word
    # The key is never sent through a redirect or a proxy.
    assert seen["follow_redirects"] is False
    assert seen["trust_env"] is False


@pytest.mark.parametrize("symbols", [None, []])
def test_no_tickers_fetches_nothing(symbols):
    publisher = SimpleNamespace(stale_analyst_symbols=lambda _n: symbols)
    assert job.run("made-up", publisher) == "no_tickers"


@pytest.mark.parametrize(
    ("result", "status"),
    [
        ("published", 0),
        ("rejected", 1),
        ("no_tickers", 1),
        ("key_refused", 1),
        ("too_little_data", 1),
        (OSError("made-up-secret"), 1),
        (ValueError("made-up-secret"), 1),
    ],
)
def test_a_run_by_hand_takes_every_ticker_and_exits_nonzero_unless_published(
    monkeypatch,
    capsys,
    result,
    status,
):
    monkeypatch.setattr(publish_fundamentals, "secret", lambda *_: "made-up-secret")
    monkeypatch.setattr(publish_fundamentals, "connector", lambda *_: None)
    wanted = []

    def fake(_key, _publisher, number):
        wanted.append(number)
        if isinstance(result, Exception):
            raise result
        return result

    monkeypatch.setattr(job, "run", fake)
    monkeypatch.setattr("sys.argv", ["job"])
    assert job.main() == status
    assert wanted == [job.EVERY]
    assert "made-up-secret" not in "".join(capsys.readouterr())


def test_a_run_by_hand_without_its_secrets_stops_before_connecting(monkeypatch):
    monkeypatch.setattr(publish_fundamentals, "secret", lambda *_: None)
    monkeypatch.setattr("sys.argv", ["job"])
    with pytest.raises(SystemExit, match="2"):
        job.main()
