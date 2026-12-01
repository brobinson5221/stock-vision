# ruff: noqa: INP001, S101 -- Pytest module.
import ast
from datetime import UTC, datetime
from pathlib import Path
from runpy import run_path
from unittest.mock import Mock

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
    result = module["completed_bar"]({"regularMarket": {"bars": rows}}, cutoff)
    assert result == {"bar_start": "2026-12-01T14:53:00+00:00", "close": 12}


@pytest.mark.parametrize("status", [302, 401, 429])
def test_private_command_reports_only_status_on_provider_failure(monkeypatch, capsys, status):
    fake_value = "fixture-only"
    connection = Mock()
    response = connection.getresponse.return_value
    response.status = status
    response.reason = fake_value
    connect = Mock(return_value=connection)
    monkeypatch.setitem(module["request"].__globals__, "HTTPSConnection", connect)
    monkeypatch.setenv("PUBLIC_ACCESS_TOKEN", fake_value)
    monkeypatch.setattr("sys.argv", ["public_bars.py", "AAPL"])
    assert module["main"]() == 1
    captured = capsys.readouterr()
    assert not captured.out
    assert captured.err.strip() == f"Public returned HTTP {status}."
    connect.assert_called_once_with("api.public.com", timeout=10)
    assert connection.request.call_args.kwargs["headers"] == {
        "Authorization": "Bearer fixture-only",
    }
    response.read.assert_not_called()
