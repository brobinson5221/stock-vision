# ruff: noqa: INP001, S101 -- Offline checks with made-up secrets.
"""Behaviour every private publish job shares: one request's retries, and the command."""

import sys
from datetime import date
from pathlib import Path

import httpx
import pytest

sys.path.insert(0, str(Path(__file__).parents[2] / "scripts"))

import publish_analyst_ratings
import publish_company_info
import publish_earnings
import publish_filings
import publish_fundamentals
import publish_insiders
import publish_news
import publish_surprises

DAY = date(2026, 3, 4)
SHARES = {"symbol": "BRK.B"}
DASHED = {"symbol": "BRK-B", "from": "2025-01-28"}
# One request of each job: how to ask, what it sends, a good body and what comes back.
REQUESTS = {
    "fundamentals": (
        lambda client, sleep: publish_fundamentals.fetch(client, "BRK.B", sleep),
        SHARES | {"metric": "all"},
        {"metric": {"peTTM": 1}},
        {"peTTM": 1},
    ),
    "surprises": (
        lambda client, sleep: publish_surprises.fetch(client, "BRK.B", sleep),
        SHARES,
        [],
        [],
    ),
    "filings": (
        lambda client, sleep: publish_filings.ask(client, SHARES, sleep),
        SHARES,
        [1],
        [1],
    ),
    "news": (
        lambda client, sleep: publish_news.fetch(client, "BRK.B", DAY, sleep),
        SHARES | {"from": "2026-02-25", "to": "2026-03-04"},
        [],
        [],
    ),
    "insiders": (
        lambda client, sleep: publish_insiders.fetch(client, "BRK.B", DAY, sleep),
        DASHED | {"from": "2025-09-05"},
        {"data": [1]},
        [1],
    ),
    "analyst_ratings": (
        lambda client, sleep: publish_analyst_ratings.fetch(client, "BRK.B", sleep),
        SHARES,
        [],
        [],
    ),
    "company_info": (
        lambda client, sleep: publish_company_info.profile(client, "BRK.B", sleep),
        SHARES,
        {"weburl": "x"},
        {"weburl": "x"},
    ),
    "earnings": (
        lambda client, sleep: publish_earnings.fetch(client, DAY, sleep),
        {"from": "2026-03-04", "to": "2026-03-04"},
        {"earningsCalendar": [1]},
        [1],
    ),
}


def answer(job, *replies):
    """Ask once against fixed replies; return the result, the requests and the waits."""
    ask = REQUESTS[job][0]
    queue, sent, waits = list(replies), [], []

    def reply(request):
        sent.append(request)
        next_one = queue.pop(0)
        if isinstance(next_one, Exception):
            raise next_one
        return next_one

    with httpx.Client(transport=httpx.MockTransport(reply)) as client:
        return ask(client, waits.append), sent, waits


@pytest.mark.parametrize("job", REQUESTS)
def test_a_good_answer_is_asked_for_once(job):
    _, params, body, expected = REQUESTS[job]
    result, sent, waits = answer(job, httpx.Response(200, json=body))
    assert result == expected
    assert waits == [1.05]
    assert dict(sent[0].url.params) == params


@pytest.mark.parametrize("job", REQUESTS)
@pytest.mark.parametrize(
    ("failure", "waits"),
    [
        (httpx.Response(429), [1.05, 60, 1.05]),
        (httpx.Response(500), [1.05, 1.05]),
        (httpx.Response(200, text="not json"), [1.05, 1.05]),
        (httpx.ConnectError("down"), [1.05, 1.05]),
    ],
)
def test_one_failure_is_retried(job, failure, waits):
    _, _, body, expected = REQUESTS[job]
    result, sent, waited = answer(job, failure, httpx.Response(200, json=body))
    assert (result, len(sent), waited) == (expected, 2, waits)


@pytest.mark.parametrize("job", REQUESTS)
@pytest.mark.parametrize("status", [429, 500])
def test_two_failures_give_up(job, status):
    result, sent, _ = answer(job, httpx.Response(status), httpx.Response(status))
    assert (result, len(sent)) == (None, 2)


