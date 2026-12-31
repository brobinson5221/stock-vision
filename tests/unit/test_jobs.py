# ruff: noqa: INP001, S101, S105 -- Offline checks with made-up secrets.
"""The hand-run and after-close jobs: exit codes, result words, and no secrets in output."""

import json
import subprocess
import sys
from datetime import date, datetime, timedelta
from pathlib import Path
from runpy import run_path
from types import SimpleNamespace
from zoneinfo import ZoneInfo

import httpx
import pytest

SCRIPTS = Path(__file__).resolve().parents[2] / "scripts"
sys.path.insert(0, str(SCRIPTS))
import backup_history  # noqa: E402
import publish_dividends  # noqa: E402
import publish_earnings  # noqa: E402
import publish_filings  # noqa: E402
import publish_fundamentals  # noqa: E402
import publish_insiders  # noqa: E402
import publish_news  # noqa: E402
import publish_snapshot  # noqa: E402
import publish_splits  # noqa: E402
import publish_surprises  # noqa: E402

session_module = run_path(str(SCRIPTS / "public_session.py"))
EASTERN = ZoneInfo("America/New_York")
DAY = date(2026, 12, 31)  # A Thursday that ends both its week and its month.
SECRET = "made-up-secret-value"


class Recorded:
    """A publisher whose database answers every call with one stored value."""

    def __init__(self, value):
        self.value = value
        self.sql = []
        self.publisher = publish_snapshot.Publisher(lambda _timeout: self)

    def run(self, sql, **_params: object):
        self.sql.append(sql)
        return [[self.value]]

    def close(self):
        pass


@pytest.mark.parametrize(
    ("method", "args"),
    [
        ("sweep_counts", (DAY, DAY)),
        ("morning_brief", (DAY,)),
        ("weekend_recap", (DAY, DAY)),
        ("monthly_recap", (DAY, DAY)),
        ("snapshot_symbols", ()),
        ("stale_analyst_symbols", (3,)),
        ("due_price_alerts", ()),
        ("due_filter_alerts", ()),
    ],
)
def test_every_database_read_decodes_its_reply_or_says_nothing(method, args):
    stored = Recorded('["x"]')
    assert getattr(stored.publisher, method)(*args) == ["x"]
    assert f"private_prices.{method}(" in stored.sql[0]
    assert getattr(Recorded(None).publisher, method)(*args) is None


@pytest.mark.parametrize(
    "method",
    [
        "publish_fundamentals",
        "publish_news",
        "publish_filings",
        "publish_surprises",
        "publish_insiders",
        "publish_earnings",
        "publish_companies",
        "publish_dividends",
        "publish_indexes",
        "publish_analyst_ratings",
    ],
)
def test_every_database_write_reports_a_result_word(method):
    assert getattr(Recorded("published").publisher, method)([]) == "published"
    assert getattr(Recorded(None).publisher, method)([]) == "failed"


def test_alert_and_email_records_reach_the_database():
    stored = Recorded(None)
    stored.publisher.mark_price_alerts([{"symbol": "AAA"}])
    assert stored.publisher.record_email("weekly_report", DAY, sent=True) is None
    assert "mark_price_alerts" in stored.sql[0]
    assert "record_email" in stored.sql[1]


JOBS = (publish_fundamentals, publish_news, publish_filings, publish_surprises, publish_insiders)


def prepare(monkeypatch, module, result):
    """Give a job's command made-up secrets and a fixed result from its run."""
    monkeypatch.setattr(publish_fundamentals, "getenv", lambda _name: SECRET)
    if module in (publish_news, publish_filings, publish_surprises, publish_insiders):
        monkeypatch.setattr(module, "secret", lambda *_: SECRET)
    monkeypatch.setattr(module, "connector", lambda *_: None)

    def run(*_args, **_kwargs: object):
        if isinstance(result, Exception):
            raise result
        return result

    monkeypatch.setattr(module, "run", run)
    monkeypatch.setattr("sys.argv", ["job"])


