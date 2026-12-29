# Private collector and storage

Project rules moved from [AGENTS.md](../../AGENTS.md), and binding the same way.
Read them before changing or reviewing the collector, private storage, `supabase/`, or
their runbooks.

The entry point is `scripts/public_session.py`. Use the
[provider runbook](../../tasks/provider-experiments.md) for local sessions, hosted
validation, recurring collection, and offline verification. Follow the
[cloud plan](../../tasks/intraday-pilot-plan.md) and [pilot checklist](../../tasks/intraday-pilot-todo.md)
for rollout decisions, acceptance criteria, and observed results.
The recurring Hostless worker has run `@sp500` since December 10; `@pilot` is
the rollback. The December 11 session left 11 slots with no log
record; treat them as evidence gaps. Publishing has been on since the evening
of December 11; remove `STOCK_VISION_PUBLISH_DSN` to stop it. Record each production collector change in the
[deployment history](../../tasks/deployment-history.md).
With the same two settings the collector also sends a weekend recap of the week's biggest movers, from
`private_prices.weekend_recap`, after the week's last close; it logs `weekend_recap` outcomes.
After the month's last close the same settings send a monthly recap from `private_prices.monthly_recap`;
it names the days covered and logs `monthly_recap` outcomes.
Each email result is also stored through `private_prices.record_email` (migration `20261225080000`) for the private
status page; until it is applied the collector logs `email_record` failed and sends as before.
`scripts/weekly_report.py` emails stored sweep counts after the week's last close when the private
`STOCK_VISION_REPORT_RESEND_KEY` and `STOCK_VISION_REPORT_EMAIL` are both set; see
`tasks/plans/weekly-report/plan.md`. It logs `weekly_report` outcomes and at most an HTTP status.
The same settings send a morning briefing at 8:30 AM ET before each open, from
`private_prices.morning_brief`. Once the `20261228040000` migration is applied and the owner switches it on
under "My watchlist", the watchlist's moves come first. It gives up at the open and logs only `morning_brief` outcomes.
The optional private `STOCK_VISION_HEARTBEAT_URL` makes the collector ping Healthchecks.io after each passing
sweep, from a thread nobody waits for; never log the URL or an exception text. Ben set it on the Hostless
worker on December 13 (the first green ping was confirmed on December 14); remove it to stop
the pings, and follow the [runbook](../../tasks/provider-experiments.md#set-up-the-collector-heartbeat-alert) for the
check's schedule. It also pings through weekday holidays and after a passing early close.
Each full session logs one
[data-quality record](../../tasks/provider-experiments.md#read-the-daily-data-quality-record);
keep it to counts, with no tickers or prices. After the close, one unpublished fetch checks the last five
minutes for it; keep that fetch out of the sweep counts, publication, and heartbeat.
Record any owner acceptance separately from the automated verdict and
offline log reconciliation.
With `STOCK_VISION_NTFY_TOPIC` set, each published sweep checks the owner's price levels and percent moves from a thread nobody
waits for, through `due_price_alerts`, and records only delivered ones through `mark_price_alerts`. The topic is a
secret; never log it, a ticker, a price, or an exception text.
Sector and unusual-move alerts come from and are recorded by those same two calls.
Saved filter alerts (migration `20261228140000`) then come from `due_filter_alerts` and are recorded with
`mark_filter_alerts`. A filter must mean the same there as on the page: change `browse.ts` and `judge_filters`
together, with a case in `tests/fixtures/filter_alert_cases.json`.
A trigger (migration `20261228060000`) logs each recorded price, percent or unusual-move alert for the stock page's chart.
Prepare the private S&P 500 trial file with `scripts/prepare_sp500.py`.
Use the pinned date and checksum in the provider runbook. Verify malformed
equity rows and output write failures leave the destination untouched.
Recurring mode accepts `@pilot` or `@sp500`. For `@sp500`, the runner rebuilds
each session's list from the pinned base setting and the dated private
`STOCK_VISION_SP500_CHANGES` setting, and checks it against the checksum in
`SP500_CHANGE_PINS` for that date. Add each new S&P DJI change as a pin in code
and as an entry in the private setting together; keep ticker lists out of Git.
A session whose list misses its pin logs `universe_invalid` and makes no
Public calls. Verify the two universe sizes independently. Before each
change's effective session, merge its pin, update the private setting, and
redeploy, then confirm that session's opening `universe_sha256`.
Use the December 9 trial evidence in the provider runbook as the S&P 500
baseline. Plan the 604-symbol capacity test (Task 9) with the
[trial plan](../../tasks/intraday-pilot-plan.md#604-symbol-trial-plan): it runs
for one fixed session on the existing worker and never publishes. Its
December 11 step 0 projection (about 326 seconds at 604 symbols) skipped that
trial day; do not run it unless the owner reopens it.
Use the private storage test as database evidence. Before the collector
writes to private storage, verify the worker's own restricted connection and
restart recovery.
Use the December 10 probe result as evidence for read-only restart recovery.
Verify recurring write and recovery behavior with the production runner.

Publishing to private storage follows the
[private storage runbook](../../tasks/provider-experiments.md#publish-sp-500-sweeps-to-private-storage).
Follow the [CLI preview steps](../../tasks/provider-experiments.md#preview-hosted-supabase-migrations)
when comparing hosted migration history. A local preview verifies migration
selection. Check hosted CLI access separately and remove any temporary preview
login after the check. Keep link state and credentials local.
On the owner's PC, run the Supabase CLI as `npx supabase@3.6.0`, use
`db query --read-only` for hosted reads, and treat `migration list --remote`
and `db push` as hosted writes. The Vercel CLI is installed globally.
After applying a migration in the SQL editor, record it in the hosted ledger
with the owner's approval.
Only passing `@sp500` sweeps publish, only through
`private_prices.publish_snapshot`, and only when `STOCK_VISION_PUBLISH_DSN`
is set. Change the schema in a new file under `supabase/migrations/` and
extend `tests/integration/test_private_prices_sql.py`, which CI runs against
a disposable PostgreSQL service whose image is pinned by digest; change the
digest only on purpose, in its own commit. That test migrates as a non-superuser
role, like hosted Supabase, and fails on any migration warning; keep it that
way. Set the writer's password only through `scripts/writer_password.py`, so
SQL never carries the plain password and the script never prints it (it reads
the password at a hidden prompt), and keep the database's check that
refuses a cutoff more than five minutes ahead. Keep the writer role's
connection limit and server-side timeouts from
`20261211120000_writer_hardening.sql` (the timeouts are session defaults,
not a hard limit; the writer can run only the two publish functions, and the
built-in `pg_advisory_lock` family stays open to it, a risk the owner
accepted on December 12), and keep tickers and prices out of SQL error text. Run storage writes through
`storage_call` in `scripts/public_session.py` so a hang or error never delays or stops a sweep. Keep the owner's user id,
the writer password, and ticker lists out of Git.
Keep provider calls out of CI and report only aggregates. Pass the runner's
cutoff to the collector so both processes use the same completed bar minute.
Verify the card-free resource allowance before creating hosted resources.
Use the [hosted evidence record](../../tasks/provider-experiments.md#record-hosted-collector-evidence)
to document the automated verdict, any manual acceptance, and pending checks.
Record absent log entries as evidence gaps; the
[December 11 gap analysis](../../tasks/plans/sweep-gaps/analysis.md) shows the scheduler
logs `missed` for a late slot, so a silent gap is a log or process problem. Use `missed` for worker-reported
missed sweep outcomes.
When checking shutdown, compare alert and deployment timestamps with the
session window and record the post-close worker measurements.

An S&P 500 list change also needs its company names and sectors in private
storage; see
[Load company names and sectors](../../tasks/provider-experiments.md#load-company-names-and-sectors).

Each passing sweep also stores the session's volume through
`private_prices.publish_volume`, after the snapshot and within the same publish
budget; a failure there is logged as `volume` and never fails the sweep.

`price_check.py` compares 20 closes per passing sweep with Alpaca's delayed
consolidated bars while the private `ALPACA_API_KEY_ID` and
`ALPACA_API_SECRET_KEY` are set. It runs on a thread nobody waits for and logs
counts only. The same thread stores which tickers differed through
`private_prices.publish_price_check`; follow the
[price check runbook](../../tasks/provider-experiments.md#cross-check-prices-against-alpaca).

A sweep has five minutes. `public_bars.py` paces requests and never waits for one
answer before sending the next; grouping them caused the December 16 timeouts.

Market cap and P/E load from Finnhub through `scripts/publish_fundamentals.py`
on the worker, after each trading day's close, while the private
`FINNHUB_API_KEY` is set. It stops asking Finnhub after 30 minutes and logs one
`fundamentals` record; it must never delay or stop a sweep. Follow the
[fundamentals runbook](../../tasks/provider-experiments.md#load-market-cap-and-pe-from-finnhub).
`publish_company_info.py` is run by hand, never by the collector
([steps](../../tasks/provider-experiments.md#add-company-details)).
The writer may also run `snapshot_symbols`, `publish_fundamentals`,
`publish_earnings`, `publish_news`, `publish_filings`, `publish_insiders`, `publish_surprises` and `publish_companies`, and still reads no table. `publish_earnings.py` runs after
the fundamentals fetch only while `STOCK_VISION_EARNINGS` is `on`
([steps](../../tasks/provider-experiments.md#turn-on-earnings-dates)). `publish_news.py` does the same while `STOCK_VISION_NEWS` is `on`
([steps](../../tasks/provider-experiments.md#turn-on-news-headlines)), and `publish_filings.py` while
`STOCK_VISION_FILINGS` is `on` ([steps](../../tasks/provider-experiments.md#turn-on-sec-filings)), and `publish_insiders.py` while
`STOCK_VISION_INSIDERS` is `on` ([steps](../../tasks/provider-experiments.md#turn-on-insider-trades)). `publish_surprises.py` runs while
`STOCK_VISION_SURPRISES` is `on` and asks for a fifth of the list each weekday
([steps](../../tasks/provider-experiments.md#turn-on-past-earnings)).
`publish_analyst_ratings.py`, while `STOCK_VISION_ANALYSTS` is `on`, asks about the 100 stocks fetched
longest ago, through `stale_analyst_symbols` and `publish_analyst_ratings`
([steps](../../tasks/provider-experiments.md#turn-on-analyst-ratings)). Finnhub data is personal use only: keep it out of Git, logs, and
any build.
