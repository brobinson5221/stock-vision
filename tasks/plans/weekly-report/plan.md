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
3. `public_session.py`: on the week's last trading session, `run_market_days`
   waits until that session's exchange close before its midnight wait, then sends.
   This covers a run that finished early, a missed start, and an early close.
   It builds the message once, then tries to send it every 10 minutes until it
   succeeds or midnight Eastern, with the same body and key each time. If the
   counts query fails, it retries on the same schedule. Each query and send
   runs like the existing storage writes: on a side thread, waited on for at most
   15 seconds, so a stalled service never delays the next session.
4. Private settings `STOCK_VISION_REPORT_RESEND_KEY` and
   `STOCK_VISION_REPORT_EMAIL`. Without both, or without the publisher, nothing
   is sent.

## Edge cases

- A holiday Friday: Thursday is the last session.
- A restart the same evening resends with `Idempotency-Key`
  `stock-vision-week-<Monday>`; Resend drops the duplicate (24 hours).
- HTTP 409 `concurrent_idempotent_requests` means the first send is still
  running: retry. `invalid_idempotent_request` means an earlier process used
  this week's key with another body, so that email went out: log `already_sent`
  (third plan review; no need to persist the body).
  The error name is read from the response and never logged with its message.
- Other 4xx answers except 429 cannot succeed on retry: stop and log the status
  code.
- A failed attempt logs `weekly_report: failed` and at most the status code,
  never the key, address, response body, or exception text.
- Accepted limit: if the worker is down from the close to midnight, or every
  attempt fails, that week has no email. A missing Friday email is the signal.
- Snapshots are kept for 7 days, so a Friday report still sees Monday.
- A missing sweep means "not stored": it failed, never ran, or could not be
  saved. The message says exactly that.

## Acceptance

- Unit tests with made-up counts and a fake clock cover the message, holiday and
  early-close weeks, an early finish and a missed start (no send before close),
  a failed query and a lost send response (retried with the same body and key),
  both kinds of 409, a 403, a blocked call that still lets the next
  session start, unset settings, and logs that leak nothing.
- The SQL test shows the writer can call the function, cannot read the tables,
  and nobody else can call it.
- The collector image includes the new script.

## Commits and PR

One PR: claim and plan; then migration with its SQL test; then the report with
its tests and docs.

## Hosted steps (owner approves each)

Apply the migration, create a Resend key with sending access, add both settings
on Hostless, redeploy the worker, and log it in the deployment history. The
sender `onboarding@resend.dev` delivers only to the Resend account's own address,
so `STOCK_VISION_REPORT_EMAIL` must be that address. The rollout is accepted when
the first Friday email arrives.
