# ruff: noqa: INP001, S101 -- Offline effective-session membership fixtures.
import json
from datetime import date
from pathlib import Path
from runpy import run_path

import pytest

module = run_path(str(Path(__file__).resolve().parents[2] / "scripts/refresh_sp500.py"))
main = module["main"]
FRIDAY = "2026-12-18"
MONDAY = "2026-12-21"
CHECKED_ON = "2026-12-17"
BEFORE = [f"S{number:03}" for number in range(498)] + ["ABC A", "ABC.B", "ZZZ"]
AFTER = [*BEFORE[2:], "NEW1", "NEW2"]
STALE_EXIT = 3
USAGE_EXIT = 2
CHANGE = {"effective_session": MONDAY, "add": ["NEW1", "NEW2"], "remove": ["S000", "S001"]}


def write_candidate(path, symbols, source_date):
    payload = {"source_date": source_date, "symbol_count": len(symbols), "symbols": symbols}
    path.write_text(json.dumps(payload), encoding="utf-8")


def write_notice(path, changes=(CHANGE,), checked_on=CHECKED_ON):
    path.write_text(json.dumps({"checked_on": checked_on, "changes": list(changes)}), "utf-8")


@pytest.fixture(autouse=True)
def exchange_today(monkeypatch):
    today = {"value": date.fromisoformat(MONDAY)}
    monkeypatch.setitem(main.__globals__, "exchange_today", lambda: today["value"])
    return today


@pytest.fixture
def files(tmp_path):
    paths = {
        name: tmp_path / name
        for name in ("candidate.json", "provider.txt", "notice.json", "verified.json")
    }
    provider = [*BEFORE[:498], "ABC-A", "ABC-B", "ZZZ", "NEW1", "NEW2"]
    paths["provider.txt"].write_text("\n".join(provider), encoding="utf-8")
    write_notice(paths["notice.json"])
    return paths


def refresh(files, session, source_date=None, *, capsys):
    argv = [
        str(files["candidate.json"]),
        str(files["provider.txt"]),
        str(files["verified.json"]),
        "--source-date",
        source_date or session,
        "--session",
        session,
        "--changes",
        str(files["notice.json"]),
    ]
    status = main(argv)
    return status, json.loads(capsys.readouterr().out)


def save(files, symbols, session, capsys):
    write_candidate(files["candidate.json"], symbols, session)
    status, report = refresh(files, session, capsys=capsys)
    assert (status, report["result"]) == (0, "updated")
    return files["verified.json"].read_bytes()


def test_rebalance_waits_for_its_effective_session(files, capsys):
    friday = save(files, BEFORE, FRIDAY, capsys)
    assert json.loads(friday)["effective_session"] == FRIDAY

    write_candidate(files["candidate.json"], AFTER, FRIDAY)
    status, report = refresh(files, FRIDAY, capsys=capsys)
    assert (status, report["result"], report["reason"]) == (0, "fallback", "future_membership")
    assert files["verified.json"].read_bytes() == friday

    write_candidate(files["candidate.json"], AFTER, MONDAY)
    status, report = refresh(files, MONDAY, capsys=capsys)
    monday = json.loads(files["verified.json"].read_bytes())
    assert (status, report["result"]) == (0, "updated")
    assert monday["effective_session"] == MONDAY
    assert monday["symbol_count"] == len(BEFORE)
    assert monday["sha256"] != json.loads(friday)["sha256"]
    assert {"NEW1", "NEW2"} <= set(monday["symbols"])
    assert not {"S000", "S001"} & set(monday["symbols"])

    status, report = refresh(files, MONDAY, capsys=capsys)
    assert (status, report["result"], report["sha256"]) == (0, "unchanged", monday["sha256"])


def test_future_membership_without_saved_list_is_unavailable(files, capsys):
    write_candidate(files["candidate.json"], AFTER, FRIDAY)
    status, report = refresh(files, FRIDAY, capsys=capsys)
    assert status == 1
    assert report == {"result": "unavailable", "reason": "future_membership"}
    assert not files["verified.json"].exists()


