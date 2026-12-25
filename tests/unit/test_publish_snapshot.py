# ruff: noqa: INP001, S101 -- Offline private publisher fixtures.
import json
import sys
from datetime import datetime, timedelta
from pathlib import Path

import pg8000.exceptions
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
import publish_snapshot

OPEN = datetime.fromisoformat("2026-12-11T09:30:00-05:00")
CLOSE = OPEN.replace(hour=16)
CUTOFF = OPEN + timedelta(minutes=10)
SESSION = publish_snapshot.Session(OPEN, CLOSE, "a" * 64)


def bar(minutes_after_open, close=10.5):
    return {"bar_start": (OPEN + timedelta(minutes=minutes_after_open)).isoformat(), "close": close}


def test_payload_keeps_each_bar_time_and_marks_missing_prices():
    bars = {
        "MSFT": bar(9),
        "AAPL": bar(4, 200.25),
        "ZZZ": None,
        "PREV": bar(-1),  # Ends at the open: not part of this session.
        "LATE": bar(10),  # Ends after the cutoff.
    }

    payload = publish_snapshot.build_payload(bars, CUTOFF, 2, SESSION)

    assert payload == {
        "session_date": "2026-12-11",
        "session_open": OPEN.isoformat(),
        "session_close": CLOSE.isoformat(),
        "cutoff": CUTOFF.isoformat(),
        "universe_sha256": "a" * 64,
        "fresh": 2,
        "rows": [
            {
                "symbol": "AAPL",
                "close": 200.25,
                "bar_end": (OPEN + timedelta(minutes=5)).isoformat(),
            },
            {"symbol": "LATE", "close": None, "bar_end": None},
            {"symbol": "MSFT", "close": 10.5, "bar_end": CUTOFF.isoformat()},
            {"symbol": "PREV", "close": None, "bar_end": None},
            {"symbol": "ZZZ", "close": None, "bar_end": None},
        ],
    }
    json.dumps(payload, allow_nan=False)


class FakeConnection:
    def __init__(self, outcome):
        self.outcome = outcome
        self.calls = []
        self.closed = False

    def run(self, sql, **params: str):
        self.calls.append((sql, params))
        if isinstance(self.outcome, Exception):
            raise self.outcome
        return [[self.outcome]]

    def close(self):
        self.closed = True


def publisher_for(*outcomes, clock=None):
    connections = []
    pending = iter(outcomes)

    def connect(timeout):
        assert 0 < timeout <= publish_snapshot.BUDGET_SECONDS
        outcome = next(pending)
        if isinstance(outcome, OSError):
            raise outcome
        connections.append(FakeConnection(outcome))
        return connections[-1]

    kwargs = {"clock": clock} if clock else {}
    return publish_snapshot.Publisher(connect, **kwargs), connections


PAYLOAD = publish_snapshot.build_payload({"AAPL": bar(9)}, CUTOFF, 1, SESSION)


@pytest.mark.parametrize("result", ["published", "duplicate"])
def test_publish_reports_the_database_result(result):
    publisher, connections = publisher_for(result)
    assert publisher.publish(PAYLOAD) == {"publish": result, "cutoff": CUTOFF.isoformat()}
    ((sql, params),) = connections[0].calls
    assert "publish_snapshot" in sql
    assert json.loads(params["payload"]) == PAYLOAD
    assert connections[0].closed


@pytest.mark.parametrize(
    ("second", "extra"),
    [("stored", {}), (pg8000.exceptions.DatabaseError("no such function"), {"volume": "rejected"})],
)
def test_sweep_stores_volume_without_failing_the_publish(second, extra):
    publisher, connections = publisher_for("published", second)
    bars = {"AAPL": bar(9) | {"volume": 700}, "MSFT": bar(9), "ZZZ": None}

    record = publisher.publish_sweep(bars, CUTOFF, 2, SESSION)

    assert record == {"publish": "published", "cutoff": CUTOFF.isoformat()} | extra
    ((sql, params),) = connections[1].calls
    assert "publish_volume" in sql
    assert params["day"] == "2026-12-11"
    assert params["cutoff"] == CUTOFF.isoformat()
    assert json.loads(params["volumes"]) == {"AAPL": 700}
    assert "volume" not in connections[0].calls[0][1]["payload"]


def test_failed_publish_or_no_volume_writes_no_volume():
    rejected = pg8000.exceptions.DatabaseError("newer")
    publisher, connections = publisher_for(rejected)
    publisher.publish_sweep({"AAPL": bar(9) | {"volume": 1}}, CUTOFF, 1, SESSION)
    assert len(connections) == 1
    publisher, connections = publisher_for("published")
    publisher.publish_sweep({"AAPL": bar(9)}, CUTOFF, 1, SESSION)
    assert len(connections) == 1


def test_publish_retries_a_lost_connection_once():
    lost = pg8000.exceptions.InterfaceError("network error")
    publisher, connections = publisher_for(lost, "duplicate")
    assert publisher.publish(PAYLOAD)["publish"] == "duplicate"
    assert len(connections) == len(["lost", "retried"])


@pytest.mark.parametrize(
    ("outcomes", "reason"),
    [
        ([pg8000.exceptions.DatabaseError("a newer snapshot already exists")], "rejected"),
        ([OSError("refused"), OSError("refused")], "connection"),
    ],
)
def test_publish_failure_is_reported_without_details(outcomes, reason):
    publisher, connections = publisher_for(*outcomes)
    record = publisher.publish(PAYLOAD)
    assert record == {"publish": "failed", "cutoff": CUTOFF.isoformat(), "reason": reason}
    assert len(connections) == sum(not isinstance(o, OSError) for o in outcomes)


def test_publish_stops_at_its_time_budget():
    times = iter([0, 11])
    publisher, connections = publisher_for("published", clock=lambda: next(times))
    assert publisher.publish(PAYLOAD)["reason"] == "timeout"
    assert connections == []


def test_collector_day_accepts_only_known_statuses():
    publisher, connections = publisher_for(None)
    assert publisher.record_day(OPEN.date(), "collecting") == {
        "collector_day": "collecting",
        "date": "2026-12-11",
    }
    assert connections[0].calls[0][1] == {"day": "2026-12-11", "status": "collecting"}
    with pytest.raises(ValueError, match="Unknown collector day status"):
        publisher.record_day(OPEN.date(), "passed")


def test_publisher_is_off_without_the_private_setting(monkeypatch):
    monkeypatch.delenv(publish_snapshot.DSN_ENV, raising=False)
    assert publish_snapshot.Publisher.from_env() is None


def test_publish_dsn_must_name_a_postgres_user_and_host():
    with pytest.raises(ValueError, match="postgresql://"):
        publish_snapshot.connector("https://example.invalid/db", None)