@pytest.mark.parametrize("job", REQUESTS)
@pytest.mark.parametrize("status", [401, 403])
def test_a_refused_key_stops_at_once(job, status):
    with pytest.raises(PermissionError, match=r"^Finnhub refused the API key\.$"):
        answer(job, httpx.Response(status))


@pytest.mark.parametrize("job", REQUESTS)
@pytest.mark.parametrize("body", ["null", "5", '"text"'])
def test_an_answer_of_the_wrong_shape_is_not_asked_again_unless_unreadable(job, body):
    result, sent, _ = answer(job, *[httpx.Response(200, text=body)] * 2)
    # These three look a key up in the answer, which fails like an unreadable one.
    keyed = job in ("fundamentals", "insiders", "earnings")
    assert (result, len(sent)) == (None, 2 if keyed else 1)


# Each command, and what it hands to run() after the key and the publisher.
COMMANDS = {
    publish_fundamentals: ((), {}),
    publish_surprises: ((), {}),
    publish_company_info: ((), {}),
    publish_filings: ((date,), {}),
    publish_news: ((date,), {}),
    publish_analyst_ratings: ((publish_analyst_ratings.EVERY,), {}),
    publish_insiders: ((date,), {"every": True}),
}


def command(monkeypatch, module, result, *argv: str):
    """Run a command with made-up secrets; return the calls its run() and connector got."""
    calls = {}
    monkeypatch.setattr(publish_fundamentals, "getenv", lambda name: f"made-up {name}")

    def connector(*args: object):
        calls["connector"] = args

    # Patched wherever the command may look it up.
    for place in (module, publish_fundamentals):
        monkeypatch.setattr(place, "connector", connector, raising=False)

    def run(*args: object, **options: object):
        calls["run"] = args, options
        if isinstance(result, Exception):
            raise result
        return result

    monkeypatch.setattr(module, "run", run)
    monkeypatch.setattr("sys.argv", ["job", *argv])
    calls["status"] = module.main()
    return calls


@pytest.mark.parametrize("module", COMMANDS)
def test_a_command_hands_its_run_the_key_publisher_and_its_own_arguments(monkeypatch, module):
    calls = command(monkeypatch, module, "published", "--ca", "root.crt")
    (key, publisher, *extra), options = calls["run"]
    expected, expected_options = COMMANDS[module]
    assert key == "made-up FINNHUB_API_KEY"
    assert type(publisher).__name__ == "Publisher"
    assert calls["connector"] == ("made-up STOCK_VISION_PUBLISH_DSN", "root.crt")
    assert [type(value) if isinstance(value, date) else value for value in extra] == list(expected)
    assert options == expected_options


@pytest.mark.parametrize("module", COMMANDS)
def test_a_command_prints_its_own_words(monkeypatch, capsys, module):
    assert command(monkeypatch, module, "published")["status"] == 0
    assert capsys.readouterr() == ('{"publish": "published"}\n', "")
    assert command(monkeypatch, module, "rejected")["status"] == 1
    assert capsys.readouterr() == ('{"publish": "rejected"}\n', "")
    for word, message in module.MESSAGES.items():
        assert command(monkeypatch, module, word)["status"] == 1
        assert capsys.readouterr() == ("", message + "\n")
    assert command(monkeypatch, module, ValueError("secret text"))["status"] == 1
    assert capsys.readouterr() == ("", "Check the certificate file and connection string.\n")


@pytest.mark.parametrize("module", COMMANDS)
def test_a_command_describes_itself_and_asks_for_missing_secrets(monkeypatch, capsys, module):
    with pytest.raises(SystemExit, match="0"):
        command(monkeypatch, module, "published", "--help")
    shown = " ".join(capsys.readouterr().out.split())
    assert " ".join(module.__doc__.split()) in shown
    assert "--ca CA Supabase root certificate file" in shown

    monkeypatch.setattr(publish_fundamentals, "getenv", lambda _name: None)
    monkeypatch.setattr(publish_fundamentals.sys, "platform", "linux")
    monkeypatch.setattr("sys.argv", ["job"])
    with pytest.raises(SystemExit, match="2"):
        module.main()
    assert "Save the Finnhub key and writer connection string first" in capsys.readouterr().err