def test_stale_list_after_effective_session_is_flagged(files, capsys):
    friday = save(files, BEFORE, FRIDAY, capsys)
    write_candidate(files["candidate.json"], BEFORE, MONDAY)
    status, report = refresh(files, MONDAY, capsys=capsys)
    assert status == STALE_EXIT
    assert report["result"] == "stale_fallback"
    assert report["reason"] == "stale_membership"
    assert report["stale_for_session"] is True
    assert report["effective_session"] == FRIDAY
    assert files["verified.json"].read_bytes() == friday


@pytest.mark.parametrize("session", [FRIDAY, MONDAY])
def test_partial_change_is_rejected_on_either_side(files, capsys, session):
    partial = [*BEFORE[1:], "NEW1"]
    write_candidate(files["candidate.json"], partial, session)
    status, report = refresh(files, session, capsys=capsys)
    expected = "future_membership" if session == FRIDAY else "stale_membership"
    assert (status, report["reason"]) == (1, expected)
    assert not files["verified.json"].exists()


def test_unreadable_candidate_falls_back_to_eligible_list(files, capsys):
    friday = save(files, BEFORE, FRIDAY, capsys)
    files["candidate.json"].unlink()
    status, report = refresh(files, FRIDAY, capsys=capsys)
    assert (status, report["result"], report["reason"]) == (0, "fallback", "invalid_candidate")
    assert files["verified.json"].read_bytes() == friday


def test_early_list_saved_by_the_dateless_command_is_not_reused(files, capsys):
    write_candidate(files["candidate.json"], AFTER, FRIDAY)
    legacy = [str(files[name]) for name in ("candidate.json", "provider.txt", "verified.json")]
    assert main([*legacy, "--source-date", FRIDAY]) == 0
    capsys.readouterr()
    early = files["verified.json"].read_bytes()
    assert "effective_session" not in json.loads(early)

    files["candidate.json"].unlink()
    status, report = refresh(files, FRIDAY, capsys=capsys)
    assert status == 1
    assert report == {"result": "unavailable", "reason": "invalid_candidate"}
    assert json.loads(files["verified.json"].read_bytes())["sha256"] == json.loads(early)["sha256"]


def test_list_saved_for_a_later_session_is_not_used_earlier(files, capsys):
    monday = save(files, AFTER, MONDAY, capsys)
    write_candidate(files["candidate.json"], BEFORE, FRIDAY)
    status, report = refresh(files, FRIDAY, capsys=capsys)
    assert status == 1
    assert report == {"result": "unavailable", "reason": "session_regressed"}
    assert files["verified.json"].read_bytes() == monday


def test_write_failure_reports_stale_saved_list(files, capsys, monkeypatch):
    friday = save(files, BEFORE, FRIDAY, capsys)
    write_candidate(files["candidate.json"], AFTER, MONDAY)

    def fail_replace(*_):
        message = "simulated write failure"
        raise OSError(message)

    monkeypatch.setattr(Path, "replace", fail_replace)
    status, report = refresh(files, MONDAY, capsys=capsys)
    assert (status, report["result"], report["reason"]) == (
        STALE_EXIT,
        "stale_fallback",
        "write_failed",
    )
    assert files["verified.json"].read_bytes() == friday


