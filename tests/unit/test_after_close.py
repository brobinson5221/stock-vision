# ruff: noqa: ANN401, INP001, S101, S105, PLR0913, PLR2004 -- Offline tests with a case table.
"""What each after-close fetch needs, passes and logs, and how Alpaca pages are read."""

import json
import sys
from datetime import date, datetime
from pathlib import Path
from runpy import run_path
from types import SimpleNamespace
from typing import Any
from zoneinfo import ZoneInfo

import httpx
import pytest

SCRIPTS = Path(__file__).resolve().parents[2] / "scripts"
sys.path.insert(0, str(SCRIPTS))

import publish_dividends  # noqa: E402
import publish_splits  # noqa: E402

session = run_path(str(SCRIPTS / "public_session.py"))
DAY = date(2026, 12, 31)
CLOSED = datetime(2000, 1, 1, tzinfo=ZoneInfo("America/New_York"))
PUBLISHER = object()
SECRET = "made-up-secret-value"
UNTIL = "until"  # Stands for the job's time limit.
LIMIT = 500.0

# name, job module, log word, switch, arguments given to the job
FINNHUB = [
    ("load_fundamentals", "publish_fundamentals", "fundamentals", None, ("key", PUBLISHER, UNTIL)),
    ("load_earnings", "publish_earnings", "earnings", "EARNINGS", ("key", PUBLISHER, DAY)),
    ("load_news", "publish_news", "news", "NEWS", ("key", PUBLISHER, DAY, UNTIL)),
    ("load_filings", "publish_filings", "filings", "FILINGS", ("key", PUBLISHER, DAY, UNTIL)),
    (
        "load_surprises",
        "publish_surprises",
        "surprises",
        "SURPRISES",
        ("key", PUBLISHER, DAY, UNTIL),
    ),
    ("load_insiders", "publish_insiders", "insiders", "INSIDERS", ("key", PUBLISHER, DAY, UNTIL)),
    (
        "load_analyst_ratings",
        "publish_analyst_ratings",
        "analysts",
        "ANALYSTS",
        ("key", PUBLISHER, 7, UNTIL),
    ),
]
ALPACA = [
    ("load_splits", "publish_splits", "splits", "SPLITS", ("id", "key", PUBLISHER, DAY)),
    (
        "load_dividends",
        "publish_dividends",
        "dividends",
        "DIVIDENDS",
        ("id", "key", PUBLISHER, DAY),
    ),
]
EVERY = FINNHUB + ALPACA
KEYS = ("FINNHUB_API_KEY", "ALPACA_API_KEY_ID", "ALPACA_API_SECRET_KEY")


def load(monkeypatch, capsys, case, *, publisher=PUBLISHER, env=None, result="published"):
    name, module, _word, switch, _given = case
    calls = []

    def run(*args):
        calls.append(args)
        if result is RuntimeError:
            raise RuntimeError(SECRET)
        return result

    monkeypatch.setitem(sys.modules, module, SimpleNamespace(run=run, PER_DAY=7))
    values = dict(zip(KEYS, (" key ", " id ", " key "), strict=True))
    if switch:
        values[f"STOCK_VISION_{switch}"] = "on"
    for variable, value in (values | (env or {})).items():
        monkeypatch.setenv(variable, value)
    namespace = session[name].__globals__
    monkeypatch.setitem(namespace, "monotonic", lambda: 100.0)
    monkeypatch.setitem(namespace, "FUNDAMENTALS_SECONDS", LIMIT - 100.0)
    extra = (CLOSED,) if name == "load_fundamentals" else ()
    session[name](publisher, DAY, *extra)
    return calls, [json.loads(line) for line in capsys.readouterr().out.splitlines()]


@pytest.mark.parametrize("case", EVERY, ids=lambda case: case[0])
def test_the_job_gets_trimmed_keys_and_its_result_is_logged(monkeypatch, capsys, case):
    calls, records = load(monkeypatch, capsys, case)
    assert calls == [tuple(LIMIT if value == UNTIL else value for value in case[4])]
    assert records == [{case[2]: "published", "date": "2026-12-31"}]


@pytest.mark.parametrize("case", EVERY, ids=lambda case: case[0])
def test_a_crash_is_logged_without_its_message(monkeypatch, capsys, case):
    _calls, records = load(monkeypatch, capsys, case, result=RuntimeError)
    assert records == [{case[2]: "error", "date": "2026-12-31"}]


@pytest.mark.parametrize("case", EVERY, ids=lambda case: case[0])
def test_nothing_runs_without_a_publisher_or_keys(monkeypatch, capsys, case):
    assert load(monkeypatch, capsys, case, publisher=None) == ([], [])
    keys = KEYS[:1] if case in FINNHUB else KEYS[1:]
    for key in keys:
        assert load(monkeypatch, capsys, case, env={key: "  "}) == ([], [])


@pytest.mark.parametrize("case", [c for c in EVERY if c[3]], ids=lambda case: case[0])
def test_nothing_runs_unless_switched_on(monkeypatch, capsys, case):
    for value in ("", "off", "ON"):
        assert load(monkeypatch, capsys, case, env={f"STOCK_VISION_{case[3]}": value}) == ([], [])


JOBS = [
    (publish_splits, "publish_splits", {"forward_splits": []}),
    (publish_dividends, "publish_dividends", {"cash_dividends": []}),
]


@pytest.mark.parametrize(("job", "method", "actions"), JOBS, ids=["splits", "dividends"])
def test_every_page_is_asked_with_the_same_query_plus_its_token(job, method, actions):
    assert method
    asked = []

    def handler(request):
        asked.append(dict(request.url.params))
        token = str(len(asked)) if len(asked) < 3 else None
        return httpx.Response(200, json={"corporate_actions": actions, "next_page_token": token})

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        assert job.collect(client, ("BRK-B", "AAA"), DAY) == []
    assert asked[0]["symbols"] == "AAA,BRK.B"
    assert asked[1:] == [asked[0] | {"page_token": "1"}, asked[0] | {"page_token": "2"}]


@pytest.mark.parametrize(
    ("job", "actions", "missing"),
    [(publish_splits, {}, []), (publish_dividends, {}, None)],
    ids=["splits", "dividends"],
)
def test_an_answer_without_a_page_token(job, actions, missing):
    # Splits treat it as the last page; dividends refuse the whole answer.
    transport = httpx.MockTransport(
        lambda _request: httpx.Response(200, json={"corporate_actions": actions}),
    )
    with httpx.Client(transport=transport) as client:
        assert job.collect(client, ("AAA",), DAY) == missing


@pytest.mark.parametrize(("job", "method", "actions"), JOBS, ids=["splits", "dividends"])
@pytest.mark.parametrize("status", [401, 403, 500])
def test_run_signs_in_without_redirects_or_proxies(monkeypatch, job, method, actions, status):
    built = []
    client = httpx.Client

    def handler(request):
        assert request.headers["APCA-API-KEY-ID"] == "id"
        assert request.headers["APCA-API-SECRET-KEY"] == "key"
        return httpx.Response(status, json={"corporate_actions": actions})

    def fake(**options: Any):
        built.append(options)
        return client(transport=httpx.MockTransport(handler), headers=options["headers"])

    monkeypatch.setattr(httpx, "Client", fake)
    publisher = SimpleNamespace(snapshot_symbols=lambda: ["AAA"])
    assert not hasattr(publisher, method)
    word = "too_little_data" if status == 500 else "key_refused"
    assert job.run("id", "key", publisher, DAY) == word
    (options,) = built
    assert (options["timeout"], options["follow_redirects"], options["trust_env"]) == (
        10,
        False,
        False,
    )
