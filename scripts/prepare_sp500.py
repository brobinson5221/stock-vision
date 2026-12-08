# ruff: noqa: INP001 -- Standalone offline pilot preparation command.
"""Prepare the dated S&P 500 trial manifest from the archived IVV holdings."""

import argparse
import csv
import re
import sys
from hashlib import sha256
from os import link
from pathlib import Path
from tempfile import TemporaryDirectory

SOURCE_DATE = "Dec 07, 2026"
EXPECTED_COUNT = 503
EXPECTED_SHA256 = "881b86cad7a1d67a7372c5203ae7fb937f3223b30db0f20f007a48e7750f68b7"
EXCLUDED_EQUITY = {"HOLX", "SMDS"}
TICKER = re.compile(r"[A-Z0-9]+(?:[ .-][A-Z0-9]+)?")


def prepare_manifest(holdings):
    with holdings.open(encoding="utf-8-sig", newline="") as file:
        rows = csv.reader(file, strict=True)
        if next(rows, []) != ["iShares Core S&P 500 ETF"] or next(rows, []) != [
            "Fund Holdings as of",
            SOURCE_DATE,
        ]:
            message = f"Expected IVV holdings dated {SOURCE_DATE}."
            raise ValueError(message)

        header = next((row for row in rows if row[:1] == ["Ticker"]), [])
        if header.count("Ticker") != 1 or header.count("Type") != 1:
            message = "IVV holdings are missing the expected ticker and type columns."
            raise ValueError(message)

        ticker_index, type_index = header.index("Ticker"), header.index("Type")
        symbols = []
        for row in rows:
            if len(row) <= type_index or row[type_index] != "EQUITY":
                continue
            if len(row) != len(header):
                message = "IVV holdings contain a malformed equity row."
                raise ValueError(message)
            ticker = row[ticker_index].strip()
            if ticker in EXCLUDED_EQUITY:
                continue
            if not TICKER.fullmatch(ticker):
                message = "IVV holdings contain an unsupported equity ticker."
                raise ValueError(message)
            symbols.append(ticker.replace(" ", "-").replace(".", "-"))

    manifest = ("\r\n".join(sorted(symbols)) + "\r\n").encode("ascii")
    if len(symbols) != EXPECTED_COUNT or sha256(manifest).hexdigest() != EXPECTED_SHA256:
        message = "IVV holdings do not match the pinned S&P 500 trial manifest."
        raise ValueError(message)
    return manifest


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("holdings", type=Path, help="Archived IVV holdings CSV")
    parser.add_argument("output", type=Path, help="New private ticker manifest path")
    args = parser.parse_args(argv)
    try:
        manifest = prepare_manifest(args.holdings)
        with TemporaryDirectory(dir=args.output.parent) as directory:
            staged = Path(directory) / "manifest.txt"
            staged.write_bytes(manifest)
            # Publish only a complete file while preserving any existing destination.
            link(staged, args.output)
    except (OSError, ValueError, csv.Error) as error:
        print(error, file=sys.stderr)
        return 1
    print(f"Verified {EXPECTED_COUNT} symbols. SHA-256 {EXPECTED_SHA256}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
