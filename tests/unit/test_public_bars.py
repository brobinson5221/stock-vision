# ruff: noqa: INP001, S101 -- Pytest module.
import ast
import asyncio
import json
from datetime import UTC, datetime
from functools import partial
from pathlib import Path
from runpy import run_path
from types import SimpleNamespace
from unittest.mock import Mock

import httpx
import pytest

collector_path = Path(__file__).resolve().parents[2] / "scripts/public_bars.py"
module = run_path(str(collector_path))


def test_standalone_collector_parses_with_python_313_grammar():
    ast.parse(collector_path.read_text(encoding="utf-8"), feature_version=(3, 13))


def test_completed_bar_accepts_zero_volume_and_excludes_open_minute():
    cutoff = datetime(2026, 12, 1, 14, 54, tzinfo=UTC)
    rows = [
        {"timestamp": "2026-12-01T14:53:00Z", "close": "12", "volume": 0},
        {"timestamp": "2026-12-01T14:54:00Z", "close": "13"},
    ]
    result = module["completed_bar"]([SimpleNamespace(**row) for row in rows], cutoff)
    assert result == {"bar_start": "2026-12-01T14:53:00+00:00", "close": 12, "volume": 0}


@pytest.mark.parametrize(("older", "total"), [(100, 350), (None, None), (-1, None)])
def test_completed_bar_totals_the_days_volume_or_leaves_it_out(older, total):
    cutoff = datetime(2026, 12, 1, 14, 54, tzinfo=UTC)
    rows = [
        {"timestamp": "2026-11-30T20:59:00Z", "close": "9", "volume": 9999},
        {"timestamp": "2026-12-01T14:51:00Z", "close": "11", "volume": older},
        {"timestamp": "2026-12-01T14:52:00Z", "close": "12", "volume": 250},
        {"timestamp": "2026-12-01T14:54:00Z", "close": "13", "volume": 5000},
    ]
    result = module["completed_bar"]([SimpleNamespace(**row) for row in rows], cutoff)
    assert result.get("volume") == total


@pytest.mark.parametrize(
    "cutoff",
    ["2026-12-01T14:54:00", "2026-12-01T14:54:01Z", "2026-12-01T14:55:00Z"],
)
def test_explicit_cutoff_rejects_naive_partial_and_future_minutes(monkeypatch, capsys, cutoff):
    clock = Mock(wraps=datetime, now=lambda _: datetime(2026, 12, 1, 14, 54, tzinfo=UTC))
    collect = Mock(side_effect=AssertionError("Invalid cutoff reached the provider"))
    namespace = module["main"].__globals__
    monkeypatch.setitem(namespace, "datetime", clock)
    monkeypatch.setitem(namespace, "collect", collect)
    monkeypatch.setenv("PUBLIC_SECRET_KEY", "fixture-only")
    monkeypatch.setattr("sys.argv", ["public_bars.py", "AAPL", "--cutoff", cutoff])

    with pytest.raises(SystemExit, match="2"):
        module["main"]()

    assert "completed minute with a UTC offset" in capsys.readouterr().err