@pytest.mark.parametrize(
    "notice",
    [
        None,
        '{"checked_on": "2026-12-17", "checked_on": "2026-12-17", "changes": []}',
        json.dumps({"checked_on": "2026-12-19", "changes": []}),
        json.dumps({"checked_on": "2026-12-10", "changes": []}),
        json.dumps({"checked_on": "2026-12-17", "changes": [{**CHANGE, "remove": ["NEW1"]}]}),
        json.dumps({"checked_on": "2026-12-17", "changes": [CHANGE, CHANGE]}),
        json.dumps({"checked_on": "2026-12-17", "changes": [{**CHANGE, "add": [], "remove": []}]}),
        json.dumps({"checked_on": "2026-12-17", "changes": [{**CHANGE, "add": ["bad/x"]}]}),
        json.dumps({"checked_on": "2026-12-17", "changes": {}}),
        json.dumps({"checked_on": "2026-12-17"}),
    ],
    ids=[
        "missing",
        "duplicate-key",
        "checked-after-session",
        "eight-days-old",
        "add-and-remove",
        "repeated-entry",
        "empty-entry",
        "bad-ticker",
        "changes-not-list",
        "no-changes-key",
    ],
)
def test_invalid_notice_never_publishes_or_reuses(files, capsys, notice):
    friday = save(files, BEFORE, FRIDAY, capsys)
    if notice is None:
        files["notice.json"].unlink()
    else:
        files["notice.json"].write_text(notice, encoding="utf-8")
    write_candidate(files["candidate.json"], BEFORE, FRIDAY)
    status, report = refresh(files, FRIDAY, capsys=capsys)
    assert status == 1
    assert report == {"result": "unavailable", "reason": "invalid_changes"}
    assert files["verified.json"].read_bytes() == friday


def test_dated_empty_notice_accepts_candidate(files, capsys):
    write_notice(files["notice.json"], changes=())
    save(files, AFTER, FRIDAY, capsys)


def test_weekend_effective_date_applies_to_next_session(files, capsys):
    write_notice(files["notice.json"], [{**CHANGE, "effective_session": "2026-12-19"}])
    save(files, BEFORE, FRIDAY, capsys)
    write_candidate(files["candidate.json"], BEFORE, MONDAY)
    status, report = refresh(files, MONDAY, capsys=capsys)
    assert (status, report["reason"]) == (STALE_EXIT, "stale_membership")


@pytest.mark.parametrize("collision", ["notice.json", "candidate.json", "provider.txt"])
def test_output_must_differ_from_every_input(files, collision, capsys):
    files["verified.json"] = files[collision]
    with pytest.raises(SystemExit):
        refresh(files, FRIDAY, capsys=capsys)
    with pytest.raises(ValueError, match="separate"):
        module["refresh_session"](
            files["candidate.json"],
            files["provider.txt"],
            files["verified.json"],
            notice=files["notice.json"],
            expected_source_date=None,
            session=None,
        )


@pytest.mark.parametrize(
    "argv",
    [
        ["--source-date", FRIDAY, "--session", FRIDAY],
        ["--source-date", FRIDAY, "--changes", "notice.json"],
        ["--record"],
        ["--session", FRIDAY, "--changes", "notice.json"],
    ],
)
def test_session_arguments_go_together(argv):
    with pytest.raises(SystemExit):
        main(["candidate.json", "provider.txt", "verified.json", *argv])


def test_record_reports_snapshots_without_writing(files, capsys):
    friday = save(files, BEFORE, FRIDAY, capsys)
    base = [str(files[name]) for name in ("candidate.json", "provider.txt", "verified.json")]
    notice = ["--changes", str(files["notice.json"])]

    for symbols, state, added in (
        (BEFORE, "pending", []),
        ([*BEFORE[1:], "NEW1"], "partial", ["NEW1"]),
        (AFTER, "reflected", ["NEW1", "NEW2"]),
    ):
        write_candidate(files["candidate.json"], symbols, FRIDAY)
        assert main([*base, "--record", "--session", MONDAY, *notice]) == 0
        report = json.loads(capsys.readouterr().out)
        assert report["changes"] == [{"effective_session": MONDAY, "state": state}]
        assert report["added"] == added
        assert report["source_date"] == FRIDAY
        assert report["session"] == MONDAY
        assert report["provider_missing_count"] == 0
        assert report["recorded_at"].endswith("+00:00")
        assert files["verified.json"].read_bytes() == friday

    files["candidate.json"].write_text("{", encoding="utf-8")
    assert main([*base, "--record", "--session", MONDAY, *notice]) == 1
    assert json.loads(capsys.readouterr().out) == {"result": "unreadable"}


