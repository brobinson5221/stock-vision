# ruff: noqa: INP001 -- Standalone private membership refresh command.
"""Validate a dated S&P 500 constituent export and retain the last verified list."""

import argparse
import json
import re
import sys
from datetime import date
from hashlib import sha256
from os import fsync
from pathlib import Path
from tempfile import NamedTemporaryFile

MIN_SYMBOLS = 500
MAX_SYMBOLS = 510
TICKER = re.compile(r"[A-Z0-9]+(?:[ .-][A-Z0-9]+)?")
PROVIDER_TICKER = re.compile(r"[A-Z0-9]+(?:-[A-Z0-9]+)?")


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
    normalized = sorted(symbol.replace(" ", "-").replace(".", "-") for symbol in symbols)
    if len(set(normalized)) != count:
        message = "Duplicate normalized ticker."
        raise ValueError(message)
    digest = sha256(("\r\n".join(normalized) + "\r\n").encode("ascii")).hexdigest()
    return {
        "source_date": source_date,
        "symbol_count": count,
        "sha256": digest,
        "symbols": normalized,
    }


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
    if verified["source_date"] != expected_source_date.isoformat() or (
        previous and verified["source_date"] < previous["source_date"]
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


def refresh(candidate, provider, output, expected_source_date):
    previous = last_verified(output)
    try:
        verified = validate_candidate(candidate, provider, expected_source_date, previous)
        unchanged = previous is not None and previous["sha256"] == verified["sha256"]
        if previous != verified:
            publish(output, verified)
    except OSError, TypeError, ValueError:
        return ("fallback", previous) if previous else ("unavailable", None)
    return ("unchanged" if unchanged else "updated", verified)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("candidate", type=Path, help="Dated upstream constituent export in JSON")
    parser.add_argument("provider", type=Path, help="Verified provider tickers, one per line")
    parser.add_argument("output", type=Path, help="Private, persistent membership JSON")
    parser.add_argument("--source-date", required=True, type=date.fromisoformat)
    args = parser.parse_args(argv)
    if args.output.resolve() in {args.candidate.resolve(), args.provider.resolve()}:
        parser.error("The output must be separate from the two inputs.")
    result, verified = refresh(args.candidate, args.provider, args.output, args.source_date)
    report = {"result": result}
    if verified:
        fields = ("source_date", "symbol_count", "sha256")
        report.update({field: verified[field] for field in fields})
    print(json.dumps(report))
    return int(verified is None)


if __name__ == "__main__":
    sys.exit(main())
