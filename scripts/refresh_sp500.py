# ruff: noqa: INP001 -- Standalone private membership refresh command.
"""Validate a dated S&P 500 constituent export and retain the last verified list."""

import argparse
import json
import re
import sys
from datetime import UTC, date, datetime, timedelta
from hashlib import sha256
from os import fsync
from pathlib import Path
from tempfile import NamedTemporaryFile
from zoneinfo import ZoneInfo

MIN_SYMBOLS = 500
MAX_SYMBOLS = 510
TICKER = re.compile(r"[A-Z0-9]+(?:[ .-][A-Z0-9]+)?")
PROVIDER_TICKER = re.compile(r"[A-Z0-9]+(?:-[A-Z0-9]+)?")
NOTICE_MAX_AGE = timedelta(days=7)
EASTERN = ZoneInfo("America/New_York")
WEEKEND_START = 5
EXIT_CODES = {"updated": 0, "unchanged": 0, "fallback": 0, "stale_fallback": 3, "unavailable": 1}


def unique_fields(pairs):
    fields = dict(pairs)
    if len(fields) != len(pairs):
        message = "Duplicate membership field."
        raise ValueError(message)
    return fields


def membership(payload):
    if not isinstance(payload, dict):
        message = "Invalid membership document."
        raise TypeError(message)
    source_date = payload.get("source_date")
    count = payload.get("symbol_count")
    symbols = payload.get("symbols")
    if (
        not isinstance(source_date, str)
        or date.fromisoformat(source_date).isoformat() != source_date
        or type(count) is not int
        or not MIN_SYMBOLS <= count <= MAX_SYMBOLS
        or not isinstance(symbols, list)
        or len(symbols) != count
        or any(not isinstance(symbol, str) or not TICKER.fullmatch(symbol) for symbol in symbols)
    ):
        message = "Invalid membership date, count, or ticker."
        raise ValueError(message)
    normalized = sorted(normalize(symbol) for symbol in symbols)
    if len(set(normalized)) != count:
        message = "Duplicate normalized ticker."
        raise ValueError(message)
    digest = sha256(("\r\n".join(normalized) + "\r\n").encode("ascii")).hexdigest()
    verified = {
        "source_date": source_date,
        "symbol_count": count,
        "sha256": digest,
        "symbols": normalized,
    }
    # Lists saved before effective sessions existed have no field and stay readable.
    if "effective_session" in payload:
        verified["effective_session"] = iso_date(payload["effective_session"]).isoformat()
    return verified


def exchange_today():
    return datetime.now(EASTERN).date()


def normalize(symbol):
    return symbol.replace(" ", "-").replace(".", "-")


def iso_date(value):
    if not isinstance(value, str) or date.fromisoformat(value).isoformat() != value:
        message = "Invalid ISO date."
        raise ValueError(message)
    return date.fromisoformat(value)


def ticker_set(values, seen):
    if not isinstance(values, list) or any(
        not isinstance(symbol, str) or not TICKER.fullmatch(symbol) for symbol in values
    ):
        message = "Invalid notice ticker."
        raise ValueError(message)
    symbols = {normalize(symbol) for symbol in values}
    if len(symbols) != len(values) or symbols & seen:
        message = "A notice ticker appears more than once."
        raise ValueError(message)
    seen |= symbols
    return frozenset(symbols)


def parse_changes(entries):
    if not isinstance(entries, list):
        message = "Invalid notice changes."
        raise TypeError(message)
    seen = set()
    changes = []
    for entry in entries:
        if not isinstance(entry, dict) or entry.keys() != {"effective_session", "add", "remove"}:
            message = "Invalid notice change."
            raise ValueError(message)
        effective = iso_date(entry["effective_session"])
        added = ticker_set(entry["add"], seen)
        removed = ticker_set(entry["remove"], seen)
        if not added | removed:
            message = "Empty notice change."
            raise ValueError(message)
        changes.append((effective, added, removed))
    return changes


def serialize_changes(changes):
    return [
        {
            "effective_session": effective.isoformat(),
            "add": sorted(added),
            "remove": sorted(removed),
        }
        for effective, added, removed in sorted(changes, key=lambda change: change[0])
    ]


def load_notice(path, session):
    """Read announced index changes; the operator dates the last check of S&P DJI notices."""
    payload = json.loads(path.read_text(encoding="utf-8"), object_pairs_hook=unique_fields)
    if not isinstance(payload, dict) or payload.keys() != {"checked_on", "changes"}:
        message = "Invalid notice document."
        raise ValueError(message)
    checked_on = iso_date(payload["checked_on"])
    if not session - NOTICE_MAX_AGE <= checked_on <= session:
        message = "The notice check is missing for this session."
        raise ValueError(message)
    return parse_changes(payload["changes"])


def history_path(output):
    return output.with_name(output.name + ".changes.json")