@pytest.mark.parametrize("status", [200, 302, 401, 429])
def test_private_command_uses_sdk_without_exposing_credentials(monkeypatch, capsys, status):
    cutoff = datetime(2026, 12, 1, 14, 54, tzinfo=UTC)
    requests = []
    fake_key = "fixture-only"
    fake_token = "fixture-token"  # noqa: S105 -- Offline response fixture.
    client_type = httpx.AsyncClient

    def respond(request):
        requests.append(request)
        assert request.url.host == "api.public.com"
        if request.method == "POST":
            assert fake_key.encode() in request.content
            return httpx.Response(200, json={"accessToken": fake_token})
        assert request.headers["Authorization"] == f"Bearer {fake_token}"
        assert request.url.path.endswith("/DAY/ONE_MINUTE")
        assert request.url.params["tradingSessionToggle"] == "REGULAR_HOURS"
        if status != 200:  # noqa: PLR2004 -- Parameterized HTTP fixture.
            return httpx.Response(status, json={"message": fake_key})
        bar = dict.fromkeys(("open", "high", "low", "close", "value"), "12") | {
            "timestamp": "2026-12-01T14:53:00Z",
            "volume": 0,
        }
        empty = {"expectedBars": 0, "bars": []}
        return httpx.Response(
            200,
            json={
                "symbol": "AAPL",
                "period": "DAY",
                "totalExpectedBars": 1,
                "regularMarket": {"expectedBars": 1, "bars": [bar]},
                "preMarket": empty,
                "afterMarket": empty,
            },
        )

    mock_client = partial(client_type, transport=httpx.MockTransport(respond))
    monkeypatch.setattr(httpx, "AsyncClient", mock_client)
    clock = Mock(wraps=datetime, now=lambda _: cutoff)
    monkeypatch.setitem(module["main"].__globals__, "datetime", clock)
    if status == 200:  # noqa: PLR2004 -- Parameterized HTTP fixture.
        monkeypatch.delenv("PUBLIC_SECRET_KEY", raising=False)
        monkeypatch.setitem(module["main"].__globals__, "stored_secret", lambda: fake_key)
        monkeypatch.setitem(
            module["main"].__globals__,
            "getpass",
            Mock(side_effect=AssertionError("Unexpected credential prompt")),
        )
    else:
        monkeypatch.setenv("PUBLIC_SECRET_KEY", fake_key)
    symbols = ["AAPL", "XYZ-B"] if status == 200 else ["AAPL"]  # noqa: PLR2004 -- HTTP fixture.
    monkeypatch.setattr("sys.argv", ["public_bars.py", *symbols])
    exit_code = module["main"]()
    captured = capsys.readouterr()
    assert [request.method for request in requests] == ["POST", *(["GET"] * len(symbols))]
    assert fake_key not in captured.out + captured.err
    assert fake_token not in captured.out + captured.err
    if status == 200:  # noqa: PLR2004 -- Parameterized HTTP fixture.
        assert exit_code == 0
        assert '"close": 12.0' in captured.out
        # Public writes class shares with a period; bars keep the manifest's hyphen.
        assert "/XYZ.B/" in requests[-1].url.path
        assert list(json.loads(captured.out)["bars"]) == symbols
    else:
        assert exit_code == 1
        assert not captured.out
        assert captured.err.strip() == f"Public returned HTTP {status}."


@pytest.mark.parametrize("close", ["0", "-1", "nan", "n/a", None])
def test_completed_bar_flags_a_newer_unusable_close(close):
    rows = [
        SimpleNamespace(timestamp="2026-12-01T14:52:00Z", close="12"),
        SimpleNamespace(timestamp="2026-12-01T14:53:00Z", close=close),
    ]
    result = module["completed_bar"](rows, datetime(2026, 12, 1, 14, 54, tzinfo=UTC))
    assert result == {"bar_start": "2026-12-01T14:52:00+00:00", "close": 12, "bad_close": True}


def test_a_ticker_with_only_unusable_closes_is_missing_but_reported(monkeypatch, capsys):
    cutoff = datetime(2026, 12, 1, 14, 54, tzinfo=UTC)
    rows = [SimpleNamespace(timestamp="2026-12-01T14:53:00Z", close="0")]
    only_bad = module["completed_bar"](rows, cutoff)
    good = {"bar_start": "2026-12-01T14:53:00+00:00", "close": 12.0}

    async def collect(*_):
        return {"SYNTH": only_bad, "OTHER": dict(good)}

    monkeypatch.setitem(module["main"].__globals__, "collect", collect)
    monkeypatch.setenv("PUBLIC_SECRET_KEY", "fixture-only")
    argv = ["public_bars.py", "SYNTH", "OTHER", "--cutoff", "2026-12-01T14:54:00Z"]
    monkeypatch.setattr("sys.argv", argv)

    assert module["main"]() == 0
    assert json.loads(capsys.readouterr().out) == {
        "cutoff": cutoff.isoformat(),
        "bars": {"SYNTH": None, "OTHER": good},
        "bad_close": ["SYNTH"],
    }


