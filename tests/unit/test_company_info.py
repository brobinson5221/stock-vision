# ruff: noqa: INP001, S101, S105 -- Offline checks with made-up companies.
"""The hand-run company details job, against fake Wikipedia and Finnhub answers."""

import json
import sys
from pathlib import Path

import httpx
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
import publish_company_info as job
import publish_fundamentals

SECRET = "made-up-secret-value"


def row(symbol, name_cell):
    return f"<tr><td><a href='https://example.test'>{symbol}</a>\n</td><td>{name_cell}</td></tr>"


def linked(title):
    return f"<a href='/wiki/{title}'>Name</a>"


TABLE = (
    "<table><tr><td>XXX</td><td><a href='/wiki/Elsewhere'>no</a></td></tr></table>"
    "<table id='constituents'><tr><th>Symbol</th></tr>"
    + row("AAA", linked("A_%26_Co"))
    + row("BBB", linked("Old_B"))
    + row("CCC", "<a href='/w/index.php?title=C&redlink=1'>C</a>")
    + row("DDD", linked("D"))
    + "</table>"
)
QUERY = {
    "redirects": [{"from": "Old B", "to": "New B"}],
    "pages": [
        {"title": "A & Co", "extract": "A & Co makes things.\0 "},
        {"title": "New B", "extract": "B sells things."},
        {"title": "D", "extract": "D may refer to:", "pageprops": {"disambiguation": ""}},
    ],
}
SYMBOLS = ["DDD", "AAA", "BBB", "CCC"]


def wikipedia(parse=None, query=None):
    def reply(request):
        if request.url.params["action"] == "parse":
            return parse or httpx.Response(200, json={"parse": {"text": TABLE}})
        return query or httpx.Response(200, json={"query": QUERY})

    return httpx.Client(transport=httpx.MockTransport(reply))


def finnhub(reply=None):
    def answer(request):
        symbol = request.url.params["symbol"]
        profile = {"weburl": f"https://{symbol}.example.test", "finnhubIndustry": "Retail"}
        return reply or httpx.Response(200, json=profile)

    return httpx.Client(transport=httpx.MockTransport(answer))


def collect(finnhub_client, wiki_client, symbols=SYMBOLS):
    return job.collect(finnhub_client, wiki_client, symbols, sleep=lambda _: None)


def test_rows_link_the_final_article_and_skip_what_has_none(capsys):
    rows = {entry["symbol"]: entry for entry in collect(finnhub(), wikipedia())}
    assert list(rows) == sorted(SYMBOLS)
    assert rows["AAA"]["description"] == "A & Co makes things."
    assert rows["AAA"]["article"] == "https://en.wikipedia.org/wiki/A_%26_Co"
    assert rows["BBB"]["article"] == "https://en.wikipedia.org/wiki/New_B"
    for symbol in ("CCC", "DDD"):
        assert rows[symbol]["description"] is None
        assert rows[symbol]["article"] is None
        assert rows[symbol]["industry"] == "Retail"
    assert capsys.readouterr().out.strip() == json.dumps(
        {"symbols": 4, "answered": 4, "described": 2},
    )


@pytest.mark.parametrize(
    "response",
    [
        httpx.Response(503),
        httpx.Response(200, text="<html>Sorry</html>"),
        httpx.Response(200, json={"error": {"code": "missingtitle"}}),
        httpx.Response(200, json=[]),
        httpx.Response(200, json={"parse": {"text": "<table><tr><td>AAA</td></tr></table>"}}),
    ],
)
def test_an_unreadable_company_list_publishes_nothing(response):
    assert collect(finnhub(), wikipedia(parse=response)) == "no_list"


@pytest.mark.parametrize(
    "response",
    [
        httpx.Response(429),
        httpx.Response(200, json={"query": {"pages": "?"}}),
        httpx.Response(200, json={"batchcomplete": True}),
    ],
)
def test_too_few_descriptions_publish_nothing(response):
    assert collect(finnhub(), wikipedia(query=response)) == "too_little_data"


@pytest.mark.parametrize(("retry_after", "wait"), [("32", 32), ("soon", 60), ("9999", 300)])
def test_a_wikipedia_rate_limit_is_waited_out_once(retry_after, wait):
    replies = [
        httpx.Response(429, headers={"retry-after": retry_after}),
        httpx.Response(200, json={"parse": {"text": TABLE}}),
    ]
    client = httpx.Client(transport=httpx.MockTransport(lambda _request: replies.pop(0)))
    waits = []
    assert job.article_titles(client, waits.append)["AAA"] == "A & Co"
    assert waits == [job.WIKI_PAUSE, wait, job.WIKI_PAUSE]


@pytest.mark.parametrize("status", [429, 500])
def test_an_unanswering_finnhub_publishes_nothing(status):
    assert collect(finnhub(httpx.Response(status)), wikipedia()) == "too_little_data"


def test_a_refused_key_is_never_printed(monkeypatch, capsys):
    client = httpx.Client
    reply = httpx.MockTransport(lambda _request: httpx.Response(403))
    monkeypatch.setattr(job.httpx, "Client", lambda **kw: client(transport=reply, **kw))
    monkeypatch.setattr(job, "article_titles", lambda *_: {"AAA": "A"})
    monkeypatch.setattr(job, "intros", lambda *_: {})
    defaults = (lambda _: None,)
    monkeypatch.setattr(job.collect, "__defaults__", defaults)

    class Publisher:
        def snapshot_symbols(self):
            return ["AAA"]

    assert job.run(SECRET, Publisher()) == "key_refused"
    assert SECRET not in "".join(capsys.readouterr())


@pytest.mark.parametrize(
    ("body", "website", "industry"),
    [
        ({"weburl": "javascript:alert(1)", "finnhubIndustry": ""}, None, None),
        ({"weburl": "https://a.test/" + "x" * 300, "finnhubIndustry": 7}, None, None),
        ({"weburl": " http://a.test ", "finnhubIndustry": "A\ud800"}, "http://a.test", "A"),
        ({}, None, None),
    ],
)
def test_only_storable_values_are_kept(body, website, industry):
    entry = job.to_row("AAA", body, None)
    assert (entry["website"], entry["industry"]) == (website, industry)


@pytest.mark.parametrize(
    ("result", "status"),
    [("published", 0), ("too_little_data", 1), ("no_list", 1), (OSError(SECRET), 1)],
)
def test_the_job_exits_nonzero_unless_it_published(monkeypatch, capsys, result, status):
    def run(*_args):
        if isinstance(result, Exception):
            raise result
        return result

    monkeypatch.setattr(publish_fundamentals, "secret", lambda *_: SECRET)
    monkeypatch.setattr(publish_fundamentals, "connector", lambda *_: None)
    monkeypatch.setattr(job, "run", run)
    monkeypatch.setattr("sys.argv", ["job"])
    assert job.main() == status
    assert SECRET not in "".join(capsys.readouterr())
