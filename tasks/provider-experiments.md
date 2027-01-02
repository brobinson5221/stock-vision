# Private intraday providers

## Fetch personal market data with Public

On Windows, save your Public.com secret key once in Windows Credential Manager.
Run this from the repository root and paste the key into the hidden prompt.

```powershell
uv run --locked keyring -b keyring.backends.Windows.WinVaultKeyring set stock-vision.public.com public-api
```

Run the collector locally during regular U.S. market hours. It loads the saved
credential under the same Windows account and starts without a prompt.

```sh
uv run --locked python scripts/public_bars.py AAPL MSFT
```

The [official Python SDK](https://public.com/api/docs/sdks-and-tools) requests
an access token automatically and keeps it in memory. A `PUBLIC_SECRET_KEY`
provided by your password manager takes precedence over the Windows entry.
On other operating systems, the collector can also prompt for the key.

For a larger universe, pass `"@C:/path/to/symbols.txt"` with one symbol per
line. Each run prints a JSON snapshot with a cutoff and per-symbol timestamps.
A missing completed bar is represented by `null`. Requests are paced below
four per second, including authentication and SDK retries, and do not wait for
each other's answers, so a slow provider does not stretch a sweep. A rate-limit
response stops the run. To pace faster, see
[Shorten a sweep](#shorten-a-sweep). Save private results outside the checkout or under the ignored
`.stock-vision-private/` directory. GitHub Actions uses offline fixtures.

Pass `--cutoff` with an ISO 8601 minute and UTC offset to use a specific
completed bar cutoff. The session runner sets this to the sweep's start minute.

### Run one trading session

Confirm the date and closing time against the [NYSE calendar](https://www.nyse.com/trade/hours-calendars).
Start before the first sweep with the original 500-symbol UTF-8 file. Pass
both session boundaries with the applicable Eastern offset.

```powershell
uv run --locked python scripts/public_session.py "C:/path/to/symbols500.txt" 2026-12-02T09:30:00-05:00 2026-12-02T16:00:00-05:00 > "C:/path/to/public-session.jsonl"
```

The runner starts five minutes after the open and ends before the close.
Supply 1 p.m. as the close for an early-close session. Sweeps run serially,
must start in their scheduled minute, and must finish before the next slot.
Two consecutive HTTP 429 responses halt further calls and fail the session.

The JSON Lines report records the manifest checksum, timing, exact-cutoff
coverage, fresh and missing counts, oldest bar age, and final outcome totals.
It excludes raw prices and credentials. Failed, missed, and halted sweeps
count toward the 95% threshold. The collector CLI provides no request or retry counts.

Add `--single-sweep` before the symbol file to run one sweep. Launch during
the supplied session. The runner waits up to 60 seconds for a completed
minute and requires five minutes between that cutoff and the session close.
The report contains the manifest checksum, timing, and aggregate result.
A sweep passes with at least 475 fresh bars by the five-minute cutoff deadline.

## Validate the hosted pilot universe

From the repository root on Windows, generate the one-line private setting
from the archived November 27 IJR CSV. Copy the output directly to the
clipboard on success.

```powershell
$pilotSymbols = uv run --locked python scripts/public_session.py --prepare-ijr "C:/private/IJR_holdings.csv"
if ($LASTEXITCODE -eq 0) { $pilotSymbols | Set-Clipboard }
```

Paste the value into the worker's private `STOCK_VISION_PILOT_SYMBOLS`
environment variable. Deploy the collector revision containing the loader
and use this startup command for validation during or outside market hours.

```sh
/app/.venv/bin/python /app/scripts/public_session.py --validate-universe --stay-alive
```

Look for one JSON result with `source_date` equal to `2026-11-27`,
`symbol_count` equal to `500`, and `passed` equal to `true`. The validator
makes zero Public calls. With `--stay-alive`, it reports the result once,
then waits for the worker to be paused, including after a failed check.
Pause the worker after checking the result. Omit `--stay-alive` to return
the result as an exit status in a local command.

For the live Hostless trial, use `--single-sweep --stay-alive @pilot`
followed by the confirmed session open and close. The runner checks the
private list again before calling Public and uses one temporary manifest.
Resume the worker during the session and let the runner wait for the bar
cutoff. It stays running after emitting the aggregate result. Pause the
worker after reading that result and before starting another deployment.

For a full hosted session, use `--stay-alive @pilot` followed by the confirmed
session open and close. Start before the first scheduled sweep. The worker
prints the final summary once, then waits to be paused.

## Run recurring Hostless collection

After verifying the full-session shutdown behavior, deploy the collector with
one worker replica and the existing private pilot settings. Use this command.

```sh
/app/.venv/bin/python /app/scripts/public_session.py --recurring --stay-alive @pilot
```

The worker waits for the first sweep at 9:35 a.m. Eastern time, follows the
same five-minute schedule, and waits for the next trading day after the
summary. It skips weekends and exchange holidays, and stops at 1 p.m. on
published early-close days. A restart at or after the first sweep skips the
rest of that session to avoid repeating collection. Pause collection from
the worker dashboard when needed. Resume before the next eligible first sweep.

The bundled [NYSE calendar](https://www.nyse.com/trade/hours-calendars)
covers 2026 through 2028. Refresh it before 2029 or after a published
schedule change. Pause the worker for an unscheduled market closure. The
worker logs `calendar_unavailable` and makes no calls outside covered years.

## Run recurring S&P 500 collection

Recurring `@sp500` uses the pinned December 7 list already in the private
`STOCK_VISION_SP500_SYMBOLS` setting (503 symbols, SHA-256 `881b86ca…68b7`).
Put the announced index changes in a second private setting,
`STOCK_VISION_SP500_CHANGES`, as one JSON line. For the December 21
rebalance announced by S&P DJI on December 4:

```json
[{"effective_session": "2026-12-21", "add": ["LNG", "ROIV"], "remove": ["ARE", "MOS"]}]
```

Each session, the runner applies every change dated on or before that session
and checks the sorted result against `SP500_CHANGE_PINS` in
`scripts/public_session.py` (December 21: SHA-256 `adcf3eea…1f06e`). A future
change without a pin is ignored until its date. A missing, malformed, or
unpinned effective change, an addition already in the list, or a removal not
in it makes that session log `universe_invalid` and skip collection with no
Public calls. The fresh-bar threshold is 95% of the list, 478 of 503.

After the regular IJR summary on a trading day, add the changes setting,
deploy the revision, and check it without Public calls:

```sh
/app/.venv/bin/python /app/scripts/public_session.py --validate-universe --stay-alive @sp500
```

Expect `passed: true`, 503 symbols, and the source date that applies to today.
Then switch the command to:

```sh
/app/.venv/bin/python /app/scripts/public_session.py --recurring --stay-alive @sp500
```

On the next session, confirm the opening record's `universe_sha256` matches
the expected list and the summary passes. To roll back, restore
`--recurring --stay-alive @pilot`; its setting stays in place. For each later
S&P DJI change, merge a PR that adds the pin, update the private setting, and
redeploy before the effective session, and
[load the new names and sectors](#load-company-names-and-sectors).

## Shorten a sweep

Off until the private `STOCK_VISION_REQUEST_INTERVAL` setting is added: the seconds
between Public requests, from `0.125` to `0.275` (the default). Anything else is
ignored. Public's [FAQ](https://public.com/api/docs/faq) allows 10 requests a second
per account across all endpoints, so stop other use of the key while testing.

| Setting | Requests a second | Pacing floor for 503 stocks |
| --- | --- | --- |
| unset (`0.275`) | 3.6 | 138 seconds (sweeps took about 154 on December 21 to 24) |
| `0.2` | 5 | 101 seconds |
| `0.15` | 6.7 | 75 seconds |

Set `0.2` before 9:20 AM or after 4 PM ET, then read `elapsed_seconds` and
`status` for a full session before trying `0.15`. The worker's small CPU share may
keep sweeps above the floor: an offline run of a full-day sweep used about 3.4 CPU
seconds on the owner's PC, so about 34 at 0.1 vCPU if the worker's core is as fast.
Two `throttled` sweeps in a row stop the session, so on any `throttled` sweep remove the setting; that redeploy restarts the collector.

One request still returns one stock. Public's quotes request takes many stocks, but
gives the last trade and quote times instead of completed one-minute bars, so the
bar time, the freshness check and the unusable-close check would be lost. A local
test found 557 of 604 last trades fresh. The collector keeps using bars.

## Publish S&P 500 sweeps to private storage

The collector can save each passing `@sp500` sweep to the owner-only schema in
[`supabase/migrations/20261211000000_private_prices.sql`](../supabase/migrations/20261211000000_private_prices.sql),
hardened by
[`20261211120000_writer_hardening.sql`](../supabase/migrations/20261211120000_writer_hardening.sql).
It stays off until the private `STOCK_VISION_PUBLISH_DSN` setting exists, and
`@pilot` never publishes. Each snapshot keeps every close with its own bar end
time; a missing or out-of-session bar is stored as `null`. Failed, timed-out,
and low-coverage sweeps publish nothing, so the last good snapshot stays.

The database accepts writes only through `private_prices.publish_snapshot`,
which validates the rows, serializes publishers with an advisory lock, treats
an identical retry as `duplicate`, refuses a cutoff older than the newest row,
and prunes rows older than 90 days. Its errors never name a ticker. The
writer role can call the two write functions and nothing else, holds at most
five connections, and its sessions default to ending statements after 10
seconds and idle open transactions after 30. Only the user id in `private_prices.owner`,
signed in with TOTP (`aal2`), can read the `public.latest_private_snapshot`,
`public.private_reference`, and `public.private_collector_days` views.

Set up, in this order, without real prices until step 4 passes:

1. Apply the migrations in file-name order in the Supabase SQL editor (or
   through the Supabase connector with the owner's approval). They run as
   Supabase's non-superuser `postgres` role, which the storage test also uses,
   and must finish with no warnings. A project set up before
   `20261211120000_writer_hardening.sql` existed applies that file once,
   outside market hours, then checks it with
   `select rolconnlimit, rolconfig from pg_roles where rolname = 'stock_vision_writer';`
   (expect `5` and the two timeouts).
2. Create the owner's user in Authentication, turn off sign-ups, and add the
   user id: `insert into private_prices.owner values ('<user id>');`.
   Load names and sectors with
   [Load company names and sectors](#load-company-names-and-sectors). Keep the
   user id out of Git.
3. Give the writer a password. First generate 32 or more letters, digits, `-`
   or `_` in your password manager and save it there. Then run
   `uv run --locked python scripts/writer_password.py` on your own computer and
   enter it at the two hidden prompts. Paste the `alter role` line it prints
   into the SQL editor; it holds only a SCRAM verifier, so the password never
   reaches the database's statement logs. The script never prints the password.
   If the password leaked, replace it at once, even if publishing fails until
   you finish. Otherwise replace a live password after the close on a trading
   day. Then set the new password in step 5's DSN, redeploy, and confirm the first log
   lines show `collector_day` with no `reason`. If interrupted, rerun the script
   with the saved password and finish the same steps. Use the
   same connection host type the December 10 probe proved from Hostless: the
   shared session pooler, whose user name is the role, a dot, and the project
   reference.
4. Publish one synthetic snapshot as the writer, then check every view as
   anonymous, the owner without TOTP, a temporary second user with TOTP, and
   the owner with TOTP. Only the last may read rows. Delete the synthetic rows
   and the temporary user.
5. Confirm the Hostless account is on the Free plan and the worker runs
   `--recurring --stay-alive @sp500` within its current allocation. Then add
   `STOCK_VISION_PUBLISH_DSN=postgresql://stock_vision_writer.<project-ref>:<password>@<pooler host>:5432/postgres`.
   Copy the pooler host from the project's Connect panel. The script accepts
   only URL-safe passwords, so it needs no encoding. The image sets
   `STOCK_VISION_PUBLISH_CA` to the pinned Supabase root. A DSN that is not a
   `postgresql://` URL with a user and host, or an unreadable CA file, stops
   the worker at startup; check the first log lines after the redeploy.

Each trading day logs `{"collector_day": ...}` and each passing sweep logs
`{"publish": "published" | "duplicate" | "failed", "cutoff", "reason"?}`.
`reason` is `rejected`, `connection`, `timeout`, or `error`; the log never
holds the DSN or prices. Publishing gets a 10-second budget with one retry.
The collector waits at most 15 seconds for any storage write, then logs it as
`timeout` and goes on, so a slow or broken database can delay the next sweep
by that much but never stop collection or change a sweep's status. A restart
after the start window on a day that already published keeps that day's
`collecting` status; the log still records `start_window_missed`. The log checker reports the counts
under `publishes`, apart from the verdict.

To roll back, remove `STOCK_VISION_PUBLISH_DSN` and redeploy; the collector
returns to aggregate-only logging. Revoke the writer's login with
`alter role stock_vision_writer nologin;`.

### Set up the collector heartbeat alert

After each passing sweep the collector sends a bare GET to the private
`STOCK_VISION_HEARTBEAT_URL`, so [Healthchecks.io](https://healthchecks.io)
(free plan: 20 checks) can alert when the pings stop. It is off while the
setting is missing, and an `http://` value is ignored. The ping carries no
ticker or price, uses a 5-second timeout in a thread nobody waits for, follows
no redirects, and logs only `{"heartbeat": "sent"}` or `{"heartbeat": "failed"}`
(`disabled` for a non-https value). It never logs the URL or an error text, so
a slow or dead Healthchecks.io cannot delay a sweep or change its status. A
`timeout`, `low_coverage`, or `collector_error` sweep sends no ping.

Hosted steps for Ben. Creating the check and setting the variable on Hostless
are hosted writes, so Claude waits for his approval of each.

1. In Healthchecks.io, create a check named `stock-vision-collector`. Choose
   the Cron schedule `*/5 10-15 * * 1-5`, time zone `America/New_York`, and a
   grace time of 15 minutes. The first ping each morning comes about 9:39 AM
   ET, and the last about 3:59 PM ET.
2. Add an email integration (and an ntfy one later, item 41). Copy the check's
   ping URL. It is a secret: keep it out of Git, chat, and logs.
3. On Hostless, add `STOCK_VISION_HEARTBEAT_URL` to worker `sv-smoke` and let
   it redeploy.
4. Confirm the check turns green after the next passing sweep, then record the
   deployment in the [deployment history](deployment-history.md).

The check needs no pause for the calendar in `scripts/public_session.py`. On a
weekday NYSE holiday the collector pings every 5 minutes from 10:00 AM to
3:55 PM ET, and after a 1:00 PM close it does the same until 3:55 PM if that
session passed. A failed session, a missed start window, or a restart after an
early close sends no such ping, so the alert still fires. To roll back, remove `STOCK_VISION_HEARTBEAT_URL` and
redeploy.

### Preview hosted Supabase migrations

Run the CLI locally with your Supabase account. Keep database credentials out
of commands and commits, and exclude generated link state from Git. With
Supabase CLI 3.6.0, link the checkout and compare the migration history.

```sh
supabase login
supabase link --project-ref <project-ref>
supabase migration list --remote
supabase db push --remote --dry-run --skip-vault
```

On the owner's Windows PC the CLI is not installed: run these commands as
`npx supabase@3.6.0`. The CLI login is done. To read the hosted database
without linking the checkout or creating a login role, use:

```sh
npx supabase@3.6.0 db query --remote=<project-ref> --read-only "select version, name from supabase_migrations.schema_migrations order by version"
```

`migration list --remote` and `db push` without a database password create a
temporary `postgres` login role on the hosted project, which is a hosted write.

A migration applied in the SQL editor is not added to the ledger, so record it
there with the owner's approval before the next `db push`, or the CLI applies it
again. `20261211120000_writer_hardening.sql` was recorded on December 12, and `20261214000000_sweep_counts.sql` on
December 14.

The hosted ledger includes two December 9 synthetic probe migrations whose
versions are absent from the checkout. Reconcile those files in a private
working directory before using the deployment preview. Preserve both hosted
entries and exclude probe-only SQL from repository migrations. The hosted
ledger already records the base private-price schema. Proceed with a CLI
deployment only after a preview lists exactly the migrations you mean to apply.

If the hosted CLI stalls at `Initialising login role...`, migration selection
can still be checked using a disposable PostgreSQL database. Copy the hosted
version numbers into its migration ledger and point the CLI at it with
`--remote=<local-db-url>` while using the same private migration directory.
On December 11 this dry run listed only writer hardening and left the copied
ledger intact. Repeat the dry run on the hosted connection before deployment.

## Turn on earnings dates

`scripts/publish_earnings.py` stores this week's and next week's report dates
after each close ([plan](plans/earnings-dates/plan.md)). It uses the same
Finnhub key and terms as the fundamentals below, and is off until both steps
are done, each with the owner's approval:

1. Outside market hours, apply `20261224223000_private_earnings.sql` and record
   it in the hosted ledger. Do this before merging the page change.
2. After 4 PM ET, on the Hostless worker's private settings, set
   `STOCK_VISION_EARNINGS` to `on`. The change redeploys the worker, which
   fetches right away if the market has closed.

The worker logs `{"earnings": "published", "date": "..."}`; any other word means
the stored dates were kept. Remove the setting to stop it. To undo the
migration, run `drop view public.private_earnings; drop function
private_prices.publish_earnings(jsonb); drop table private_prices.earnings;`.

## Turn on the monthly recap

The hosted project does not have `monthly_recap`: the owner has not asked for the
email. To add it later, with the owner's approval and outside market hours:

1. Apply `20261225040000_monthly_recap.sql` and record it in the hosted ledger.
2. Right after, restore split handling, which the step above does not have. In
   one transaction, run `grant stock_vision_publish_owner to current_user; grant
   create on schema private_prices to stock_vision_publish_owner; set local role
   stock_vision_publish_owner;`, then the `create or replace function
   private_prices.monthly_recap` statement from
   `20261227233000_private_splits.sql`, then `reset role; revoke
   stock_vision_publish_owner from current_user; revoke create on schema
   private_prices from stock_vision_publish_owner;`.

## Turn on stock split warnings

`scripts/publish_splits.py` stores the last 90 days' and the next 14 days'
splits after each close ([plan](plans/split-warnings/plan.md)). It uses the same
Alpaca keys as the [price check](#cross-check-prices-against-alpaca), takes one
request on most days, and is off until both steps are done, each with the
owner's approval:

1. Outside market hours, apply `20261227233000_private_splits.sql` and record it
   in the hosted ledger. Do this before merging the page change.
2. After 4 PM ET, on the Hostless worker's private settings, set
   `STOCK_VISION_SPLITS` to `on`. The change redeploys the worker, which fetches
   right away if the market has closed.

The worker logs `{"splits": "published", "date": "..."}`; any other word means
the stored list was kept, and `key_refused` can also mean the free plan does not
include this data. Remove the setting to stop it. If the owner closes the Alpaca
account, its terms require deleting the stored list. To undo the migration, run
the earlier `weekend_recap` and `monthly_recap` definitions again (as
`create or replace`), then `drop view public.private_splits; drop function
private_prices.publish_splits(jsonb); drop function
private_prices.split_factor(text, date, date); drop table private_prices.splits;`.

## Load past closes

`scripts/load_past_closes.py` fills the daily history with the 63 sessions before
today, from [Alpaca's free Basic plan](#cross-check-prices-against-alpaca). Its
terms allow personal, non-commercial use, and require deleting the data within 5
business days if the account is closed. Prices are stored as traded, like the
collector's. It uses today's stock list, and reads the database through the
Supabase CLI login on the PC. It asks for the Alpaca keys unless
`ALPACA_API_KEY_ID` and `ALPACA_API_SECRET_KEY` are set.

1. Dry run, which writes nothing and prints counts only:
   `uv run --locked python scripts/load_past_closes.py --remote <project ref>`
2. With the owner's approval, outside market hours, apply
   `20261228160000_past_closes.sql` and record it in the hosted ledger.
3. With the owner's approval, run the same command with `--write`. Running it
   again adds only sessions that are not loaded.

To undo, run the earlier `private_daily_closes` definition as
`create or replace view`, then `drop table private_prices.past_close;`.

## Turn on dividend dates

`scripts/publish_dividends.py` stores announced cash dividends after each close
([plan](plans/dividend-dates/plan.md)). It uses the same Alpaca keys as the
[price check](#cross-check-prices-against-alpaca), takes a few requests a day,
and is off until both steps are done, each with the owner's approval:

1. Outside market hours, apply `20261228000000_private_dividends.sql` and record
   it in the hosted ledger.
2. After 4 PM ET, on the Hostless worker's private settings, set
   `STOCK_VISION_DIVIDENDS` to `on`. The change redeploys the worker, which
   fetches right away if the market has closed.

The worker logs `{"dividends": "published", "date": "..."}`; any other word means
the stored list was kept, and `key_refused` means Alpaca refused the keys. Remove
the setting to stop it. If the owner closes the Alpaca account, its terms require
deleting the stored list. To undo the migration, run `drop view
public.private_dividends; drop function private_prices.publish_dividends(jsonb);
drop table private_prices.dividends;`.

## Turn on the index strip

`scripts/publish_indexes.py` stores what the SPY, QQQ and DIA funds have done since
the previous close ([plan](plans/index-strip/plan.md)). It uses the same Alpaca
keys as the [price check](#cross-check-prices-against-alpaca), makes one request
after each passing sweep and one after the close, and is off until both steps are
done, each with the owner's approval:

1. Outside market hours, apply `20261228030000_private_indexes.sql` and record
   it in the hosted ledger.
2. Before 9:20 AM or after 4 PM ET, on the Hostless worker's private settings, set
   `STOCK_VISION_INDEXES` to `on`.

The worker logs `{"indexes": "published"}` (or `published_without_outside`, see
[the rate, oil and gold funds](#add-the-rate-oil-and-gold-funds)); any other word means the stored figures
were kept, and `key_refused` means Alpaca refused the keys. Remove the setting to
stop it. If the owner closes the Alpaca account, its terms require deleting the
stored figures. To undo the migration, run `drop view public.private_indexes; drop
function private_prices.publish_indexes(jsonb); drop table private_prices.indexes;`.

## Add the rate, oil and gold funds

The same request also asks for TLT (long Treasury bonds), USO (oil) and GLD (gold)
([plan](plans/rates-oil-gold/plan.md)), with no new setting. Once the
[index strip](#turn-on-the-index-strip) is on, one step is left, with the owner's
approval: outside market hours, apply `20261228120000_private_outside_funds.sql`
and record it in the hosted ledger. Until then the worker logs
`{"indexes": "published_without_outside"}` and stores the index funds as before.
To undo it, run the `create function private_prices.publish_indexes` statement
from `20261228030000_private_indexes.sql` again as `create or replace function`,
under the role steps the newer migration uses.

## Turn on news headlines

`scripts/publish_news.py` stores up to five headlines per stock after each close
([plan](plans/news-headlines/plan.md)). It uses the same Finnhub key and terms
as the fundamentals below, takes about ten more minutes on the worker, and is
off until both steps are done, each with the owner's approval:

1. Outside market hours, apply `20261224235000_private_news.sql` and record it
   in the hosted ledger.
2. After 4 PM ET, on the Hostless worker's private settings, set
   `STOCK_VISION_NEWS` to `on`. The change redeploys the worker, which fetches
   right away if the market has closed.

The worker logs `{"news": "published", "date": "..."}`; any other word means the
stored headlines were kept. Remove the setting to stop it. To undo the
migration, run `drop view public.private_news; drop function
private_prices.publish_news(jsonb); drop table private_prices.news;`.

## Turn on analyst ratings

`scripts/publish_analyst_ratings.py` stores each stock's buy, hold and sell
counts ([plan and terms](plans/analyst-ratings/plan.md)). It uses the same
Finnhub key as the fundamentals below. After each close the worker asks about the
100 stocks fetched longest ago, about two minutes, so the first full list takes
six trading days. It is off until the first two steps are done, each with the
owner's approval:

1. Outside market hours, apply `20261228090000_private_analyst_ratings.sql` and
   record it in the hosted ledger.
2. After 4 PM ET, on the Hostless worker's private settings, set
   `STOCK_VISION_ANALYSTS` to `on`. The change redeploys the worker, which fetches
   right away if the market has closed.
3. Optional, to fill every stock at once (about nine minutes, on your PC):
   `uv run python scripts/publish_analyst_ratings.py`.

The worker logs `{"analysts": "published", "date": "..."}`; any other word means
the stored counts were kept (`no_tickers` also means the migration is missing).
Remove the setting to stop it. To undo the migration, run
`drop view public.private_analyst_ratings; drop function
private_prices.publish_analyst_ratings(jsonb); drop function
private_prices.stale_analyst_symbols(integer); drop table
private_prices.analyst_ratings;`.

## Turn on SEC filings

`scripts/publish_filings.py` stores up to five annual, quarterly and current
reports per stock after each close ([plan](plans/sec-filings/plan.md)). It uses
the same Finnhub key and terms as the fundamentals below, asks the SEC for
nothing, takes about ten more minutes on the worker, and is off until both steps
are done, each with the owner's approval:

1. Outside market hours, apply `20261227223000_private_filings.sql` and record
   it in the hosted ledger.
2. After 4 PM ET, on the Hostless worker's private settings, set
   `STOCK_VISION_FILINGS` to `on`. The change redeploys the worker, which
   fetches right away if the market has closed.

The worker logs `{"filings": "published", "date": "..."}`; any other word means
the stored filings were kept. Remove the setting to stop it. To undo the
migration, run `drop view public.private_filings; drop function
private_prices.publish_filings(jsonb); drop table private_prices.filings;`.

## Turn on past earnings

`scripts/publish_surprises.py` stores each stock's last four quarters of expected
and actual profit per share ([plan](plans/earnings-surprises/plan.md)). It uses
the same Finnhub key and terms as the fundamentals. The worker asks for a fifth
of the list after each close (about two more minutes), and is off until both
steps are done, each with the owner's approval:

1. Outside market hours, apply `20261228080000_private_surprises.sql` and record
   it in the hosted ledger.
2. After 4 PM ET, on the Hostless worker's private settings, set
   `STOCK_VISION_SURPRISES` to `on`. The change redeploys the worker, which
   fetches right away if the market has closed.

The worker fills every stock within five trading days. To fill them at once, run
`uv run --locked python scripts/publish_surprises.py --ca <certificate>` on the
owner's PC (about ten minutes). The worker logs
`{"surprises": "published", "date": "..."}`; any other word means the stored
quarters were kept. Remove the setting to stop it. To undo the migration, run
`drop view public.private_surprises; drop function
private_prices.publish_surprises(jsonb); drop table private_prices.surprises;`.

## Turn on insider trades

`scripts/publish_insiders.py` stores, per stock, the totals of insiders' buys and
sales over 180 days and the five newest, after each close
([plan](plans/insider-trades/plan.md)). It uses the same Finnhub key and terms as
the fundamentals below, asks the SEC for nothing, asks for a fifth of the list each
weekday (about two more minutes), and is off until both steps are done, each with the owner's
approval:

1. Outside market hours, apply `20261228110000_private_insiders.sql` and record
   it in the hosted ledger.
2. After 4 PM ET, on the Hostless worker's private settings, set
   `STOCK_VISION_INSIDERS` to `on`. The change redeploys the worker, which
   fetches right away if the market has closed.

The worker fills every stock within five trading days. To fill them at once, run
`uv run --locked python scripts/publish_insiders.py --ca <certificate>` on the
owner's PC (about eleven minutes). The worker logs
`{"insiders": "published", "date": "..."}`; any other word means
the stored trades were kept. Remove the setting to stop it. To undo the
migration, run `drop view public.private_insiders; drop function
private_prices.publish_insiders(jsonb); drop table private_prices.insiders;`.

## Add company details

`scripts/publish_company_info.py` stores each company's website and industry from
Finnhub and a three-sentence description from Wikipedia
([plan and terms](plans/company-info/plan.md)). The collector does not run it:
these rarely change, so run it by hand on your PC after the list changes, or every
few months. It takes about fifteen minutes and uses the same saved Finnhub key and
writer connection string as below.

1. With your approval, outside market hours, apply
   `20261227230000_private_companies.sql` and record it in the hosted ledger.
2. From the repository folder, run
   `uv run --locked python scripts/publish_company_info.py --ca <Supabase certificate>`.
   It prints counts and `{"publish": "published"}`; anything else means the stored
   values were kept.

To undo it, run `drop view public.private_companies; drop function
private_prices.publish_companies(jsonb); drop table private_prices.companies;`.

## Add half-hour candles

With the owner's approval, outside market hours, apply
`20261224235500_private_day_candles.sql` and record it in the hosted ledger. It
adds only a view, so the stock page shows candles at once and the worker needs no
change. To undo it, run `drop view public.private_day_candles;`.

## Add the typical day

With the owner's approval, outside market hours, apply
`20261229010000_private_typical_day.sql` and record it in the hosted ledger. It
adds only a view over the stored sweeps, so it needs no new storage and no worker
change. The stock page draws a line once 20 full days are stored. To undo it, run
`drop view public.private_typical_day;`.

## Add daily price ranges

With the owner's approval, outside market hours, apply
`20261229000000_private_daily_ranges.sql` and record it in the hosted ledger. It
adds only a view, so the worker needs no change. The "Gone quiet" view lists
nothing until 15 full trading days are stored. To undo it, run
`drop view public.private_daily_ranges;`.

## Load market cap and P/E from Finnhub

`scripts/publish_fundamentals.py` updates `private_prices.fundamentals` once a
day from [Finnhub's free plan](https://finnhub.io/terms-of-service). That plan
is for one non-professional person, forbids sharing the data, and requires
deleting it when the account ends. The hosted collector runs it after each
trading day's close; it never runs in CI.

### Run it on the collector

Set `FINNHUB_API_KEY` in the Hostless worker's private settings, after 4 PM ET
because the change redeploys the worker. A worker started after the close
fetches right away. The fetch stops asking Finnhub after 30 minutes and logs
`{"fundamentals": "published", "date": "..."}` when it worked; any other word
there means the stored values were kept, and the next trading day tries again.
Remove the setting to stop it.

After the first `published` record from the worker, remove the PC task and its
clone, if set up:

```powershell
Unregister-ScheduledTask StockVisionFundamentals -Confirm:$false; Remove-Item -Recurse -Force "$HOME\stock-vision-fetch", "$HOME\stock-vision-fundamentals.log"
```

### Add sales growth, profit margin and debt

Apply `20261228050000_private_company_figures.sql` outside market hours, with the
owner's approval, and record it in the hosted ledger. Do this **before** merging:
the new script sends fields the old database function refuses, which would stop
the whole daily load. Nothing else changes; the next run after a close fills the
three columns.

### Run it on the owner's PC instead

If you use the PC task, update its clone only after the migration.

1. Apply `20261215000000_private_fundamentals.sql` outside market hours, with
   the owner's approval, and record it in the hosted ledger. Do this before
   merging the page change.
2. Create a Finnhub account and save its key at the hidden prompt:
   `uv run keyring set stock-vision.finnhub.io finnhub-api`.
3. Save the writer's connection string, the same value as the worker's
   `STOCK_VISION_PUBLISH_DSN`:
   `uv run keyring set stock-vision.supabase writer-dsn`.
4. Download the Supabase root certificate named in `Dockerfile.collector` to a
   private folder and check its SHA-256 against the one there:
   `curl.exe -o $HOME\supabase-root.crt <URL from Dockerfile.collector>`, then
   `Get-FileHash $HOME\supabase-root.crt`.
5. Run it once from the repository folder. It takes about ten minutes and
   prints counts only:
   `uv run --locked python scripts/publish_fundamentals.py --ca $HOME\supabase-root.crt`.
6. Schedule it on weekdays after the close (5:00 PM here assumes an Eastern
   clock). The task uses its own copy of `main`, so switching branches in your
   working folder cannot break it:

   ```powershell
   git clone --single-branch --branch main https://github.com/brobinson5221/stock-vision.git "$HOME\stock-vision-fetch"
   $dir = "$HOME\stock-vision-fetch"; $git = (Get-Command git).Source; $uv = (Get-Command uv).Source
   $pull = New-ScheduledTaskAction -Execute conhost.exe -WorkingDirectory $dir -Argument "--headless `"$git`" pull --ff-only -q"
   $run = New-ScheduledTaskAction -Execute conhost.exe -WorkingDirectory $dir -Argument "--headless cmd.exe /c `"`"$uv`" run --locked python scripts/publish_fundamentals.py --ca `"$HOME\supabase-root.crt`" > `"$HOME\stock-vision-fundamentals.log`" 2>&1`""
   $trigger = New-ScheduledTaskTrigger -Weekly -DaysOfWeek Monday,Tuesday,Wednesday,Thursday,Friday -At 5pm
   Register-ScheduledTask StockVisionFundamentals -Action $pull, $run -Trigger $trigger -Settings (New-ScheduledTaskSettingsSet -StartWhenAvailable)
   ```

   The task runs hidden, because closing its console window stops the fetch,
   and writes the counts to `stock-vision-fundamentals.log` in your user folder.
   It runs only while you are signed in, and sleep pauses a run until the PC
   wakes.

It publishes nothing, and keeps the old values, when fewer than 90% of symbols
answer or fewer than half have a market cap or half a P/E. A stock Finnhub did
not answer for keeps its last values and date. The page shows the oldest date,
warns when the values are more than four days old; if so, check the log, the
task's last result, and that `stock-vision-fetch` is still on a clean `main`. To stop, run
`Unregister-ScheduledTask StockVisionFundamentals` and, if the account ends,
`delete from private_prices.fundamentals;` in the SQL editor.

## Turn on prices before the open

`scripts/publish_premarket.py` stores each stock's latest price from before 9:30 AM
ET beside its previous close ([plan](plans/premarket/plan.md)). It uses the same
Alpaca keys as the [price check](#cross-check-prices-against-alpaca), fetches every
15 minutes from 8:00 to 9:30 ET on trading days, and is off until both steps are
done, each with the owner's approval:

1. Outside market hours, apply `20261229080000_private_premarket.sql` and record
   it in the hosted ledger.
2. Before 8:00 AM or after 4 PM ET, on the Hostless worker's private settings, set
   `STOCK_VISION_PREMARKET` to `on`. It takes effect from the next session.

The worker logs `{"premarket": "published"}`. `no_trades` means no stock had a
price yet, `bad_answer` means Alpaca's answer could not be read in full,
`key_refused` means it refused the keys, and `rejected` usually means the migration
is missing; each leaves the stored prices as they were. Remove the setting to stop
it. If the owner closes the Alpaca account, delete the stored row, as for the
index strip.

## Cross-check prices against Alpaca

The collector can compare 20 closes from each passing sweep with
[Alpaca's free Basic plan](https://docs.alpaca.markets/us/docs/about-market-data-api).
It is off until both keys below are set. That plan answers for the consolidated
(SIP) feed only 15 minutes after the fact, so each sample is checked about four
sweeps later, in one request. The free single-exchange IEX feed is not used,
because its closes can differ from the full market's. The day's last three or so
sweeps are not checked.

1. Create a free account at [alpaca.markets](https://alpaca.markets/); paper
   trading is enough and needs no funding.
2. In the dashboard, generate an API key. The secret is shown once.
3. In the Hostless worker's private settings, add `ALPACA_API_KEY_ID` and
   `ALPACA_API_SECRET_KEY`, before 9:20 AM or after 4 PM ET because the change
   redeploys the worker. Never put the keys in Git, a chat, or a log.

Each check logs counts only, for example
`{"price_check": "ok", "compared": 20, "differed": 0, "unmatched": 0}`.
`flagged` means a close for the same minute differs by more than 1%. `empty`
means nothing matched, `unmatched` counts tickers Alpaca had no bar for at that
minute, and `failed` means the request did not work. Nothing here changes the
stored prices or whether a sweep passes. Remove either setting to stop it.

To mark stocks that differ on the private page, apply
`supabase/migrations/20261227220000_private_price_doubts.sql` outside market
hours. The collector then keeps one mark per differing ticker, clears it when a
later check agrees, and the page shows only the current session's marks. A
`"store"` entry in the check's log, such as `"rejected"`, means the mark was not
saved, which is expected until the migration is applied.

## Watch for S&P 500 changes

S&P's announcements page answers GitHub's runners and Hostless with 403, so a
task on the owner's PC reads it each evening. It needs `gh` signed in to the
repository. It uses its own copy of `main`:

```powershell
git clone --single-branch --branch main https://github.com/brobinson5221/stock-vision.git "$HOME\stock-vision-notice"
$dir = "$HOME\stock-vision-notice"; $git = (Get-Command git).Source; $uv = (Get-Command uv).Source
$pull = New-ScheduledTaskAction -Execute conhost.exe -WorkingDirectory $dir -Argument "--headless `"$git`" pull --ff-only -q"
$run = New-ScheduledTaskAction -Execute conhost.exe -WorkingDirectory $dir -Argument "--headless cmd.exe /c `"`"$uv`" run --no-project scripts/check_sp500_notice.py > `"$HOME\stock-vision-notice.log`" 2>&1`""
$trigger = New-ScheduledTaskTrigger -Daily -At 8pm
Register-ScheduledTask StockVisionSp500Notice -Action $pull, $run -Trigger $trigger -Settings (New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries)
```

It runs only while you are signed in; a missed run happens at the next chance,
and waits up to 30 minutes of awake time for the network.
The log holds one line of counts. To stop, run
`Unregister-ScheduledTask StockVisionSp500Notice` and delete the clone.

## Load company names and sectors

The private page shows bare symbols until `private_prices.reference` has a row
for each one. Run this at storage setup, and before the first session of each
S&P 500 list change, from an updated `main`:

```powershell
uv run --locked python scripts/load_reference.py "C:/private/constituents.csv" "C:/private/SP500-2026-12-07.txt" "C:/private/reference-2026-12-21.sql" --changes "C:/private/sp500-changes.json" --session 2026-12-21 --as-of 2026-12-18
```

The CSV needs `Symbol`, `Security`, and `GICS Sector` columns, as in the
[DataHub constituents file](https://datahub.io/core/s-and-p-500-companies).
That file lists current members only, so before a change's session, add a row to
your copy for each announced addition the file does not list yet, with its name
and GICS sector from the S&P DJI notice. A second row for a symbol stops the
script.
The list file is the base behind `STOCK_VISION_SP500_SYMBOLS`, and the changes
file holds the value of `STOCK_VISION_SP500_CHANGES`, or `[]` before any
change. `--session` is the session the names are for, and `--as-of` is the
CSV's date. The script stops unless that session's list matches the
collector's pin and every symbol has a name and a sector. Keep all four files
out of Git.

With the owner's approval, run the file in the Supabase SQL editor. Copy it as
UTF-8, because Windows PowerShell otherwise garbles accented names:

```powershell
Get-Content -Raw -Encoding utf8 "C:/private/reference-2026-12-21.sql" | Set-Clipboard
```

It adds and updates rows, so running it twice is safe, and an older file leaves
newer rows alone. Then count the `--session` date's
latest snapshot against the table, using the `universe_sha256` the script printed:

```sql
select count(*) as checked,
  count(*) filter (where r->>'symbol' not in (select symbol from private_prices.reference)) as missing
from private_prices.snapshot s, jsonb_array_elements(s.rows) r
where s.cutoff = (
  select max(cutoff) from private_prices.snapshot
  where session_date = date '2026-12-21' and universe_sha256 = '<printed universe_sha256>'
);
```

`checked` must equal the row count the script printed and `missing` must be `0`.
A `checked` of `0` means that date has no snapshot of that list yet, so the check
is still pending.

## Deploy the private screener page

The private page is a second static build of `frontend/` that reads the three
owner-only views straight from Supabase in the browser. It has no server, no
`/api` path, and no relay through Hostless or Vercel functions.

- `npm --prefix frontend run build:private` needs `VITE_SUPABASE_URL`
  (`https://<project-ref>.supabase.co`) and `VITE_SUPABASE_PUBLISHABLE_KEY`.
  The build stops on a missing URL, a `sb_secret_` key, or a legacy JWT whose
  role isn't `anon`. Only the publishable key reaches the browser; RLS is the
  boundary.
- `frontend/private-site/vercel.json` is the private project's config: no
  rewrites, a strict CSP header (connect-src limited to Supabase, no framing,
  no inline scripts or styles), `no-referrer`, `noindex`, and `no-store` on
  the page. The build also writes a CSP meta tag naming the one project URL.
  `git.deploymentEnabled` builds only `main`, so branches get no preview.
- Sign-in is email and password, then a TOTP code. The session lives in the
  tab's `sessionStorage`, so closing the tab signs out, unless the owner ticks
  "Keep me signed in on this device for 7 days" with the code; then it moves to
  `localStorage` until sign-out or the page's own 7-day limit. With no verified factor
  the page offers authenticator setup, first removing any unfinished TOTP
  factor. The setup key lives only in page memory until the code verifies.
  No view is queried before the session is `aal2`.
- Prices reload every 60 seconds while the tab is visible. Labels use the
  NYSE calendar in `frontend/src/features/private/nyse_calendar.json`, which a
  test keeps equal to the collector's. From the open, prices from an earlier
  session say so; 12 minutes after the open, or when the latest snapshot is
  over 12 minutes old, the page warns "Data is stale." (a missed start or day
  also names the collector's status). After the close (plus 2 minutes for the last publish) it checks for the
  3:55 p.m. (12:55 p.m. early close) snapshot. Each price shows its bar end
  time; a bar over 5 minutes older than the cutoff says "older bar"; a missing
  price says "No price" and sorts last. A failed reload keeps the last prices
  and shows when the store last failed.
- The watchlist is a list of up to 200 tickers in this browser's
  `localStorage` (key `stock-vision:watchlist:v1`). It is never sent to
  Supabase or any server and does not follow the owner to another browser, and
  signing out keeps it. Each row has a Watch or Remove button, and the "My
  watchlist" toggle shows only those rows with the same filters and sorting,
  and switching views returns to the first page.
  Damaged data is ignored, and a browser that refuses to save shows a warning.

Set up after the PR merges (the owner does each step):

1. In Vercel, add a new project from this repository named
   `stock-vision-private`, Root Directory `frontend/private-site`, with
   "Include files outside the root directory" left on. Add
   `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` (Supabase Settings,
   API Keys, publishable key) for Production and Preview. Stay on Hobby.
2. In Supabase Authentication, confirm sign-ups are off and TOTP MFA is
   enabled.
3. Right after the first deploy, before the URL goes anywhere, open it, sign
   in, and set up the authenticator app (or enter a code if TOTP is already
   set up). Until a verified factor exists, the password alone can start TOTP
   setup. Then confirm in Supabase that the owner has exactly one verified
   factor. Confirm the table shows prices
   with bar times, or "No private snapshot has been published yet." before the
   first publish.
4. In a private window, confirm that the page shows only the sign-in form and
   that a request to a view with only the publishable key is refused or returns
   no rows.
5. Record the deployment URL, revision, and result in the
   [deployment history](deployment-history.md).

To roll back, pause or delete the `stock-vision-private` Vercel project; the
public project and the collector are untouched.

## Add the price lines

The private page's "Today" and "5 days" columns read `private_price_history`. Until
the view exists the page says price lines are unavailable and prices still show.

1. With the owner's approval, outside market hours, apply
   `20261222120000_private_price_history.sql` and record it in the hosted ledger.
2. Sign in to the private page and confirm both columns draw lines. Record the
   result in the [deployment history](deployment-history.md).

To roll back, run `drop view public.private_price_history;`.

## Add the close diary

The private page's "Close diary" view reads `private_close_diary`. Until the view exists the page
says the diary is unavailable and everything else still shows.

1. With the owner's approval, outside market hours, apply
   `20261224170000_private_close_diary.sql` and record it in the hosted ledger.
2. The first entry appears after the next session's last sweep. Sign in, open "Close diary",
   confirm the entry, and record the result in the [deployment history](deployment-history.md).

To roll back, run `drop trigger write_close_diary on private_prices.snapshot;`. Past entries stay.

## Add the volume column

The private page's "Volume" column reads `private_day_volume`, one row per
session with the newest sweep's totals, kept 90 days (under 1 MB). It needs both
the migration and the collector's redeploy, in either order. Until the view
exists the page has no column and says volume is unavailable; until the
collector is redeployed every row shows a dash, and before the migration it logs
`"volume": "rejected"` while prices still publish.

1. With the owner's approval, outside market hours, apply
   `20261224233000_private_day_volume.sql` and record it in the hosted ledger.
2. Redeploy the collector before 9:20 AM or after 4 PM ET, and build and deploy
   the private page.
3. After the next passing sweep, confirm the column shows numbers, compare one
   or two against another source, and confirm sweep times are unchanged. Record
   the result in the [deployment history](deployment-history.md).

To roll back, run `drop view public.private_day_volume;` and redeploy the
previous collector revision.

## Add the unusual volume list

The private page's "Unusual volume" view reads `private_volume_marks`: each
stock's shares traded as of each half hour, kept 35 days. A trigger on the
volume table copies them, so the collector is unchanged. Until the view exists
the page says the list is unavailable. The history starts when this is applied,
so the list is empty until 5 full trading days have passed.

1. With the owner's approval, outside market hours, apply
   `20261228210000_private_volume_marks.sql`, after the volume table's migration,
   and record it in the hosted ledger.
2. Build and deploy the private page.
3. After the next sweep on or just after a half hour, confirm one row per mark,
   and after the close confirm sweep times are unchanged. Record the result in
   the [deployment history](deployment-history.md).

To roll back, run `drop trigger keep_volume_mark on private_prices.day_volume;`
and `drop view public.private_volume_marks;`.

## Add the change views

The private page's "Today's movers" and "Since last close" read
`private_change_baselines`. Until the view exists the page says comparisons are
unavailable and prices still show.

1. With the owner's approval, outside market hours, apply
   `20261222000000_private_change_baselines.sql` and record it in the hosted ledger.
2. Sign in to the private page, open both views, and confirm each names a date
   and time and shows changes. Record the result in the
   [deployment history](deployment-history.md).

To roll back, run `drop view public.private_change_baselines;`.

## Keep 90 days of history

Until `20261224160000_keep_90_days.sql` is applied, each publish still deletes sweeps
older than 7 days. A stored sweep of 503 symbols takes about 11 KB (measured
December 24, 2026), so 90 days is about 55 MB of the 500 MB free database.

1. With the owner's approval, outside market hours, apply the file and record it in the
   hosted ledger.
2. After the next sweep, confirm the function now says 90 days:
   `select pg_get_functiondef('private_prices.publish_snapshot(jsonb)'::regprocedure) like '%90 days%';`
3. Record the result in the [deployment history](deployment-history.md).

To roll back, apply the function from `20261211120000_writer_hardening.sql` again. The next
publish then deletes everything older than 7 days, for good.

## Add the unusual-move flags

The private page's "Last 5 min" column reads `private_move_baselines`. Until the view exists the
page leaves the column out, says the flags are unavailable, and prices still show.

1. With the owner's approval, outside market hours, apply
   `20261224000000_private_move_baselines.sql` and record it in the hosted ledger.
2. Sign in to the private page during a session and confirm the column shows moves. Record the
   result in the [deployment history](deployment-history.md).

To roll back, run `drop view public.private_move_baselines;`.

## Turn on price alerts

**Phone alerts were removed from the app in January 2027.** The page has no "Alerts" view and the collector
neither checks nor sends them, so the turn-on steps below no longer apply. Nothing was dropped from the database:
the tables, views and functions stay, unused, with the saved levels, settings, filters and alert log. The rollback
steps below are kept for removing them, which needs Ben's approval. `STOCK_VISION_NTFY_TOPIC` on the Hostless
collector worker is ignored and can be removed.

The private page's "Alerts" view stores levels in `private_prices.price_alert`, and the collector sends each
reached level to ntfy.sh. Until the migration is applied, the view says alerts are unavailable. Until the topic is
set, nothing is sent.

Anyone who knows an ntfy.sh topic can read it, and ntfy.sh sees each message (ticker, price, and level). Keep the
topic out of Git and chat.

1. With the owner's approval, outside market hours, apply `20261224221500_price_alerts.sql` and record it in the
   hosted ledger. Apply it before the collector runs this code with a topic set.
2. Deploy the private page, sign in, and save one level in "Alerts".
3. Make a topic on your own computer and keep it private:
   `python -c "import secrets; print('sv-' + secrets.token_urlsafe(24))"`.
4. In the ntfy phone app, subscribe to that topic on `ntfy.sh`.
5. Before 9:20 AM or after 4 PM ET, set `STOCK_VISION_NTFY_TOPIC` to the topic on the Hostless collector worker.
   A topic shorter than 24 characters is refused.
6. To test, save a level the latest price has already passed. The notification arrives after the next published
   sweep, and the worker logs a `price_alerts` record with counts only.

A level fires once, waits until the price is back on the other side, and fires at most once a day. A failed send is
tried again after the next sweep. Changing a level starts it over. To switch alerts off, remove the setting. To
roll back the database, run `drop view public.private_price_alerts; drop function private_prices.due_price_alerts();
drop function private_prices.mark_price_alerts(jsonb); drop table private_prices.price_alert;
drop function private_prices.rearm_price_alert();`.

### Percent moves

`20261228010000_percent_alerts.sql` adds "moves N% in a day". Apply it, with the owner's approval and outside market
hours, **after** the collector runs the code that words a move; an older collector would word one as a price level.
Until then the "Alerts" view has no percent box. A move is measured from the last stored sweep of the previous
trading day, using only bars at most five minutes old, then and now. A day that was not stored means no moves the
next day. It alerts once a session for each ticker.

A stock split shows as a large move until the split warnings migration is applied; this file works with it in
either order. To roll back, first roll back sector alerts if they are applied, then run in one transaction:

1. `delete from private_prices.price_alert where above is null and below is null;`
2. Run `due_price_alerts` and `mark_price_alerts` from `20261225090000_alert_limits.sql` again as
   `create or replace`, between the same role lines that file uses, and `rearm_price_alert` from
   `20261224221500_price_alerts.sql` as `create or replace`.
3. `drop view public.private_price_alerts;` then run that view's `create view`, `revoke` and `grant`
   statements from `20261224221500_price_alerts.sql`.
4. `alter table private_prices.price_alert drop constraint price_alert_check, drop column move,
   drop column move_sent, add constraint price_alert_check check (above is not null or below is not null);`
5. `drop function private_prices.day_moves(timestamptz);
   drop function private_prices.alert_split_factor(text, date, date);
   drop function private_prices.alert_room(timestamptz, date);` so the file can be applied again.

Quiet hours and the daily limit need `20261225090000_alert_limits.sql`, applied after the file above with the
owner's approval, outside market hours, and recorded in the hosted ledger. Before that, alerts send as before and
the view says the limits are unavailable. Quiet hours are Eastern time, so only the part inside the session has
any effect. To switch both off, clear the three boxes and save. To remove them, run
`20261224221500_price_alerts.sql`'s two `due_price_alerts` and `mark_price_alerts` functions again as `create or
replace`, then `drop view public.private_alert_settings; drop table private_prices.alert_settings;`.

Sector alerts need `20261228020000_sector_alerts.sql`, applied after the files above and after the collector runs
the code that words a sector, with the owner's approval, outside market hours, and recorded in the hosted ledger.
Then set a percent in "Alerts". Sectors are counted in the `price_alerts` record. To switch them off, empty the
percent box. To roll back the database, run in one transaction: `due_price_alerts` and `mark_price_alerts` from
`20261228010000_percent_alerts.sql` again, between the same role lines that file uses;
`drop table private_prices.sector_alert_sent;`; `drop view public.private_alert_settings;`;
`alter table private_prices.alert_settings drop column sector_move;` and then that view's `create view`, `revoke`
and `grant` statements from `20261225090000_alert_limits.sql`. The page then stops offering the box, and the file
can be applied again.

Alert marks on a stock's chart need `20261228060000_alert_log.sql`, applied after the sector alerts file, with the
owner's approval, outside market hours, and recorded in the hosted ledger. A trigger then logs each delivered price
or percent alert; sector alerts were already kept. The collector needs no change. To roll back (do this before
rolling back percent or sector alerts), run in one transaction: `drop view public.private_alert_log;
drop trigger log_price_alert on private_prices.price_alert; drop function private_prices.log_price_alert();
drop table private_prices.alert_log; drop policy owner_reads_sector_alert_sent on private_prices.sector_alert_sent;
revoke select on private_prices.sector_alert_sent from authenticated;`.

Unusual-move alerts need `20261228100000_unusual_alerts.sql`, applied after the files above and after the collector
runs the code that words this alert, with the owner's approval, outside market hours, and recorded in the hosted
ledger. Then tick the box in "Alerts". A ticker says nothing until 11 sessions with a fresh closing price are stored.
To switch one off, untick it and save, or remove the alert if nothing else is set. To roll back the database, run in one transaction: `due_price_alerts`
and `mark_price_alerts` from `20261228020000_sector_alerts.sql` again, between the same role lines that file uses;
`drop function private_prices.usual_moves(date);`; `delete from private_prices.alert_log where side = 'unusual';` and the
`log_price_alert` function from `20261228060000_alert_log.sql` again with `create or replace`; `delete from private_prices.price_alert where above is null and
below is null and move is null;`; `drop view public.private_price_alerts;`; `alter table private_prices.price_alert
drop constraint price_alert_check, drop column unusual, drop column unusual_sent, add constraint price_alert_check
check (above is not null or below is not null or move is not null);` and then that view's `create view` statement
from `20261228010000_percent_alerts.sql` with `create view` for `create or replace view`, and the `revoke` and
`grant` statements for it from `20261224221500_price_alerts.sql`.

Saved filter alerts need `20261228140000_filter_alerts.sql`, applied after the alert log and unusual-move files, with the owner's
approval (it stores each switched-on filter and the stocks it matches), outside market hours, and recorded in the
hosted ledger. It adds its own tables and functions, and adds its sends to the past alerts list, so it and the collector can go in
either order: a collector without the new code never calls it, and new code without the file sends the other alerts as
before. Then tick a filter under "Alerts". Matches are counted in the `price_alerts` record. To switch them off, untick
each filter. To remove them: create `public.private_alert_log` again as `20261228060000_alert_log.sql` does (drop it first,
then grant it again), `drop table private_prices.filter_alert_log; drop view public.private_filter_alerts; drop function private_prices.due_filter_alerts();
drop function private_prices.mark_filter_alerts(jsonb); drop function private_prices.judge_filters();
drop table private_prices.filter_match, private_prices.filter_alert;
drop function private_prices.reseed_filter_alert();`.

## Back up and restore the history

`scripts/backup_history.py` copies every table in `private_prices` to a dated
file in `stock-vision-backups` in your user folder, outside any Git checkout.
It reads with `db query --read-only` and the Supabase CLI login already on the
PC, so it needs no password or key and adds no load to the collector. It depends
on the PC being on and signed in, Node.js, the network, and that login.

```powershell
uv run --locked python scripts/backup_history.py save --remote <project-ref>
```

It prints the file's path and a row count for each table. Each run writes a new
file and deletes none, so a row removed later is still in an older file. The
files hold real prices, headlines, price levels and your user id: keep them
private, and delete them if the Finnhub account ends, as its terms require.
Delete old ones yourself when you want the space.

To run it weekly (Saturday at 10 AM; a missed run starts when the PC is next
on), from a separate copy of `main`:

```powershell
git clone --single-branch --branch main https://github.com/brobinson5221/stock-vision.git "$HOME\stock-vision-backup"
$dir = "$HOME\stock-vision-backup"; $git = (Get-Command git).Source; $uv = (Get-Command uv).Source
$pull = New-ScheduledTaskAction -Execute conhost.exe -WorkingDirectory $dir -Argument "--headless `"$git`" pull --ff-only -q"
$run = New-ScheduledTaskAction -Execute conhost.exe -WorkingDirectory $dir -Argument "--headless cmd.exe /c `"`"$uv`" run --locked python scripts/backup_history.py save --remote <project-ref> > `"$HOME\stock-vision-backup.log`" 2>&1`""
$trigger = New-ScheduledTaskTrigger -Weekly -DaysOfWeek Saturday -At 10am
Register-ScheduledTask StockVisionBackup -Action $pull, $run -Trigger $trigger -Settings (New-ScheduledTaskSettingsSet -StartWhenAvailable -RunOnlyIfNetworkAvailable)
```

Judge a run by `stock-vision-backup.log` and the newest file, not the task's
result, which shows success even when the script failed.

### Restore

Restoring is a hosted write: do it outside market hours. It only adds rows that
are missing (sweeps older than 90 days are dropped again by the next publish). It never changes or deletes a row, so it does not undo a value that
was overwritten with a wrong one.

```powershell
uv run --locked python scripts/backup_history.py restore <file> --remote <project-ref> --table <table>
```

Leave out `--table` to restore every table. It asks you to type `restore`, adds
each table or session day in its own transaction with that table's triggers off,
and prints the rows added. If it stops partway, run it again.

For a new, empty project, apply `supabase/migrations/` first, then restore, then
[set up the writer and the owner](#publish-sp-500-sweeps-to-private-storage)
again; the restored `owner` row holds the old project's user id.

## Prepare the S&P 500 trial manifest

Use a saved copy of the [IVV holdings CSV](https://www.ishares.com/us/products/239726/ishares-core-s-p-500-etf/latest-holdings.csv)
whose embedded date is December 7, 2026. The latest download may have moved
to a different date. The verified equity set matched 503 ticker symbols in
the [SPY holdings](https://www.ssga.com/us/en/individual/etfs/state-street-spdr-sp-500-etf-trust-spy)
and the [published constituent table](https://en.wikipedia.org/wiki/List_of_S%26P_500_companies).
The two fund files contained an additional DS Smith spin-off holding, and
IVV carried Hologic after its index removal. Exclude those two equity rows
for this pinned trial. See the [DS Smith filing](https://www.sec.gov/Archives/edgar/data/51434/000162828026075971/ip-20261122.htm)
and the [Hologic index notice](https://press.spglobal.com/2026-04-06-Caseys-General-Stores-Set-to-Join-S-P-500-DigitalOcean-Holdings-to-Join-S-P-MidCap-400-Broadstone-Net-Lease-to-Join-S-P-SmallCap-600).

```powershell
uv run --locked python scripts/prepare_sp500.py "C:/private/IVV-2026-12-07.csv" "C:/private/SP500-2026-12-07.txt"
```

The command writes a new alphabetized CRLF manifest. It requires 503
symbols and the pinned SHA-256
`881b86cad7a1d67a7372c5203ae7fb937f3223b30db0f20f007a48e7750f68b7`.
It keeps distinct share classes and converts spaces and periods in class
tickers to hyphens. Keep the CSV and generated list outside Git. Verify
provider support and use a 478-fresh-bar threshold in the separate hosted
trial. The current IJR collector still expects its 500-symbol pilot manifest.

## Run the separate S&P 500 trial

After the recurring session finishes, confirm its final summary and verify
the project is within the free allocation. Use one hosted worker instance.
Load the prepared manifest into the private `STOCK_VISION_SP500_SYMBOLS`
setting as a comma-separated line. On Windows, copy it directly without
printing ticker values to the terminal.

```powershell
(Get-Content -LiteralPath "C:/private/SP500-2026-12-07.txt") -join ',' | Set-Clipboard
```

Deploy the collector and verify the private setting offline first.

```sh
/app/.venv/bin/python /app/scripts/public_session.py --validate-universe --stay-alive @sp500
```

Expect one report with source date `2026-12-07`, 503 symbols, and
`passed: true`. Verify that this command is the only active worker process.
Run a single sweep on a separate trading session or use the full-session
command before 9:35 a.m. ET to measure all regular slots. Replace the example
date and offset with a confirmed NYSE session.

```sh
/app/.venv/bin/python /app/scripts/public_session.py --stay-alive @sp500 2026-12-09T09:30:00-05:00 2026-12-09T16:00:00-05:00
```

Use `--single-sweep` for a rehearsal during the regular session. A full trial
that starts or restarts at or after 9:35 a.m. ET skips collection. Keep
`@sp500` in fixed-session mode and let the current run finish before
changing commands. Restore `--recurring --stay-alive @pilot` after the trial
and before the next regular session. Record only coverage, timing, timeouts,
throttling, and post-close billing aggregates. Recheck index membership if
the dated list will be used after a constituent change.

## Verify the hosted membership storage probe

The probe's Dockerfile and SQL were removed on December 21, 2026, after the
result below passed. Git history keeps them.

### December 10, 2026 hosted storage result

[Deployment `1ecd9c37`](https://hostless.cloud/workers/sv-storage-worker-probe/deployments/6b1aec1f5ad28fc71ecd9c37)
ran revision `24ae088` on a standalone worker at 0.05 vCPU and 128 MiB RAM.
Four starts at 1:18:27, 1:18:38, 1:18:54, and 1:19:22 p.m. ET each returned
the December 9 synthetic list with 503 symbols and SHA-256
`3ed8584b6e9c1044cc109dacb8b795e6136bf683d5f654c167c8eec1f979dbb5`.
The earlier cron attempt recorded no runs while builds were queued. The
worker's first command failed because Hostless split its quoted shell
arguments. The direct command above produced the four passing reports.

Both test workloads were paused afterward. Supabase confirmed the temporary
reader login was disabled. Hostless showed USD 0.00 spent and forecast for
the billing cycle after shutdown. The final invoice, recurring writer access,
and production publication and recovery remain open.

## Read the daily data-quality record

A full session logs one aggregate record just before its final summary:

```json
{"data_quality": "ok", "sweeps_checked": 77, "never_priced": 0, "bad_price": 0, "price_jump": 0, "close_checked": true}
```

`data_quality` is `flagged` when any count is above zero:

- `never_priced`: tickers with no usable bar in any passing sweep; `null` when none passed.
- `bad_price`: tickers with a zero or unusable close in any completed bar that day.
  A nonnumeric close fails that sweep as `collector_error` instead.
- `price_jump`: tickers that moved more than 10% between two passing sweeps,
  such as after a halt, big news, a split, or bad data.

After the close, one more fetch checks the last five minutes. It is not published,
pinged, or counted as a sweep, and it is skipped when no sweep passed or
throttling is sustained. `close_checked` is `true` only when it passed with its
cutoff at the close and at least 95% of tickers had the final minute's bar.

Missing tickers and jumps come from passing sweeps and the closing fetch. Bad
closes also count from a sweep that missed the coverage threshold or overran.
The record holds no tickers or prices and never changes the session verdict. A
day with no passing sweep and no bad close, or a restart that skips collection,
logs no record.

The collector asks Public for class shares with a period, such as `XYZ.B` for
the manifest's `XYZ-B`. Public does not know the hyphen form.

## Check an exported collector log

Save the worker's aggregate JSON messages in chronological order as UTF-8
JSON Lines, one object per line. Include the full-session opening record and
all sweep and summary records, including any subsequent restarts for that
date. Use an export of the full-session command, starting with its first
opening record for the selected date. Keep the log file outside Git.

```powershell
uv run --locked python scripts/check_collector_log.py 2026-12-04 "C:/private/worker.jsonl"
```

The checker counts unique scheduled slots from the first attempt and reports
later summaries as `extra_summaries`. It prints `passed` or `failed` when
all slots and the first summary agree, and `incomplete` when the evidence
is missing or inconsistent. Only `passed` exits zero. The checker runs offline.
It also counts private publish records under `publishes` without changing
the verdict.
An absent slot entry is a gap in the log. Record a `missed` sweep only when
the worker explicitly reports that outcome.

## Record hosted collector evidence

Copy this table for each reviewed session. Use aggregate evidence from the
worker overview, logs, and billing dashboard. Record the source for each
observation and mark any missing verification pending. Keep the automated
verdict and any manual acceptance decision in separate rows.

| Field | December 7, 2026 full session |
| --- | --- |
| Worker and deployed revision | Hostless worker overview showed revision `60da974`, one instance at 0.1 vCPU and 256 MB, and an explicit session command with `--stay-alive @pilot`. |
| Trading window and reported coverage | 9:30 a.m. to 4 p.m. ET. The worker summary accounted for all 77 scheduled sweeps with 73 passing, three timeouts, one low-coverage sweep, and zero reported missed sweeps. |
| Offline log reconciliation | The chronological Hostless log view showed 76 of 77 sweep records. The 2:25 p.m. ET record was absent. The checker returned `incomplete`, with 72 passing records, three timeouts, one low-coverage record, and zero extra summaries. Sustained throttling was unknown to the checker. Recovering the missing log entry remains pending. |
| Automated verdict | Failed the threshold of at least 74 passing sweeps, based on the [runner's 95 percent rule](../scripts/public_session.py). The worker reported no sustained throttling. |
| Manual decision | The owner accepted 73 passing sweeps for this trial. The 74-of-77 automated threshold remains in effect. |
| Freshness and failures | The 9:35 a.m. ET sweep returned 474 fresh bars against a 475 minimum. Timeouts occurred at 10:10 a.m., 2:30 p.m., and 3:05 p.m. ET after about 300 seconds each. The last sweep returned 499 of 500 fresh bars. |
| Restarts and shutdown | The 24-hour worker log view showed one opening record at 8:02:48 a.m. ET and one final summary at 3:59:35 p.m. ET, with no later log event visible. At the evening check, the dashboard showed one running instance on `60da974` using the fixed-session `--stay-alive` command. The 8 p.m. ET metric sample showed 0 vCPU and 15.625 MiB, consistent with idle operation at that point. The prior deployment's repeated-start-failure incident was last observed at 8:02:37 a.m. ET, before this run's opening record. Continuous process uptime, a confirmed computer disconnect, and a final pause remain unverified. |
| Billing | The evening dashboard showed USD 0.00 spent this cycle, a USD 0.00 forecast, and no card on file. The final invoice remains unverified. |

An independent market-data quality review confirmed that each of the 73
visible completed sweeps used a cutoff matching its scheduled slot after
time-zone normalization. The opening sweep had 474 exact and fresh bars and
26 missing or excluded bars. All three timeouts were near the five-minute subprocess
deadline. The visible passing sweeps took a median of about 264 seconds and
up to 298 seconds. The aggregate logs cannot identify repeatedly missing
symbols or show why any collection attempt ran long.

| Field | December 8, 2026 first recurring session |
| --- | --- |
| Worker and deployed revision | Hostless worker `sv-smoke`, revision `25612c1`, running `--recurring --stay-alive @pilot`. The trading window was logged automatically at midnight ET. |
| Worker summary | The 3:59:45 p.m. ET summary reported 77 scheduled sweeps, 73 passing, three timeouts, one low-coverage sweep, and no sustained throttling. The automated verdict was failed against the 74-of-77 threshold. |
| Offline reconciliation | The dashboard showed 76 distinct sweep records, including 72 passing, three timeouts, and one low-coverage sweep. The 12:55 p.m. ET record was absent. The offline checker returned `incomplete` when run against the transcribed outcomes, with zero extra summaries. |
| Manual decision | The owner accepted 73 of 77 for the recurring Hostless pilot. The automated threshold remains 74 of 77. |
| Freshness and failures | The 9:35 a.m. ET sweep returned 473 fresh bars against a minimum of 475. Timeouts occurred at 9:45 a.m., 11:55 a.m., and noon ET. The 3:55 p.m. sweep returned 499 of 500 fresh bars. |
| Post-close worker state | Hostless showed the worker running after close. The visible logs contained one opening and one summary. Continuous process uptime, a retry demonstration, and a confirmed computer disconnect remain unverified. |
| Billing | After the close, Hostless showed USD 0.00 spent this cycle and a USD 0.00 forecast. The final invoice remains unverified. |

### December 9, 2026 S&P 500 trial

| Field | Observed result |
| --- | --- |
| Worker and revision | One `sv-smoke` worker at 0.1 vCPU and 256 MB ran the fixed-session `@sp500` command on [revision `77dc9bb`](https://hostless.cloud/workers/sv-smoke/deployments/6b188913a3ea5d4120d8add0). The offline validator passed for the December 7 manifest with 503 symbols. |
| Worker summary | At 3:59:43 p.m. ET the worker reported 76 of 77 passing sweeps, one timeout, and no sustained throttling. The automated verdict passed the 74-of-77 threshold. |
| Offline reconciliation | All 77 distinct slots from 9:35 a.m. through 3:55 p.m. ET matched the summary. The offline checker returned `passed` with zero extra summaries using the transcribed outcomes. |
| Freshness and failures | Passing sweeps had 498 to 501 fresh bars against a minimum of 478. Every passing sweep used its scheduled cutoff. The slowest passing sweep took 290.87 seconds. The 10:15 a.m. ET sweep timed out after 300.11 seconds. The final sweep returned 501 fresh bars. |
| Post-close worker state | Hostless showed the trial worker running after the close. The [restoration deployment](https://hostless.cloud/workers/sv-smoke/deployments/6b19d246dd6d1d72e8c2ed6d) went live on the same revision with `--recurring --stay-alive @pilot`. |
| Billing | The post-close dashboard showed USD 0.00 spent this cycle and a USD 0.00 forecast based on usage through December 9. The final invoice remains unverified. |

The aggregates verify coverage for the pinned list over one session.
Ticker-level provider support, the cause of the timeout, and the first
sweep after restoring recurring IJR remain unverified.

### December 22, 2026 closing check

| Field | Observed result |
| --- | --- |
| Worker and revision | `sv-smoke` on `6a11159`, redeployed December 21 ([history](deployment-history.md)). |
| Worker summary | All 77 scheduled sweeps passed, with no sustained throttling (worker log, read December 22). |
| Data-quality record | `flagged`: 77 sweeps checked, 2 never priced, 0 bad prices, 0 price jumps, `close_checked` true. |
| Cause of the two never priced | A read-only query found both are class shares that had no close in any stored session. The collector asked Public for the hyphen form, which Public does not know, so this is unrelated to the December 21 list change. |
| Fix | The collector now asks with a period. An unpublished run on the owner's PC returned the 3:59 PM ET bar for both. The December 23 session, on `293ed72`, stored a close for both in all 77 sweeps; its record was `ok` with `never_priced` 0 and `close_checked` true. |

## Hand off a collector review

1. Start with a clean child context. Provide the scoped diff, the relevant
   runbook excerpt, and one review question. Run the offline checker when a
   full log export is available.
   Provide its aggregate JSON and exit code. If the export is unavailable,
   name the source and timestamp of the aggregate evidence you observed and
   say which checker results are unavailable.
2. Ask the reviewer for checks performed, findings, evidence for each finding,
   and gaps. Keep raw logs, symbol-level output, and credentials outside the
   handoff. The parent runs commands and retains control of live provider
   calls, restarts, and deployments.
3. Verify each finding against the source yourself. In the PR, record what
   the offline review verified and cite any separate hosted or authorization
   evidence. Mark checks pending when you lack evidence.

## Evaluate the collector reviewer

Use the synthetic cases in `tests/unit/test_collector_log.py`. Generate
their logs in a new temporary directory, then run the offline checker against
each generated `worker.jsonl` for `2026-12-04`.

```powershell
uv run --locked pytest tests/unit/test_collector_log.py --basetemp "PATH-TO-NEW-TEMP-DIRECTORY"
```

Start a fresh Codex session in the project and ask it to invoke
`stock-vision-collector-reviewer` by name with a clean child context. Supply
only the checker JSON, exit codes, and relevant runbook excerpts or scoped
diff. Confirm a child with that role ran and compare its report with the test
assertions. Keep expected results out of the handoff.

- The complete case should pass with 74 of 77 sweeps passing, two timeouts,
  one low-coverage sweep, zero missed sweeps, and two extra restart summaries.
- The case missing its first summary should be incomplete even though all 77
  slots were observed. Sustained throttling is unknown in that case.
- The case missing a sweep record should be incomplete with 76 observed
  slots, even when the original summary reports a passing session.

The parent prepares evidence and runs commands. This lets the reviewer use the
checker's result without shell access or raw worker logs. The parent verifies
findings and retains control of provider calls, credentials, and deployments.
Repeat the evaluation when the role changes. The next real collector PR is
where the team compares the review with its usual review process.
The pilot takes its offline reliability review scope from [VoltAgent's SRE role](https://github.com/VoltAgent/awesome-codex-subagents/blob/main/categories/03-infrastructure/sre-engineer.toml).

## Verify the Linux collector

Run both targets from the repository root with Docker in Linux container mode.

```sh
docker build -f Dockerfile.collector --target test -t stock-vision-collector:test .
docker run --rm --network none --cpus 0.1 --memory 256m stock-vision-collector:test
docker build -f Dockerfile.collector -t stock-vision-collector:local .
docker run --rm --network none --cpus 0.1 --memory 256m stock-vision-collector:local
```

The runtime image defaults to the synthetic smoke command. A passing run
exits zero and prints a JSON object with `synthetic` and `passed` set to `true`,
a nonzero `uid`, 499 fresh bars, and one missing bar.

For the Hostless synthetic trial, select a standalone cron job built with
Docker, `Dockerfile.collector`, and the repository root as working directory
and build context. Use `/app/.venv/bin/python /app/scripts/smoke_public_collector.py`
as the job command and leave the environment and storage empty. Confirm the
account has no payment method and the estimate is $0 with one instance at
0.1 vCPU and 256 MB. Run it manually, record the execution timestamps, exit
status, result and account usage, and leave its schedule paused.
See [Hostless cron jobs](https://docs.hostless.cloud/app/cronjobs) and
[the shared allowance](https://docs.hostless.cloud/plans/limits).

Hostless limits cron executions to 30 minutes. Confirm a background worker
can run continuously at $0 before attempting a full-session pilot.

For a standalone worker smoke test, use the same Dockerfile and resource
limits with one replica. Set this command directly in Hostless.

```sh
/app/.venv/bin/python /app/scripts/smoke_public_collector.py --stay-alive
```

The worker waits for shutdown after printing a passing result. Inspect its
logs and billing usage, then pause it.

## Deployment

Follow the [hosted preview runbook](../README.md#review-a-hosted-preview) for
frontend PR previews. Run the provider experiments
privately and keep the public deployments on synthetic data during the pilot.