def test_completed_bar_flags_an_older_zero_close_behind_a_good_one():
    rows = [
        SimpleNamespace(timestamp="2026-12-01T14:52:00Z", close="0"),
        SimpleNamespace(timestamp="2026-12-01T14:53:00Z", close="12"),
    ]
    result = module["completed_bar"](rows, datetime(2026, 12, 1, 14, 54, tzinfo=UTC))
    assert result == {"bar_start": "2026-12-01T14:53:00+00:00", "close": 12, "bad_close": True}


def test_slow_answers_do_not_hold_back_later_requests(monkeypatch):
    fetch_all = module["fetch_all"]
    started = []
    symbols = [f"ROW{i}" for i in range(12)]

    async def run():
        release = asyncio.Event()

        async def fetch(_client, symbol, _cutoff):
            started.append(symbol)
            if len(started) == len(symbols):
                release.set()
            await release.wait()

        monkeypatch.setitem(fetch_all.__globals__, "fetch", fetch)
        return await asyncio.wait_for(fetch_all(None, symbols, None), 1)

    assert list(asyncio.run(run())) == started


def test_first_failure_cancels_the_unfinished_requests(monkeypatch):
    fetch_all = module["fetch_all"]
    cancelled = []

    async def fetch(_client, symbol, _cutoff):
        if symbol == "BAD":
            raise ValueError(symbol)
        try:
            await asyncio.sleep(60)
        except asyncio.CancelledError:
            cancelled.append(symbol)
            raise

    monkeypatch.setitem(fetch_all.__globals__, "fetch", fetch)
    with pytest.raises(ValueError, match="BAD"):
        asyncio.run(fetch_all(None, ["AAA", "BBB", "BAD"], None))
    assert cancelled == ["AAA", "BBB"]


@pytest.mark.parametrize(
    ("setting", "seconds"),
    [
        (None, 0.275),
        ("", 0.275),
        ("0.15", 0.15),
        ("0.125", 0.125),
        ("0.1", 0.275),  # Faster than 8 requests a second.
        ("0", 0.275),
        ("1", 0.275),  # Too slow to finish a sweep.
        ("nan", 0.275),
        ("fast", 0.275),
    ],
)
def test_request_interval_only_takes_a_safe_setting(monkeypatch, setting, seconds):
    if setting is None:
        monkeypatch.delenv("STOCK_VISION_REQUEST_INTERVAL", raising=False)
    else:
        monkeypatch.setenv("STOCK_VISION_REQUEST_INTERVAL", setting)
    assert module["request_interval"]() == seconds


PRICE = 12
VOLUME = 7


def bar_response(symbol, close="12"):
    bar = dict.fromkeys(("open", "high", "low", "value"), "12") | {
        "close": close,
        "timestamp": "2026-12-01T14:53:00Z",
        "volume": VOLUME,
    }
    empty = {"expectedBars": 0, "bars": []}
    return httpx.Response(
        200,
        json={
            "symbol": symbol,
            "period": "DAY",
            "totalExpectedBars": 1,
            "regularMarket": {"expectedBars": 1, "bars": [bar]},
            "preMarket": empty,
            "afterMarket": empty,
        },
    )


