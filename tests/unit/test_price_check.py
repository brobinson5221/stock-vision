# ruff: noqa: INP001, S101 -- Offline price check fixtures.
import io
import json
import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path
from runpy import run_path

import pytest

SCRIPTS = Path(__file__).resolve().parents[2] / "scripts"
sys.path.insert(0, str(SCRIPTS))  # The collector imports its helpers from here.
session = run_path(str(SCRIPTS / "public_session.py"))
PriceCheck = run_path(str(SCRIPTS / "price_check.py"))["PriceCheck"]
START = datetime(2026, 12, 2, 15, 0, tzinfo=UTC)


def bar(close, stamp=START):
    return {"bar_start": stamp.isoformat(), "close": close}


def answering(bars, seen=None):
    def open_url(request, timeout):
        assert timeout
        if seen is not None:
            seen.append(request)
        return io.BytesIO(json.dumps({"bars": bars}).encode())

    return open_url


def test_compares_the_same_minute_after_the_free_delay():
    seen = []
    theirs = {
        "AAA": [{"t": "2026-12-02T15:00:00Z", "c": 100.5}],
        "BF.B": [{"t": "2026-12-02T15:00:00Z", "c": 90.0}],
        "CCC": [{"t": "2026-12-02T14:59:00Z", "c": 5.0}],
    }
    check = PriceCheck("id", "secret", answering(theirs, seen))
    check.keep({"AAA": bar(100.0), "BF-B": bar(100.0), "CCC": bar(5.0), "DDD": None})

    assert check.due(START + timedelta(minutes=15)) is None
    result = check.compare(check.due(START + timedelta(minutes=16)))
    verdicts = result.pop("_verdicts")
    assert [(v["symbol"], v["differs"]) for v in verdicts] == [("AAA", False), ("BF-B", True)]
    assert verdicts[0]["bar_start"] == START.isoformat()

    assert result == {"price_check": "flagged", "compared": 2, "differed": 1, "unmatched": 1}
    assert "symbols=AAA%2CBF.B%2CCCC&" in seen[0].full_url
    assert "feed=sip" in seen[0].full_url
    assert seen[0].get_header("Apca-api-secret-key") == "secret"
    assert check.due(START + timedelta(hours=1)) is None


def test_samples_take_turns_through_the_list():
    check = PriceCheck("id", "secret", answering({}))
    bars = {f"T{n:02}": bar(1.0) for n in range(30)}
    check.keep(bars)
    check.keep(bars)

    first, second = (check.due(START + timedelta(hours=1)) for _ in range(2))

    assert (len(first), len(second)) == (20, 20)
    assert set(first) | set(second) == set(bars)
    assert check.compare(first)["price_check"] == "empty"


@pytest.mark.parametrize("missing", ["ALPACA_API_KEY_ID", "ALPACA_API_SECRET_KEY"])
def test_the_check_is_off_until_both_keys_are_set(monkeypatch, missing):
    monkeypatch.setenv("ALPACA_API_KEY_ID", "id")
    monkeypatch.setenv("ALPACA_API_SECRET_KEY", "secret")
    monkeypatch.delenv(missing)

    assert session["load_price_check"]() is None


def test_a_failed_request_logs_one_word_and_nothing_else(capsys):
    def broken(request, timeout):
        message = f"AAA secret {request.full_url} {timeout}"
        raise OSError(message)

    check = PriceCheck("id", "secret", broken)
    worker = session["start_price_check"](
        check,
        {"AAA": bar(1.0, datetime(2020, 1, 2, tzinfo=UTC))},
    )
    worker.join(5)

    assert capsys.readouterr().out == '{"price_check": "failed"}\n'


@pytest.mark.parametrize("reason", [None, "rejected"])
def test_verdicts_are_stored_and_never_logged(capsys, reason):
    stored = []

    class Publisher:
        def publish_price_check(self, verdicts):
            stored.extend(verdicts)
            return reason

    old = datetime(2020, 1, 2, tzinfo=UTC)
    theirs = {"AAA": [{"t": old.isoformat(), "c": 2.0}]}
    check = PriceCheck("id", "secret", answering(theirs))
    session["start_price_check"](check, {"AAA": bar(1.0, old)}, Publisher()).join(5)

    assert stored == [{"symbol": "AAA", "bar_start": old.isoformat(), "differs": True}]
    record = {"price_check": "flagged", "compared": 1, "differed": 1, "unmatched": 0}
    assert json.loads(capsys.readouterr().out) == record | ({"store": reason} if reason else {})


def test_a_store_that_raises_is_one_word_in_the_log(capsys):
    class Publisher:
        def publish_price_check(self, verdicts):
            raise RuntimeError(str(verdicts))

    old = datetime(2020, 1, 2, tzinfo=UTC)
    check = PriceCheck("id", "secret", answering({"AAA": [{"t": old.isoformat(), "c": 2.0}]}))
    session["start_price_check"](check, {"AAA": bar(1.0, old)}, Publisher()).join(5)

    assert capsys.readouterr().out == '{"price_check": "failed"}\n'
