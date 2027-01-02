# ruff: noqa: INP001, S608 -- Standalone owner script; names come from the catalog or a saved file.
"""Save a private copy of the stored history on the owner's PC, or put rows back.

`save` only reads the database. `restore` only adds rows that are missing; it
never changes or deletes a row. Both use the Supabase CLI login already on the
PC, so there is no password or key to handle. Output is table names and counts.
"""

import argparse
import gzip
import json
import re
import secrets
import shutil
import subprocess
import sys
import tempfile
import time
from datetime import date, datetime
from pathlib import Path

FOLDER = Path.home() / "stock-vision-backups"
NAME = re.compile(r"[a-z_][a-z0-9_]*")
# A project ref or a database URL, with nothing a Windows command line would interpret.
REMOTE = re.compile(r"[A-Za-z0-9:/@._?=-]+")
TABLES = """
select c.relname as name,
    string_agg(quote_ident(a.attname), ', ' order by a.attnum) as columns,
    c.relname = 'snapshot' as by_day
from pg_class as c
join pg_attribute as a on a.attrelid = c.oid
where c.relnamespace = 'private_prices'::regnamespace and c.relkind = 'r'
    and a.attnum > 0 and not a.attisdropped and a.attidentity = '' and a.attgenerated = ''
group by c.relname
order by c.relname
"""


def cli_query(remote, *, write=False):
    """Return a function that runs one SQL statement through the Supabase CLI."""
    npx = shutil.which("npx")
    if npx is None:
        sys.exit("Install Node.js first: npx was not found.")

    def run(sql):
        # A file, because SQL does not survive the Windows command line.
        with tempfile.TemporaryDirectory() as folder:
            statement = Path(folder) / "statement.sql"
            statement.write_text(sql, encoding="utf-8")
            command = [npx, "--yes", "supabase@3.6.0", "db", "query", f"--remote={remote}"]
            command += ["--yes" if write else "--read-only", "--agent", "no"]
            command += ["--output-format", "text", "-o", "json", "-f", str(statement)]
            result = subprocess.run(  # noqa: S603 -- Fixed program; the remote is checked.
                command,
                capture_output=True,
                encoding="utf-8",
                timeout=300,
                check=False,
                cwd=folder,
            )
        if result.returncode != 0:
            # The CLI's own message can quote rows, so it is not repeated.
            message = "The database command failed. Check `npx supabase@3.6.0 projects list`."
            raise RuntimeError(message)
        return [] if write else json.loads(result.stdout)

    return run


def read_history(run):
    """Yield one record per table, or per session day for the large sweep table."""
    tables = run(TABLES)
    if not tables:
        message = "No history tables found."
        raise RuntimeError(message)
    for table in tables:
        name, filters = table["name"], [""]
        if table["by_day"]:
            days = run(f"select distinct session_date::text as day from private_prices.{name}")
            filters = [
                f" where session_date = '{date.fromisoformat(row['day'])}'"
                for row in sorted(days, key=lambda row: row["day"])
            ]
        for where in filters:
            rows = run(
                "select count(*) as count, coalesce(json_agg(t), '[]')::text as data"
                f" from private_prices.{name} as t{where}",
            )[0]
            # The data stays text, so no number is rounded on the way through.
            yield {"table": name, "columns": table["columns"], **rows}


def save(run, folder):
    """Write a new dated backup file; older files are never touched."""
    folder = folder.resolve()
    if any((parent / ".git").exists() for parent in [folder, *folder.parents]):
        message = "Choose a folder outside any Git checkout."
        raise ValueError(message)
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / f"history-{datetime.now().astimezone():%Y%m%d-%H%M%S}.jsonl.gz"
    partial = path.with_suffix(".partial")
    counts = {}
    try:
        with gzip.open(partial, "wt", encoding="utf-8") as out:
            for record in read_history(run):
                out.write(json.dumps(record) + "\n")
                counts[record["table"]] = counts.get(record["table"], 0) + record["count"]
        partial.rename(path)
    finally:
        partial.unlink(missing_ok=True)
    return path, counts


def save_with_retry(run, folder, tries=5, wait=60):
    """Try again, because a PC that has just woken runs tasks before the network is up."""
    for attempt in range(1, tries):
        try:
            return save(run, folder)
        except RuntimeError:
            print(f"Attempt {attempt} failed; trying again.", flush=True)
            time.sleep(wait)
    return save(run, folder)


def insert_missing(record):
    """Return one atomic statement that adds the rows this record holds and the table lacks."""
    name, columns = record["table"], record["columns"]
    if not NAME.fullmatch(name) or not re.fullmatch(r"[a-z0-9_\", ]+", columns):
        message = "This is not a history backup file."
        raise ValueError(message)
    table = f"private_prices.{name}"
    data = record["data"].replace("'", "''")
    tag = f"$restore_{secrets.token_hex(8)}$"
    # Triggers are off so that putting old sweeps back cannot rewrite the close diary.
    return (
        f"do {tag} begin\n"
        f"alter table {table} disable trigger user;\n"
        f"insert into {table} ({columns}) select {columns}\n"
        f"from json_populate_recordset(null::{table}, '{data}') on conflict do nothing;\n"
        f"alter table {table} enable trigger user;\n"
        f"end {tag}"
    )


def restore(read, write, path, only=None):
    """Put back missing rows and return how many each table gained."""
    with gzip.open(path, "rt", encoding="utf-8") as saved:
        records = [json.loads(line) for line in saved]
    # A table dropped since the file was saved has nowhere to go, so its rows are left in the file.
    tables = {row["name"] for row in read(TABLES)}
    records = [
        r for r in records if r["count"] and r["table"] in tables and only in (None, r["table"])
    ]
    if not records:
        message = "The file holds no rows for that."
        raise ValueError(message)
    statements = [(record["table"], insert_missing(record)) for record in records]
    count = {name: f"select count(*) as count from private_prices.{name}" for name, _ in statements}
    before = {name: read(sql)[0]["count"] for name, sql in count.items()}
    for _, statement in statements:
        write(statement)
    return {name: read(sql)[0]["count"] - before[name] for name, sql in count.items()}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    saving = commands.add_parser("save", help="write a new backup file (reads only)")
    saving.add_argument("--folder", type=Path, default=FOLDER)
    restoring = commands.add_parser("restore", help="add back rows that are missing")
    restoring.add_argument("file", type=Path)
    restoring.add_argument("--table", help="restore only this table")
    for command in (saving, restoring):
        command.add_argument("--remote", required=True, help="project ref or database URL")
    args = parser.parse_args()
    if not REMOTE.fullmatch(args.remote):
        parser.error("--remote takes a project ref or a database URL without '&' or '%'")
    try:
        if args.command == "save":
            path, counts = save_with_retry(cli_query(args.remote), args.folder)
            print(f"Saved {path}")
        else:
            if input("This writes to the database. Type restore to go on: ") != "restore":
                sys.exit("Nothing was changed.")
            counts = restore(
                cli_query(args.remote),
                cli_query(args.remote, write=True),
                args.file,
                args.table,
            )
            print("Rows added:")
    except (RuntimeError, ValueError) as error:
        sys.exit(f"Failed: {error}")
    except (OSError, subprocess.TimeoutExpired) as error:
        sys.exit(f"Failed: {type(error).__name__}")
    for name, count in counts.items():
        print(f"  {name}: {count}")


if __name__ == "__main__":
    main()
