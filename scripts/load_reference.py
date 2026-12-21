# ruff: noqa: INP001 -- Standalone offline private storage command.
"""Write the SQL that loads company names and sectors for one session's S&P 500 list."""

import argparse
import csv
import os
import re
import sys
from datetime import date
from hashlib import sha256
from pathlib import Path

import public_session as session

COLUMNS = ("Symbol", "Security", "GICS Sector")
SECTOR_LIMIT = 100


def read_companies(path, symbols):
    """Return (name, sector) for each listed symbol; raise when one is missing or unusable."""
    with path.open(encoding="utf-8-sig", newline="") as file:
        rows = csv.DictReader(file, strict=True)
        if not set(COLUMNS) <= set(rows.fieldnames or ()):
            message = f"The file needs the columns {', '.join(COLUMNS)}."
            raise ValueError(message)
        wanted, companies = set(symbols), {}
        for row in rows:
            # DictReader files extra fields under None: usually an unquoted comma in a name.
            if None in row:
                message = "A row has more fields than the header. Quote names that contain commas."
                raise ValueError(message)
            symbol, name, sector = ((row[column] or "").strip() for column in COLUMNS)
            symbol = re.sub(r"[ .]", "-", symbol)
            if symbol not in wanted:
                continue
            if symbol in companies or not name or not 0 < len(sector) <= SECTOR_LIMIT:
                message = "A listed company is repeated, or has a blank or oversized field."
                raise ValueError(message)
            companies[symbol] = (name, sector)
    if missing := len(wanted - companies.keys()):
        message = f"{missing} listed symbols have no row in the file."
        raise ValueError(message)
    return companies


def session_symbols(base_path, changes_path, day):
    """Return the collector's list for that session, checked against its pin."""
    base = base_path.read_text(encoding="utf-8-sig").replace(",", " ").split()
    os.environ[session.SP500_ENV] = ",".join(base)
    os.environ[session.SP500_CHANGES_ENV] = changes_path.read_text(encoding="utf-8-sig")
    manifest = session.load_pilot_manifest("@sp500", day)
    if manifest is None:
        message = "The list does not match the pin for that session."
        raise ValueError(message)
    return manifest.decode("ascii").split(), sha256(manifest).hexdigest()


def quote(text):
    return "'" + text.replace("'", "''") + "'"


def reference_sql(symbols, companies, as_of):
    values = ",\n".join(
        f"({quote(symbol)},{','.join(map(quote, companies[symbol]))},date '{as_of}')"
        for symbol in symbols
    )
    return (
        "insert into private_prices.reference (symbol, name, sector, as_of) values\n"
        f"{values}\n"
        "on conflict (symbol) do update\n"
        "set name = excluded.name, sector = excluded.sector, as_of = excluded.as_of\n"
        # A rerun of an older file leaves newer rows alone.
        "where reference.as_of <= excluded.as_of;\n"
    )


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("companies", type=Path, help="Saved CSV with Symbol, Security, GICS Sector")
    parser.add_argument("base", type=Path, help="Private base ticker list")
    parser.add_argument("output", type=Path, help="New private SQL file")
    parser.add_argument("--changes", type=Path, required=True, help="Change notices, or [] if none")
    parser.add_argument("--session", type=date.fromisoformat, required=True)
    parser.add_argument("--as-of", type=date.fromisoformat, required=True, help="Date of the CSV")
    args = parser.parse_args(argv)
    try:
        symbols, universe = session_symbols(args.base, args.changes, args.session)
        sql = reference_sql(symbols, read_companies(args.companies, symbols), args.as_of)
        with args.output.open("x", encoding="utf-8") as file:
            file.write(sql)
    except (OSError, ValueError, csv.Error) as error:
        print(error, file=sys.stderr)
        return 1
    print(f"Wrote {len(symbols)} rows for universe_sha256 {universe}.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