@pytest.mark.parametrize("module", [*JOBS])
@pytest.mark.parametrize(
    ("result", "status"),
    [
        ("published", 0),
        ("rejected", 1),
        ("timeout", 1),
        ("no_tickers", 1),
        ("key_refused", 1),
        ("too_little_data", 1),
        (OSError(SECRET), 1),
        (ValueError(SECRET), 1),
    ],
)
def test_a_job_exits_nonzero_unless_it_published(monkeypatch, capsys, module, result, status):
    prepare(monkeypatch, module, result)
    assert module.main() == status
    assert SECRET not in "".join(capsys.readouterr())


@pytest.mark.parametrize("module", [*JOBS])
def test_a_job_without_its_secrets_stops_before_connecting(monkeypatch, module):
    prepare(monkeypatch, module, AssertionError("ran"))
    monkeypatch.setattr(module, "secret", lambda *_: None)
    with pytest.raises(SystemExit, match="2"):
        module.main()


@pytest.mark.parametrize(
    ("module", "extra"),
    [
        (publish_fundamentals, ()),
        (publish_news, (DAY,)),
        (publish_filings, (DAY,)),
        (publish_surprises, ()),
        (publish_insiders, (DAY,)),
        (publish_earnings, (DAY,)),
    ],
)
@pytest.mark.parametrize(
    ("status", "word"),
    [(403, "key_refused"), (500, "too_little_data")],
)
def test_a_refused_or_broken_provider_writes_nothing(monkeypatch, module, extra, status, word):
    client = httpx.Client
    reply = httpx.MockTransport(lambda _request: httpx.Response(status))
    monkeypatch.setattr(module.httpx, "Client", lambda **kw: client(transport=reply, **kw))
    monkeypatch.setattr(module.time, "sleep", lambda _seconds: None)
    for name in ("fetch", "collect"):  # Their default sleep was bound when they were defined.
        function = getattr(module, name)
        if function.__defaults__:
            defaults = tuple(
                (lambda _: None) if callable(value) and value.__name__ == "sleep" else value
                for value in function.__defaults__
            )
            monkeypatch.setattr(function, "__defaults__", defaults)
    # Five, so a weekday's fifth is never empty. No publish method at all.
    publisher = SimpleNamespace(snapshot_symbols=lambda: ["AAA", "BBB", "CCC", "DDD", "EEE"])
    assert module.run(SECRET, publisher, *extra) == word
    for empty in (None, []):
        publisher = SimpleNamespace(snapshot_symbols=lambda empty=empty: empty)
        assert module.run(SECRET, publisher, *extra) == "no_tickers"


@pytest.mark.parametrize(
    ("loader", "module", "args"),
    [
        ("load_fundamentals", publish_fundamentals, (DAY, datetime(2000, 1, 1, tzinfo=EASTERN))),
        ("load_earnings", publish_earnings, (DAY,)),
        ("load_news", publish_news, (DAY,)),
        ("load_filings", publish_filings, (DAY,)),
        ("load_surprises", publish_surprises, (DAY,)),
        ("load_insiders", publish_insiders, (DAY,)),
        ("load_splits", publish_splits, (DAY,)),
        ("load_dividends", publish_dividends, (DAY,)),
    ],
)
def test_an_after_close_fetch_that_crashes_is_reported_without_its_message(
    monkeypatch,
    capsys,
    loader,
    module,
    args,
):
    for name in (
        "FINNHUB_API_KEY",
        "STOCK_VISION_EARNINGS",
        "STOCK_VISION_NEWS",
        "STOCK_VISION_FILINGS",
        "STOCK_VISION_SURPRISES",
        "STOCK_VISION_INSIDERS",
        "ALPACA_API_KEY_ID",
        "ALPACA_API_SECRET_KEY",
        "STOCK_VISION_SPLITS",
        "STOCK_VISION_DIVIDENDS",
    ):
        monkeypatch.setenv(name, "on")

    def run(*_args, **_kwargs: object):
        raise RuntimeError(SECRET)

    monkeypatch.setattr(module, "run", run)
    session_module[loader](object(), *args)
    out = capsys.readouterr().out
    assert json.loads(out)["date"] == DAY.isoformat()
    assert "error" in out
    assert SECRET not in out
    session_module[loader](None, *args)
    assert not capsys.readouterr().out


