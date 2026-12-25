# ruff: noqa: INP001, S101 -- Offline tests for the private headlines job.
import sys
from datetime import date
from pathlib import Path

import httpx
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
import publish_news

DAY = date(2026, 12, 24)
THROTTLE_WAIT = 60


def story(stamp=1_798_000_000, **changes: object):
    return {
        "headline": "Made-up story",
        "source": "Example Wire",
        "url": "https://example.test/a",
        "datetime": stamp,
    } | changes


def run(handler, symbols=("BBB", "AAA"), waits=None):
    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        record = ([] if waits is None else waits).append
        return publish_news.collect(client, symbols, DAY, record)


def test_keeps_the_newest_stories_for_the_last_week(capsys):
    seen = []

    def handler(request):
        seen.append(dict(request.url.params))
        return httpx.Response(200, json=[story(1_798_000_000 + at) for at in range(8)])

    rows = run(handler)
    assert [row["symbol"] for row in rows] == ["AAA", "BBB"]
    assert seen[0] == {"symbol": "AAA", "from": "2026-12-17", "to": "2026-12-24"}
    times = [item["published_at"] for item in rows[0]["items"]]
    assert len(times) == publish_news.KEEP
    assert times == sorted(times, reverse=True)
    assert set(rows[0]["items"][0]) == {"headline", "source", "url", "published_at"}
    assert "AAA" not in capsys.readouterr().out


@pytest.mark.parametrize(
    "bad",
    [
        "text",
        story(url="javascript:alert(1)"),
        story(url="http://example.test/a"),
        story(url="https://example.test/" + "a" * 1000),
        story(headline="  "),
        story(stamp="1798000000"),
        story(stamp=10**20),
    ],
)
def test_skips_a_story_it_cannot_show(bad):
    assert publish_news.to_item(bad) is None


def test_trims_long_text_and_drops_nul():
    item = publish_news.to_item(story(headline="a\0" * 400))
    assert item["headline"] == "a" * publish_news.HEADLINE


@pytest.mark.parametrize(
    "reply",
    [httpx.Response(500), httpx.Response(200, json=[]), httpx.Response(200, json={"error": "x"})],
)
def test_keeps_stored_headlines_when_too_little_comes_back(reply):
    assert run(lambda _request: reply) is None


def test_refused_key_stops_at_once():
    with pytest.raises(PermissionError):
        run(lambda _request: httpx.Response(403))


def test_retries_once_after_throttling():
    replies = iter([httpx.Response(429), httpx.Response(200, json=[story()])])
    waits = []
    assert run(lambda _request: next(replies), ("AAA",), waits)
    assert THROTTLE_WAIT in waits