def run_main(monkeypatch, capsys, answers, argv):
    """Run the command offline; ``answers`` maps a symbol to a response or a raiser."""
    requested = []
    client_type = httpx.AsyncClient

    def respond(request):
        if request.method == "POST":
            return httpx.Response(200, json={"accessToken": "fixture-token"})
        symbol = request.url.path.split("/")[-3]
        requested.append(symbol)
        answer = answers.get(symbol, lambda: bar_response(symbol))
        return answer()

    mock_client = partial(client_type, transport=httpx.MockTransport(respond))
    monkeypatch.setattr(httpx, "AsyncClient", mock_client)
    cutoff = datetime(2026, 12, 1, 14, 54, tzinfo=UTC)
    monkeypatch.setitem(
        module["main"].__globals__,
        "datetime",
        Mock(wraps=datetime, now=lambda _: cutoff),
    )
    monkeypatch.setenv("PUBLIC_SECRET_KEY", "fixture-only")
    monkeypatch.setenv("STOCK_VISION_REQUEST_INTERVAL", "0.125")
    monkeypatch.setattr("sys.argv", ["public_bars.py", *argv])
    status = module["main"]()
    captured = capsys.readouterr()
    return status, json.loads(captured.out) if captured.out else None, requested, captured.err


def timeout():
    message = "slow"
    raise httpx.ReadTimeout(message)


@pytest.mark.parametrize(
    "failure",
    [
        lambda: httpx.Response(400, json={"message": "no"}),
        lambda: httpx.Response(404, json={"message": "no"}),
        lambda: httpx.Response(500, json={"message": "no"}),
        lambda: httpx.Response(200, json={"unexpected": True}),
        lambda: httpx.Response(200, content=b"not json"),
        lambda: bar_response("GONE", close="0"),
        timeout,
    ],
    ids=["400", "404", "500", "wrong-shape", "not-json", "zero-close", "timeout"],
)
def test_an_extra_ticker_that_fails_never_fails_the_listed_ones(monkeypatch, capsys, failure):
    status, report, _requested, _err = run_main(
        monkeypatch,
        capsys,
        {"GONE": failure},
        ["AAA", "BBB", "--extra", "GONE", "OKX"],
    )

    assert status == 0
    assert list(report["bars"]) == ["AAA", "BBB"]
    assert all(bar["close"] == PRICE for bar in report["bars"].values())
    assert report["extra"]["GONE"] is None
    assert report["extra"]["OKX"]["close"] == PRICE
    assert "bad_close" not in report


def test_a_rate_limit_on_an_extra_ticker_still_stops_the_sweep(monkeypatch, capsys):
    limited = {"LIMIT": lambda: httpx.Response(429, json={"message": "slow down"})}
    status, report, _requested, err = run_main(
        monkeypatch,
        capsys,
        limited,
        ["AAA", "--extra", "LIMIT"],
    )

    assert (status, report) == (1, None)
    assert err.strip() == "Public returned HTTP 429."


def test_extra_tickers_are_asked_last_once_and_with_a_period(monkeypatch, capsys):
    status, report, requested, _err = run_main(
        monkeypatch,
        capsys,
        {},
        ["AAA", "BBB", "--extra", "xyz-b", "AAA", "XYZ-B"],
    )

    assert status == 0
    assert requested == ["AAA", "BBB", "XYZ.B"]
    assert list(report["extra"]) == ["XYZ-B"]
    assert report["extra"]["XYZ-B"]["volume"] == VOLUME


def test_without_extra_tickers_the_report_keeps_its_old_shape(monkeypatch, capsys):
    status, report, _requested, _err = run_main(monkeypatch, capsys, {}, ["AAA"])

    assert status == 0
    assert set(report) == {"cutoff", "bars"}


def test_extra_prices_alone_do_not_count_as_a_sweep(monkeypatch, capsys):
    empty = {"AAA": lambda: bar_response("AAA", close="0")}
    status, report, _requested, _err = run_main(
        monkeypatch,
        capsys,
        empty,
        ["AAA", "--extra", "OK"],
    )

    assert status == 1
    assert report["bars"] == {"AAA": None}
    assert report["extra"]["OK"]["close"] == PRICE


def test_an_unusable_extra_ticker_is_refused_before_any_request(monkeypatch, capsys):
    with pytest.raises(SystemExit):
        run_main(monkeypatch, capsys, {}, ["AAA", "--extra", "B;D"])
