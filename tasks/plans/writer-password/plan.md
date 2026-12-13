# Keep the writer password off the screen

CodeQL alert #2 (`py/clear-text-logging-sensitive-data`): `scripts/writer_password.py`
prints the new writer password, so it stays in terminal scrollback and any
captured output. The owner asked for a fix rather than a dismissal.

1. The script stops generating the password. The owner generates it in a
   password manager and saves it there first, then enters it at a hidden
   `getpass` prompt, twice; a mismatch exits non-zero with no SQL.
2. Refuse (non-zero exit, no SQL) anything but 32 or more characters of
   `A-Z a-z 0-9 - _`, so it still goes into the DSN without escaping. The error
   never repeats the input.
3. Print only the `alter role` SQL with the SCRAM verifier. The script never
   writes the password to stdout, stderr, a file, or the clipboard.
4. Unit tests: the password is not in the output; short and non-URL-safe input
   print no SQL, as does a mismatch. Update the runbook, README, and AGENTS.md.
5. Runbook order for rotating a live password: after the close on a trading day,
   run the SQL, set the Hostless DSN from the saved copy, redeploy, and confirm
   the worker logs `collector_day` with no `reason`. If interrupted, rerun the
   script with the saved password and repeat.

Because the password is saved before the SQL runs, an interrupted rotation loses
nothing: set the Hostless DSN from the saved copy, or rerun.

Acceptance: tests pass, output holds no password, CodeQL reports no alert.

One PR, commits: claim; fix with tests and docs.