def load_history(output, saved):
    """Read every change earlier notices announced, kept apart from the verified list."""
    path = history_path(output)
    if not path.exists():
        if saved and "effective_session" in saved:
            message = "A session-managed list is missing its notice history."
            raise ValueError(message)
        return None
    payload = json.loads(path.read_text(encoding="utf-8"), object_pairs_hook=unique_fields)
    if not isinstance(payload, dict) or payload.keys() != {"known_changes"}:
        message = "Invalid notice history."
        raise ValueError(message)
    history = serialize_changes(parse_changes(payload["known_changes"]))
    if history != payload["known_changes"]:
        message = "Invalid notice history."
        raise ValueError(message)
    return history


def keeps_known(history, changes):
    """Check that a new notice keeps every change an earlier notice announced."""
    current = serialize_changes(changes)
    return all(change in current for change in history or [])


def change_state(symbols, added, removed):
    if added <= symbols and not removed & symbols:
        return "reflected"
    if removed <= symbols and not added & symbols:
        return "pending"
    return "partial"


def notice_conflict(symbols, changes, session):
    """Name the first way a list breaks the notice for a session, if any."""
    symbols = set(symbols)
    if any(
        effective > session and change_state(symbols, added, removed) != "pending"
        for effective, added, removed in changes
    ):
        return "future_membership"
    if any(
        effective <= session and change_state(symbols, added, removed) != "reflected"
        for effective, added, removed in changes
    ):
        return "stale_membership"
    return None


def last_verified(output):
    try:
        payload = json.loads(output.read_text(encoding="utf-8"), object_pairs_hook=unique_fields)
        previous = membership(payload)
    except OSError, TypeError, ValueError:
        return None
    return previous if payload == previous else None


def publish(output, verified):
    staged = None
    try:
        with NamedTemporaryFile(
            mode="w",
            encoding="utf-8",
            dir=output.parent,
            delete=False,
        ) as file:
            staged = Path(file.name)
            json.dump(verified, file)
            file.write("\n")
            file.flush()
            fsync(file.fileno())
        staged.replace(output)
    except OSError:
        if staged is not None:
            staged.unlink(missing_ok=True)
        raise


def validate_candidate(candidate, provider, expected_source_date, previous):
    payload = json.loads(candidate.read_text(encoding="utf-8"), object_pairs_hook=unique_fields)
    verified = membership(payload)
    verified.pop("effective_session", None)
    if (
        "effective_session" in payload
        or verified["source_date"] != expected_source_date.isoformat()
        or (previous and verified["source_date"] < previous["source_date"])
    ):
        message = "Unexpected membership date."
        raise ValueError(message)
    supported = set(provider.read_text(encoding="utf-8").splitlines())
    if any(
        not PROVIDER_TICKER.fullmatch(symbol) for symbol in supported
    ) or not supported.issuperset(verified["symbols"]):
        message = "Provider ticker coverage is incomplete or invalid."
        raise ValueError(message)
    return verified


def check_paths(output, *inputs):
    resolved = {path.resolve() for path in inputs if path is not None}
    if {output.resolve(), history_path(output).resolve()} & resolved:
        message = "The output must be separate from every input."
        raise ValueError(message)


def refresh(candidate, provider, output, expected_source_date):
    check_paths(output, candidate, provider)
    previous = last_verified(output)
    if history_path(output).exists() or (previous and "effective_session" in previous):
        message = "Session-managed output; refresh it with --session and --changes."
        raise ValueError(message)
    try:
        verified = validate_candidate(candidate, provider, expected_source_date, previous)
        unchanged = previous is not None and previous["sha256"] == verified["sha256"]
        if previous != verified:
            publish(output, verified)
    except OSError, TypeError, ValueError:
        return ("fallback", previous) if previous else ("unavailable", None)
    return ("unchanged" if unchanged else "updated", verified)


def eligible(saved, changes, session):
    """Return a saved list's standing for the session, or None when it must not be used."""
    if saved is None or changes is None:
        return None
    effective = saved.get("effective_session", saved["source_date"])
    if date.fromisoformat(effective) > session:
        return None
    conflict = notice_conflict(saved["symbols"], changes, session)
    if conflict == "future_membership":
        return None
    return "stale_fallback" if conflict else "fallback"


def candidate_reason(verified, changes, session):
    """Name why a valid candidate cannot become the list for the session, if any."""
    if date.fromisoformat(verified["source_date"]) > session:
        return "invalid_candidate"
    return notice_conflict(verified["symbols"], changes, session)


def save_session(output, saved, verified, session):
    verified["effective_session"] = session.isoformat()
    if saved != verified:
        publish(output, verified)


def remember(output, history, changes):
    """Save the notice's changes before any candidate check, even with no saved list."""
    current = serialize_changes(changes)
    if current != history:
        publish(history_path(output), {"known_changes": current})


def load_changes(output, saved, notice, session):
    """Read the notice history and a notice that keeps every change it holds."""
    try:
        history = load_history(output, saved)
    except OSError, TypeError, ValueError:
        return None, None, "invalid_history"
    try:
        changes = load_notice(notice, session)
    except OSError, TypeError, ValueError:
        return history, None, "invalid_changes"
    if not keeps_known(history, changes):
        return history, None, "invalid_changes"
    return history, changes, None


