# Repeatable load of company names and sectors

`private_prices.reference` stayed empty after storage setup, so the private page
showed symbols as names. Make the load a repeatable step for setup and for each
S&P 500 change.

## Steps

1. `scripts/load_reference.py CSV BASE OUTPUT --session YYYY-MM-DD --as-of YYYY-MM-DD
   --changes FILE`, offline, no database connection, standard library only.
   - `CSV`: a saved constituents file with `Symbol`, `Security`, `GICS Sector`.
   - `BASE`: the pinned base list behind `STOCK_VISION_SP500_SYMBOLS`.
     `--changes` is required and holds the value of `STOCK_VISION_SP500_CHANGES`, or
     `[]` before any change, so a checkout without the new pin cannot silently load
     the old list.
   - The session's list comes from the collector's own `load_sp500_manifest`, so it
     applies the dated changes and checks that session's pinned checksum. A stale
     base list without the change, or a missing pin, stops the run.
   - Class tickers: periods and spaces become hyphens, as in `prepare_sp500.py`.
   - `OUTPUT`: one atomic `insert ... on conflict (symbol) do update` statement.
     Quotes are doubled. An existing file is never overwritten.
2. Unit tests with synthetic symbols and synthetic pins, including a rebalance that
   swaps two symbols without changing the count: without the change the run fails.
3. Runbook section: run the script, get the owner's approval, apply the SQL, check
   with a count query. Run it at setup and before each list change's session.

## Edge cases

The script writes nothing and exits 1, printing counts and no tickers, when: the
session's list fails its checksum; a
listed symbol is missing from the CSV; two
CSV rows normalize to the same listed symbol; a name is blank; a sector is blank
or over 100 characters; a column is missing;
or the CSV cannot be read.
A date that is not `YYYY-MM-DD` exits 2 from the argument parser.

Rows for removed symbols stay. The page looks names up by the snapshot's symbols,
so extra rows are never shown.

## Acceptance

- The output matches the table's columns and constraints and is safe to rerun.
- Tests, Ruff and `ty` pass.

## Checkpoints

One PR, `claude/feat/reference-load`: claim and plan, then script with tests and docs.
