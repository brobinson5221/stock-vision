# Item 21: weekly collector report by email

The collector emails the owner once a week with how many sweeps were stored on
each trading day. The owner chose email over a phone push.

## Design

1. New migration adds `private_prices.sweep_counts(first date, last date)
   returns jsonb`: a `security definer` function owned by
   `stock_vision_publish_owner`, executable by `stock_vision_writer` only. It
   returns, per date in the range, the number of stored snapshots and the
   collector day status. No table grants, prices, or tickers.
2. New `scripts/weekly_report.py`: build the message from those counts and the
   NYSE calendar (expected sweeps = session length / 5 minutes - 1, so 77, or 41
   on an early close), and send it with Resend's `POST /emails` over `urllib`,
   sender `onboarding@resend.dev`.
3. `public_session.py`: `run_market_days` sends the report after the close of
   the week's last trading session, even if that day's start window was missed.
4. Private settings `STOCK_VISION_REPORT_RESEND_KEY` and
   `STOCK_VISION_REPORT_EMAIL`. Without both, or without the publisher, nothing
   is sent.

## Edge cases

- A holiday Friday: Thursday is the last session.
- A restart the same evening resends; the `Idempotency-Key`
  `stock-vision-week-<Monday>` makes Resend drop the duplicate (24 hours).
- A restart after midnight does not send: that day is no longer a session.
- The counts query or the email fails or hangs: log `weekly_report: failed`,
  never the key, address, or exception text, and carry on.
- Snapshots are kept for 7 days, so a Friday report still sees Monday.
- A missing sweep means "not stored": it failed, never ran, or could not be
  saved. The message says exactly that.

## Acceptance

- Unit tests with made-up counts cover the message, holiday and early-close
  weeks, unset settings, and a failing send that leaks nothing.
- The SQL test shows the writer can call the function, cannot read the tables,
  and nobody else can call it.
- The collector image includes the new script.

## Commits and PR

One PR: claim and plan; then migration with its SQL test; then the report with
its tests and docs.

## Hosted steps (owner approves each)

Apply the migration, create a Resend key with sending access, add both settings
on Hostless, redeploy the worker, and log it in the deployment history.