def test_future_session_cannot_save_early(files, capsys, exchange_today):
    exchange_today["value"] = date.fromisoformat(FRIDAY)
    write_candidate(files["candidate.json"], AFTER, FRIDAY)
    status, report = refresh(files, MONDAY, FRIDAY, capsys=capsys)
    assert (status, report) == (1, {"result": "unavailable", "reason": "future_session"})
    assert not files["verified.json"].exists()

    base = [str(files[name]) for name in ("candidate.json", "provider.txt", "verified.json")]
    notice = ["--changes", str(files["notice.json"])]
    assert main([*base, "--record", "--session", MONDAY, *notice]) == 0
    assert json.loads(capsys.readouterr().out)["changes"][0]["state"] == "reflected"
    assert not files["verified.json"].exists()


def history(files):
    return json.loads(files["verified.json"].with_name("verified.json.changes.json").read_bytes())


KNOWN = [{"effective_session": MONDAY, "add": ["NEW1", "NEW2"], "remove": ["S000", "S001"]}]


def test_notice_cannot_drop_a_known_change(files, capsys):
    friday = save(files, BEFORE, FRIDAY, capsys)
    assert history(files) == {"known_changes": KNOWN}
    write_notice(files["notice.json"], changes=(), checked_on=MONDAY)
    write_candidate(files["candidate.json"], BEFORE, MONDAY)
    status, report = refresh(files, MONDAY, capsys=capsys)
    assert (status, report) == (1, {"result": "unavailable", "reason": "invalid_changes"})
    assert files["verified.json"].read_bytes() == friday


def test_same_session_retry_cannot_undo_an_applied_rebalance(files, capsys):
    monday = save(files, AFTER, MONDAY, capsys)
    write_notice(files["notice.json"], changes=(), checked_on=MONDAY)
    write_candidate(files["candidate.json"], BEFORE, MONDAY)
    status, report = refresh(files, MONDAY, capsys=capsys)
    assert (status, report) == (1, {"result": "unavailable", "reason": "invalid_changes"})
    assert files["verified.json"].read_bytes() == monday


def test_fallback_remembers_a_newly_seen_notice(files, capsys):
    write_notice(files["notice.json"], changes=())
    friday = save(files, BEFORE, FRIDAY, capsys)
    write_notice(files["notice.json"])
    write_candidate(files["candidate.json"], AFTER, FRIDAY)
    status, report = refresh(files, FRIDAY, capsys=capsys)
    assert (status, report["result"], report["reason"]) == (0, "fallback", "future_membership")
    assert history(files) == {"known_changes": KNOWN}
    assert files["verified.json"].read_bytes() == friday

    write_notice(files["notice.json"], changes=(), checked_on=MONDAY)
    files["candidate.json"].unlink()
    status, report = refresh(files, MONDAY, capsys=capsys)
    assert (status, report) == (1, {"result": "unavailable", "reason": "invalid_changes"})

    write_notice(files["notice.json"], checked_on=MONDAY)
    status, report = refresh(files, MONDAY, capsys=capsys)
    assert (status, report["result"]) == (STALE_EXIT, "stale_fallback")


def test_failed_first_refresh_still_remembers_the_notice(files, capsys):
    write_candidate(files["candidate.json"], AFTER, FRIDAY)
    status, report = refresh(files, FRIDAY, capsys=capsys)
    assert (status, report["reason"]) == (1, "future_membership")
    assert not files["verified.json"].exists()
    assert history(files) == {"known_changes": KNOWN}

    write_notice(files["notice.json"], changes=(), checked_on=MONDAY)
    write_candidate(files["candidate.json"], BEFORE, MONDAY)
    status, report = refresh(files, MONDAY, capsys=capsys)
    assert (status, report) == (1, {"result": "unavailable", "reason": "invalid_changes"})
    assert not files["verified.json"].exists()