@pytest.mark.parametrize(
    ("sender", "name", "read"),
    [
        ("send_weekly_report", "weekly_report", "sweep_counts"),
        ("send_weekend_recap", "weekend_recap", "weekend_recap"),
        ("send_monthly_recap", "monthly_recap", "monthly_recap"),
    ],
)
def test_an_email_whose_data_never_arrives_gives_up_at_the_deadline(
    monkeypatch,
    capsys,
    sender,
    name,
    read,
):
    monkeypatch.setenv("STOCK_VISION_REPORT_RESEND_KEY", SECRET)
    monkeypatch.setenv("STOCK_VISION_REPORT_EMAIL", "owner@example.test")
    closed = datetime(2026, 12, 31, 16, tzinfo=EASTERN)
    clock = closed
    namespace = session_module["main"].__globals__
    monkeypatch.setitem(namespace, "now", lambda: clock)

    def sleep(seconds):
        nonlocal clock
        clock += timedelta(seconds=seconds)

    monkeypatch.setitem(namespace, "sleep", sleep)
    publisher = SimpleNamespace(record_email=lambda *_: None, **{read: lambda *_: None})
    deadline = closed + timedelta(hours=1)
    session_module[sender](publisher, DAY, closed, deadline, EASTERN)
    out = capsys.readouterr().out
    assert f'"{name}": "failed"' in out
    assert clock < deadline
    assert SECRET not in out
    assert "owner@" not in out


def test_a_failed_database_command_never_repeats_what_it_printed(monkeypatch):
    monkeypatch.setattr(backup_history.shutil, "which", lambda _name: "npx")
    failed = subprocess.CompletedProcess([], 1, stdout=SECRET, stderr=SECRET)
    monkeypatch.setattr(backup_history.subprocess, "run", lambda *_a, **_k: failed)
    with pytest.raises(RuntimeError) as error:
        backup_history.cli_query("ref")("select 1")
    assert SECRET not in str(error.value)


@pytest.mark.parametrize(
    ("write", "flag", "rows"),
    [(False, "--read-only", [1]), (True, "--yes", [])],
)
def test_the_backup_reads_read_only_unless_it_is_restoring(monkeypatch, write, flag, rows):
    commands = []

    def run(command, **_kwargs: object):
        commands.append(command)
        return subprocess.CompletedProcess(command, 0, stdout="[1]")

    monkeypatch.setattr(backup_history.shutil, "which", lambda _name: "npx")
    monkeypatch.setattr(backup_history.subprocess, "run", run)
    assert backup_history.cli_query("ref", write=write)("select 1") == rows
    assert flag in commands[0]
    assert ("--read-only" in commands[0]) is not write


def test_restore_writes_nothing_without_the_typed_word(monkeypatch):
    monkeypatch.setattr("sys.argv", ["backup", "restore", "file.gz", "--remote", "abcdefgh"])
    monkeypatch.setattr("builtins.input", lambda _prompt: "yes")
    monkeypatch.setattr(backup_history, "restore", lambda *_: pytest.fail("restored"))
    with pytest.raises(SystemExit, match="Nothing was changed"):
        backup_history.main()


@pytest.mark.parametrize("remote", ["a&b", "x%y", "has space"])
def test_backup_refuses_a_remote_a_shell_could_misread(monkeypatch, remote):
    monkeypatch.setattr("sys.argv", ["backup", "save", "--remote", remote])
    with pytest.raises(SystemExit, match="2"):
        backup_history.main()