def session_inputs(output, saved, notice, session):
    """Load the notice, or name why nothing may be saved or reused for the session."""
    if session > exchange_today():
        return None, "future_session"
    if session.weekday() >= WEEKEND_START:
        return None, "closed_session"
    history, changes, reason = load_changes(output, saved, notice, session)
    if reason:
        return None, reason
    if saved and date.fromisoformat(saved.get("effective_session", "0001-01-01")) > session:
        return None, "session_regressed"
    try:
        remember(output, history, changes)
    except OSError:
        return None, "write_failed"
    return changes, None


def refresh_session(candidate, provider, output, *, notice, expected_source_date, session):  # noqa: PLR0913 -- One argument per verified input and date.
    """Refresh for one trading session, holding announced changes until they take effect.

    Saved-list precedence on failure: a list for a later session or with upcoming
    membership is never reused; a list missing an effective change is reused as
    ``stale_fallback``; only a list that matches every change is a plain ``fallback``.
    """
    check_paths(output, candidate, provider, notice)
    saved = last_verified(output)
    changes, blocked = session_inputs(output, saved, notice, session)
    if blocked:
        return "unavailable", None, blocked
    try:
        verified = validate_candidate(candidate, provider, expected_source_date, saved)
    except OSError, TypeError, ValueError:
        reason = "invalid_candidate"
    else:
        reason = candidate_reason(verified, changes, session)
    if reason is None:
        try:
            save_session(output, saved, verified, session)
        except OSError:
            reason = "write_failed"
        else:
            unchanged = saved is not None and saved["sha256"] == verified["sha256"]
            return ("unchanged" if unchanged else "updated"), verified, None
    fallback = eligible(saved, changes, session)
    if fallback is None:
        return "unavailable", None, reason
    return fallback, saved, reason


def record(candidate, provider, output, notice, session):
    """Describe a candidate against the saved list and the notice without writing anything."""
    payload = json.loads(candidate.read_text(encoding="utf-8"), object_pairs_hook=unique_fields)
    observed = membership(payload)
    changes = load_notice(notice, session)
    supported = set(provider.read_text(encoding="utf-8").splitlines())
    saved = last_verified(output)
    symbols = set(observed["symbols"])
    report = {
        "recorded_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "session": session.isoformat(),
        "source_date": observed["source_date"],
        "symbol_count": observed["symbol_count"],
        "sha256": observed["sha256"],
        "provider_missing_count": len(symbols - supported),
        "changes": [
            {
                "effective_session": effective.isoformat(),
                "state": change_state(symbols, added, removed),
            }
            for effective, added, removed in changes
        ],
        "conflict": notice_conflict(symbols, changes, session),
    }
    if saved:
        report["added"] = sorted(symbols - set(saved["symbols"]))
        report["removed"] = sorted(set(saved["symbols"]) - symbols)
    return report


def parse_args(argv):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("candidate", type=Path, help="Dated upstream constituent export in JSON")
    parser.add_argument("provider", type=Path, help="Verified provider tickers, one per line")
    parser.add_argument("output", type=Path, help="Private, persistent membership JSON")
    parser.add_argument("--source-date", type=date.fromisoformat)
    parser.add_argument(
        "--session",
        type=date.fromisoformat,
        help="Trading session the list is for; requires --changes",
    )
    parser.add_argument("--changes", type=Path, help="Dated notice of announced index changes")
    parser.add_argument(
        "--record",
        action="store_true",
        help="Describe the candidate for --session without saving it",
    )
    args = parser.parse_args(argv)
    if (args.session is None) != (args.changes is None):
        parser.error("--session and --changes must be used together.")
    if args.record and args.session is None:
        parser.error("--record requires --session and --changes.")
    if not args.record and args.source_date is None:
        parser.error("--source-date is required unless --record is used.")
    try:
        check_paths(args.output, args.candidate, args.provider, args.changes)
    except ValueError:
        parser.error("The output must be separate from every input.")
    return args


def main(argv=None):
    args = parse_args(argv)
    if args.record:
        try:
            report = record(args.candidate, args.provider, args.output, args.changes, args.session)
        except OSError, TypeError, ValueError:
            print(json.dumps({"result": "unreadable"}))
            return 1
        print(json.dumps(report))
        return 0

    reason = None
    if args.session is None:
        try:
            result, verified = refresh(
                args.candidate,
                args.provider,
                args.output,
                args.source_date,
            )
        except ValueError as error:
            print(error, file=sys.stderr)
            return 2
    else:
        result, verified, reason = refresh_session(
            args.candidate,
            args.provider,
            args.output,
            notice=args.changes,
            expected_source_date=args.source_date,
            session=args.session,
        )
    report = {"result": result}
    if reason:
        report["reason"] = reason
    if result == "stale_fallback":
        report["stale_for_session"] = True
    if verified:
        fields = ("source_date", "effective_session", "symbol_count", "sha256")
        report.update({field: verified[field] for field in fields if field in verified})
    print(json.dumps(report))
    return EXIT_CODES[result]


if __name__ == "__main__":
    sys.exit(main())