def test_history_write_failure_keeps_saved_list(files, capsys, monkeypatch):
    write_notice(files["notice.json"], changes=())
    friday = save(files, BEFORE, FRIDAY, capsys)
    write_notice(files["notice.json"])

    def fail_replace(*_):
        message = "simulated write failure"
        raise OSError(message)

    monkeypatch.setattr(Path, "replace", fail_replace)
    status, report = refresh(files, FRIDAY, capsys=capsys)
    assert (status, report) == (1, {"result": "unavailable", "reason": "write_failed"})
    assert files["verified.json"].read_bytes() == friday
    assert history(files) == {"known_changes": []}


def test_corrupt_history_fails_closed(files, capsys):
    friday = save(files, BEFORE, FRIDAY, capsys)
    files["verified.json"].with_name("verified.json.changes.json").write_text("{", "utf-8")
    status, report = refresh(files, FRIDAY, capsys=capsys)
    assert (status, report) == (1, {"result": "unavailable", "reason": "invalid_history"})
    assert files["verified.json"].read_bytes() == friday


def test_re_added_ticker_is_refused_until_supported(files, capsys):
    save(files, AFTER, MONDAY, capsys)
    later = {"effective_session": "2026-12-22", "add": ["S000"], "remove": ["NEW1"]}
    write_notice(files["notice.json"], [CHANGE, later], checked_on=MONDAY)
    status, report = refresh(files, MONDAY, capsys=capsys)
    assert (status, report) == (1, {"result": "unavailable", "reason": "invalid_changes"})


def test_dateless_command_cannot_overwrite_session_list(files, capsys):
    friday = save(files, BEFORE, FRIDAY, capsys)
    legacy = [str(files[name]) for name in ("candidate.json", "provider.txt", "verified.json")]
    write_candidate(files["candidate.json"], AFTER, MONDAY)
    assert main([*legacy, "--source-date", MONDAY]) == USAGE_EXIT
    assert "Session-managed" in capsys.readouterr().err
    assert files["verified.json"].read_bytes() == friday


def test_dateless_retry_cannot_bypass_a_failed_first_refresh(files, capsys):
    write_candidate(files["candidate.json"], AFTER, FRIDAY)
    assert refresh(files, FRIDAY, capsys=capsys)[0] == 1
    remembered = history(files)
    legacy = [str(files[name]) for name in ("candidate.json", "provider.txt", "verified.json")]
    assert main([*legacy, "--source-date", FRIDAY]) == USAGE_EXIT
    assert "Session-managed" in capsys.readouterr().err
    assert not files["verified.json"].exists()
    assert history(files) == remembered


def test_session_list_without_history_fails_closed(files, capsys):
    monday = save(files, AFTER, MONDAY, capsys)
    files["verified.json"].with_name("verified.json.changes.json").unlink()
    write_notice(files["notice.json"], changes=(), checked_on=MONDAY)
    write_candidate(files["candidate.json"], BEFORE, MONDAY)
    status, report = refresh(files, MONDAY, capsys=capsys)
    assert (status, report) == (1, {"result": "unavailable", "reason": "invalid_history"})
    assert files["verified.json"].read_bytes() == monday


def test_weekend_session_is_refused(files, capsys, exchange_today):
    exchange_today["value"] = date.fromisoformat("2026-12-19")
    write_candidate(files["candidate.json"], AFTER, FRIDAY)
    status, report = refresh(files, "2026-12-19", FRIDAY, capsys=capsys)
    assert (status, report) == (1, {"result": "unavailable", "reason": "closed_session"})
    assert not files["verified.json"].exists()


def test_candidate_carrying_a_session_is_rejected(files, capsys):
    payload = {
        "source_date": FRIDAY,
        "symbol_count": len(AFTER),
        "symbols": AFTER,
        "effective_session": MONDAY,
    }
    files["candidate.json"].write_text(json.dumps(payload), encoding="utf-8")
    legacy = [str(files[name]) for name in ("candidate.json", "provider.txt", "verified.json")]
    assert main([*legacy, "--source-date", FRIDAY]) == 1
    assert json.loads(capsys.readouterr().out) == {"result": "unavailable"}
    assert not files["verified.json"].exists()
    status, report = refresh(files, FRIDAY, capsys=capsys)
    assert (status, report["reason"]) == (1, "invalid_candidate")
