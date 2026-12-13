# Stock Vision

Stock Vision is a local stock screener with a FastAPI API and a React frontend.
Search by company or symbol, filter by sector and financial ranges, and sort
the results.

**Sample data only.** The screener uses six fictional companies and synthetic
USD values. It has no live market feed. The API labels the data
`synthetic-sample`. All six rows fit on one page. Unavailable metrics are
labeled in the table, and browser tests use a larger synthetic fixture to verify
pagination. See the [implementation plan](tasks/plan.md) and
[task checklist](tasks/todo.md).
The offline API suite verifies that the public API stays on the sample dataset
even when a separate app instance has a private snapshot fixture.

For development, start with the [sample app launch steps](#run-the-sample-api)
or the [private collector runbook](tasks/provider-experiments.md).
The [harness engineering plan](tasks/plan.md#harness-engineering-priorities)
tracks collector log verification, repository navigation, and public data isolation.
Use the [collector log checker](tasks/provider-experiments.md#check-an-exported-collector-log)
to verify a full-session export offline.
Expect an `incomplete` result if a sweep record is missing from the export.
The [December 11 gap analysis](tasks/plans/sweep-gaps/analysis.md) explains why a
missing record points to a log or process problem, not a skipped sweep.
Use the [hosted evidence record](tasks/provider-experiments.md#record-hosted-collector-evidence)
to review a trial's result, worker behavior, and billing evidence. Check the
post-close worker state before enabling the recurring schedule.
The [project review routing](AGENTS.md#review-routing) names six Codex
subagents and explains when to use each one. Start a Codex review in the
repository and ask it to use the matching role.
The [collector reviewer evaluation](tasks/provider-experiments.md#evaluate-the-collector-reviewer)
uses synthetic log summaries to check the reviewer in a fresh Codex session.
The [review and verification plan](tasks/plan.md#review-and-verification-work)
tracks the live collector review, PR template, labels, and deployment history.

The [private intraday pilot](tasks/intraday-pilot-plan.md) uses offline fixtures
to exercise snapshot publication and recovery. The screener shows the source,
bar timestamp, and a stale label when a published snapshot has expired. See the
[pilot runbook](tasks/provider-experiments.md) to fetch real one-minute bars
locally with the Public Python SDK and Windows Credential Manager. The
[pilot checklist](tasks/intraday-pilot-todo.md) tracks the 500-stock SDK trial
and full-session verification before private screener integration. The
[local session runner](tasks/provider-experiments.md#run-one-trading-session)
records aggregate results every five minutes against a fixed cutoff for each
sweep, even when the collector starts in the following minute.
Use `--single-sweep` to verify one live sweep with the same aggregate metrics.
It waits automatically for a completed minute during the session.
See the [Windows pilot result](tasks/intraday-pilot-todo.md#task-6--verify-the-live-hostless-pilot)
for the measured 500-symbol baseline.
The [cloud collector plan](tasks/intraday-pilot-plan.md) tracks the transition
to a separate $0 Hostless job and private snapshot access.
The [hosted universe runbook](tasks/provider-experiments.md#validate-the-hosted-pilot-universe)
shows how to import the archived IJR holdings once and run the offline
validation worker with `--validate-universe --stay-alive` before any Public calls.
For one hosted live sweep, use `--single-sweep --stay-alive` and pause the
worker after the aggregate report.
For a full hosted session, use `--stay-alive` with the confirmed session hours
and pause the worker after the final summary.
The [recurring worker runbook](tasks/provider-experiments.md#run-recurring-hostless-collection)
describes the NYSE calendar and how to enable daily collection.
The [collector image smoke check](tasks/provider-experiments.md#verify-the-linux-collector)
runs without a Public credential and reports aggregate synthetic results.
Use its `--stay-alive` option to keep a Hostless smoke worker running after it passes.
The [hosted smoke result](tasks/intraday-pilot-todo.md#task-5--run-the-collector-image-on-hostless)
records the standalone worker verification.

## Run with Docker

With Docker running and localhost port 8000 free, build and run from the
repository root:

```sh
docker build -t stock-vision:local .
docker run --rm --name stock-vision-sample -p 127.0.0.1:8000:8000 stock-vision:local
```

Open [the screener](http://127.0.0.1:8000/). The same process serves the API at
`/api` and the built frontend at `/`. Open [API health](http://127.0.0.1:8000/api/health)
to check startup. If you have uv, run the smoke check in a second terminal from
the repository root:

```sh
uv run --locked python scripts/smoke_container.py
```

The smoke test checks health, stock data, HTML, JS/CSS, and JSON errors. Press
Ctrl+C in the Docker terminal to stop and remove the container.

## Review a hosted preview

For the recurring collector and private S&P 500 screener milestones, see the
[intraday pilot checklist](tasks/intraday-pilot-todo.md). The public demo below
serves the bundled sample data.
The [collector runbook](tasks/provider-experiments.md#record-hosted-collector-evidence)
records the first recurring session and its post-close billing.
Passing `@sp500` sweeps can also be saved to an owner-only Supabase schema
once its private setting exists; see
[private storage](tasks/provider-experiments.md#publish-sp-500-sweeps-to-private-storage).
Set `STOCK_VISION_HEARTBEAT_URL` to a private Healthchecks.io ping URL and the collector pings it after each passing sweep; see the
[heartbeat alert runbook](tasks/provider-experiments.md#set-up-the-collector-heartbeat-alert).
The public demo never reads it; the separate
[private screener page](tasks/provider-experiments.md#deploy-the-private-screener-page)
does, after the owner signs in with a password and a TOTP code. The page keeps a
watchlist of up to 200 tickers in the browser only; use Watch on a row, then "My watchlist" (switching views returns to page one).
The public demo has the same watchlist over its fictional sample, also in the browser only; its build never includes
Supabase, sign-in, or private-only text (`check:public-bundle` enforces this).
The public demo also has "Today's movers" and "Since last close" mockups; the owner approved the look on December 12. Their
comparison prices are made up in the browser; the private page does not have them yet. Switching views
clears the table until the new rows load. The two change views show only the price range filter and put
the change next to the symbol.
Its other saved screens are a [draft proposal](tasks/private-screens-proposal.md). CI checks that schema against a disposable
PostgreSQL 17 server whose image is pinned by digest; locally, set `STOCK_VISION_TEST_DATABASE_URL` to an
administrator URL for a throwaway server to run those tests, or they skip.
The tests apply the migration as a non-superuser, as hosted Supabase does.
`scripts/writer_password.py` makes the writer's password and SQL that holds
only its SCRAM verifier, and the database refuses snapshots dated in the future.
The writer role holds at most five connections, its sessions default to a
10-second statement timeout, and rejected rows never name a ticker in the
error text; a project set up earlier applies the second migration once, as
the runbook's step 1 says.
On the hosted project the writer can reach only the `public` and
`private_prices` schemas and run only the two publish functions; the built-in
`pg_advisory_lock` family stays open to every role, a risk the owner accepted
on December 12, so rotate the writer password if it leaks.
A slow or failing database delays a sweep by at most 15 seconds and never
stops collection.
Use the [offline S&P 500 preparation steps](tasks/provider-experiments.md#prepare-the-sp-500-trial-manifest)
to build the dated ticker list for a separate trial. Choose a new output file
on a local filesystem that supports hard links.
Use the [fixed-session trial steps](tasks/provider-experiments.md#run-the-separate-sp-500-trial)
to validate the hosted setting and run the 503-symbol coverage check.
The [December 9 trial](tasks/provider-experiments.md#december-9-2026-sp-500-trial)
passed 76 of 77 sweeps. The [offline membership refresh](tasks/provider-experiments.md#verify-an-sp-500-membership-refresh-offline)
validates a dated export and retains the last verified list on failure. Its
session mode holds announced index changes until their effective session,
remembers every announced change in a history file beside the list and
refuses to run without it or for a weekend session,
flags a stale saved list with exit code 3, and records before-and-after
snapshots without saving them. Recurring collection can also run on the
S&P 500 with `--recurring --stay-alive @sp500`: each morning it applies the
announced changes in a private setting on their effective date and checks the
result against a checksum pinned in the code, so the December 21 change
switches lists by itself. See the
[S&P 500 recurring runbook](tasks/provider-experiments.md#run-recurring-sp-500-collection). The
[rollout prerequisites](tasks/intraday-pilot-plan.md#hosted-sp-500-refresh-prerequisites)
record the DataHub comparison, the worker disk size check, and the private
storage test. The [hosted storage probe](tasks/provider-experiments.md#verify-the-hosted-membership-storage-probe)
verified read-only access and checksum recovery across four worker starts.
The next source check is the December 21 rebalance.
The [604-symbol trial plan](tasks/intraday-pilot-plan.md#604-symbol-trial-plan)
describes the larger-universe capacity test. The December 11 step 0 projection
put 604-symbol sweeps over the five-minute deadline, so the hosted trial day
is skipped.

The [Hostless demo](https://stock-vision.hostless.app/) serves the frontend and
FastAPI from the root Docker image. Vercel builds the `frontend` directory with
the Vite preset, Node.js 24, `npm ci`, and `npm run build`, then serves `dist`.
The preview forwards `/api/*` to Hostless using `frontend/vercel.json`.

Open the Vercel preview for the PR commit you want to review. Confirm the stock
table loads, try a search or a sector filter, and check `/api/health` for
`{"status":"ok"}`.

If the preview still fails, compare its `/api/health` response with
[Hostless API health](https://stock-vision.hostless.app/api/health). If both
fail, check the Hostless deploy and runtime logs. If only Vercel fails, check the
preview build and rewrite. Use the Hostless demo URL while investigating a
preview issue.

### Production deployment history

Record the live revision, hosted smoke result, and previous successful
deployment for each production change. Use the service dashboard to confirm
the revision before running its smoke check. For the hosted Supabase project,
record each applied migration file and the runbook check that followed it.

| Verified (ET) | Production service | Live revision | Hosted smoke | Rollback target |
| --- | --- | --- | --- | --- |
| 2026-12-07 | [Hostless public screener](https://stock-vision.hostless.app/) | [`2320a8b`](https://github.com/brobinson5221/stock-vision/commit/2320a8b75358c7d44f1595e1419ed0905740a99f), live in Hostless | HTTPS smoke passed for health, sample stock data, HTML, assets, and JSON errors. | [`fe9393e`](https://github.com/brobinson5221/stock-vision/commit/fe9393e6c239bfb62d0bfdddfe55420138feb8d4), previous successful Hostless deployment with the same public runtime source. |
| 2026-12-10 | Hostless private collector worker `sv-smoke` | [`1b61133`](https://github.com/brobinson5221/stock-vision/commit/1b61133848294da379191698cbf5324c72ffc800), live in Hostless with `--recurring --stay-alive @sp500` | The startup `--validate-universe` check passed with 503 symbols and source date 2026-12-07. The first recurring S&P 500 session (2026-12-11) is pending. | The `--recurring --stay-alive @pilot` command on the same worker; its private setting stays in place. |
| 2026-12-10 | Supabase private storage (free project) | [`20261211000000_private_prices.sql`](supabase/migrations/20261211000000_private_prices.sql) from [`38d5e43`](https://github.com/brobinson5221/stock-vision/commit/38d5e43), applied in the SQL editor | Steps 1 to 4 of the private storage runbook passed, including the synthetic access check. Publishing stays off until step 5. The PR #89 hardening migration is not applied yet. | Publishing is off; to cut off the writer, run `alter role stock_vision_writer nologin;`. |
| 2026-12-11 | Supabase migration history | Recorded the previously applied `20261211000000` in the hosted ledger | Verified the live function definitions and the table, policy, and view access checks. Confirmed both probe entries are still recorded. The [CLI preview](tasks/provider-experiments.md#preview-hosted-supabase-migrations) against a local copy of the hosted history listed only writer hardening. Hosted CLI login is still pending. | History entry only. No schema change. |
| 2026-12-11 | Supabase migration preview | Tried the hosted dry run with a temporary read-only login | Both database clients failed to connect from the local machine. Removed the preview login and verified the hosted history still contains the same three versions. | Temporary login removed. No migration applied. |
| 2026-12-11 | Hostless private collector worker `sv-smoke` (first full `@sp500` session) | No deploy; still `1b61133` | Read from the Hostless logs after the close: 66 of 77 slots have a record. 64 passed, 1 `timeout` (10:00, 300.1 s), 1 `collector_error` (11:00), none `missed` or `low_coverage`. Passing sweeps took 252 to 288 s (median about 272 s) against the 300 s limit. Evidence gaps: 11 slots have no record (10:40, 10:45, 10:55, 11:05, 11:20, 11:40, 12:55, and 15:40 to 15:55), there is no end-of-session summary, and the worker CPU fell to 0 near 3:47 PM ET while Hostless still showed it running. Whether Hostless dropped log lines or the worker stalled is unresolved. The publish setting stays off until it is. Owner TOTP: one verified factor exists in Supabase. | No change needed. |
| 2026-12-11 | Supabase migration (private storage) | [`20261211120000_writer_hardening.sql`](supabase/migrations/20261211120000_writer_hardening.sql) from PR 89, applied in the SQL editor at about 4:39 PM ET | Verified the writer role: connection limit 5, `statement_timeout` 10s, `idle_in_transaction_session_timeout` 30s. `publish_snapshot` is still owned by the publish owner role and only the writer and owner can run it. | Not needed; the change adds limits only. |
| 2026-12-11 | Hostless private collector worker `sv-smoke` (publishing on) | [`5d47bcd`](https://github.com/brobinson5221/stock-vision/commit/5d47bcd3e51ef515d13e18b4d95c70880a11c539), then redeployed on [`0aa477f`](https://github.com/brobinson5221/stock-vision/commit/0aa477f) with `--recurring --stay-alive @sp500`; `STOCK_VISION_PUBLISH_DSN` set about 4:50 PM ET | The first two attempts failed (placeholder host, then a wrong password, `collector_day` `connection` and `rejected`). After the writer password was reset, the 5:08 PM ET start wrote its first `collector_day` row (`start_window_missed`, expected after the close). No snapshot yet; the first passing `@sp500` sweep on Monday publishes one. Owner decision to switch with the Dec 11 log gaps unresolved, since CPU and memory were steady to the close and no restart was seen. | Remove `STOCK_VISION_PUBLISH_DSN` and redeploy; the previous revision `1b61133` also works. |
| 2026-12-11 | Private screener page (free Vercel Hobby project `stock-vision-private-site`) | [`ee321e6`](https://github.com/brobinson5221/stock-vision/commit/ee321e60b2a8eb58d7c58d1b24eb68d3c7842350), deployment `dpl_2KEt5bwxfvQxVN21Tmo3fpB2eJH6` at `stock-vision-private-site-nine.vercel.app` | Owner signed in with password and TOTP and saw "No private snapshot has been published yet." A private window showed only the sign-in form. Supabase holds one verified TOTP factor and no unfinished one. Prices on real data are pending until the collector publishes after step 5. | Pause or delete the Vercel project; the public project and the collector are untouched. |
| 2026-12-12 | Supabase writer role (owner acceptance) | No change | Read-only privilege audit: the writer runs only the two publish functions. The owner accepted that the built-in `pg_advisory_lock` family stays open to it, since hosted Supabase does not allow revoking it. | Rotate the writer password with `scripts/writer_password.py` if it leaks. |
| 2026-12-12 | Supabase CLI access check (owner's PC) | No change | A read-only `db query` with Supabase CLI 3.6.0 reached the hosted project. The ledger lists the two probes and `20261211000000`, not `20261211120000` (applied in the SQL editor). See the [CLI steps](tasks/provider-experiments.md#preview-hosted-supabase-migrations). | Nothing to roll back. |
| 2026-12-12 | Supabase migration history | Recorded the already applied `20261211120000_writer_hardening.sql` in the hosted ledger | With the owner's approval, on a Saturday. A read-only query then listed four versions, and the writer's connection limit and timeouts were unchanged. No schema change. | Delete the `20261211120000` row from `supabase_migrations.schema_migrations`. |
| 2026-12-13 | Hostless private collector worker `sv-smoke` (heartbeat alert) | [`ea06141`](https://github.com/brobinson5221/stock-vision/commit/ea06141663cff4b2469bc64b4d92125f3c2ee35a), redeployed about 2:29 PM ET after the private `STOCK_VISION_HEARTBEAT_URL` setting was added; command unchanged (`--recurring --stay-alive @sp500`) | The owner created a Healthchecks.io check (cron `*/5 10-15 * * 1-5`, America/New_York, 15 minute grace, email alert). The deployment succeeded and the worker's startup records show the S&P 500 list passed with 503 symbols. The first heartbeat is pending the first passing sweep on Monday, December 14. | Remove `STOCK_VISION_HEARTBEAT_URL` and redeploy; pause the check on holidays and early-close days. |

To have an agent log a change, run the `record-hosted-event` skill
(`/record-hosted-event` in Claude Code, `$record-hosted-event` in Codex). It opens
a docs-only PR and never changes a hosted service.

Find the rollback target on the app's **Deployments** tab and rerun the
HTTPS smoke check after any rollback. [Hostless deployment guide](https://docs.hostless.cloud/app/deployments)

Record private collector evidence in the
[collector runbook](tasks/provider-experiments.md#record-hosted-collector-evidence).

## Set up locally

Install Git, [uv](https://docs.astral.sh/uv/getting-started/installation/), and
Node.js 24 with npm. From a terminal:

```sh
git clone https://github.com/brobinson5221/stock-vision.git
cd stock-vision
./scripts/setup.sh
```

[scripts/setup.sh](scripts/setup.sh) runs `uv sync --locked`, installs the
pre-commit and commit-message hooks, and runs `npm --prefix frontend ci` when
Node.js 24 or newer is available. uv follows the Python 3.15 pin in
[.python-version](.python-version) and installs development tools into `.venv`.
The Codex app's local environment and Claude Code cloud sessions run the same
script, so every checkout gets the same locked versions.

## Development loop

For frontend design work, [PRODUCT.md](PRODUCT.md) describes the screener's
purpose, data limits, and open product decisions. Impeccable defaults to a
code-first workflow. Its optional Live mode targets the local frontend entry
point. Agent hook registration and trust are local setup steps.

The [agent toolkit](.agents/toolkit.md) includes project copies of Archify and
Archify PR, plus skills for interactive browser debugging, Dependabot, refactor
planning, and repairing references after file moves.

Start a branch from updated `main` using `<agent>/<type>/<description>`, where
`<agent>` is `codex` or `claude`, for example `codex/feat/sample-screener` or
`claude/docs/share-agent-guidelines`. Descriptions use lowercase letters and digits
separated by single hyphens. Allowed types are `feat`, `fix`, `docs`, `style`,
`refactor`, `perf`, `test`, `build`, `ci`, `chore`, and `revert`.

Run checks from the repository root:

```sh
uv run --locked ruff check .
uv run --locked ruff format --check .
uv run --locked pytest tests
uv run --locked pre-commit run --all-files
uv run --locked python scripts/check_branch.py codex/feat/sample-screener
```

### Secret scan

The repository is public, so [Gitleaks](https://github.com/gitleaks/gitleaks)
(MIT license, free for public and private repositories) blocks private details
before they land. [.gitleaks.toml](.gitleaks.toml) adds patterns for Supabase and
Hostless identifiers, database connection strings with passwords, the writer
password, the owner's user id, long ticker lists, and private snapshot files on
top of Gitleaks' default rules. The file holds patterns only, never real values.
[scripts/gitleaks.py](scripts/gitleaks.py) downloads the pinned release
(v8.30.1, SHA-256 checked) once and runs it for the `gitleaks` pre-commit hook
(staged changes) and the `secrets` CI job (the change's commits, then the whole
history, both blocking). Findings are redacted. Run it by hand with
`python scripts/gitleaks.py history`. Add a new private-detail pattern to
`.gitleaks.toml` with a case in `tests/unit/test_gitleaks_rules.py`; allow a
harmless test value with an allowlist entry there, not by weakening a rule.

Tests cover branch validation, package imports, sample data, and schema bounds.
Format with `uv run ruff format .`.
`.editorconfig` mirrors the Ruff settings in `pyproject.toml` (100-column Python
lines, 4-space Python, TOML and SQL, 2-space frontend and YAML, LF endings), so an
editor that reads it formats the same way. The frontend has no Prettier; ESLint
checks it and `.editorconfig` sets its indentation.
Hooks can change files; review and stage those edits before retrying a commit.

Use `uv add PACKAGE` for runtime dependencies and `uv add --dev PACKAGE` for
development tools. Commit `pyproject.toml` and `uv.lock` together when they change.
The frontend's `npm audit` is clean since Dependabot's bump in PR 124; the
[task checklist](tasks/todo.md) records the check.

The package lives in `src/stock_vision/` and installs during locked sync. Verify
it with `uv run --locked python -c "import stock_vision"`. Build a source archive
and wheel with `uv build`; outputs go to the ignored `dist/` directory. FastAPI
and Uvicorn are runtime dependencies. pytest and httpx2 support API testing.

`stock_vision.stocks.source.load_sample_stocks()` loads validated, immutable
records from package resources, independent of the working directory. The
first successful load is reused until the server process restarts. Price is
USD per share and market capitalization is USD; unavailable market cap and P/E
remain `None`. Pagination inputs default to limit 50 and offset 0, with limit
1–100 and nonnegative offset.

## Run the sample API

From the repository root, start the API in terminal 1 and leave it running:

```sh
uv run --locked uvicorn stock_vision.main:app --reload
```

Open [the API explorer](http://127.0.0.1:8000/docs) to try requests.
`GET /api/health` returns `{"status":"ok"}`. `GET /api/stocks?limit=2&offset=0`
returns `items`, `total`, `limit`, `offset`, `provenance`, `source_name`,
`as_of`, `sectors`, and `currency`. `source_name` is an optional display label.
`as_of` is a timezone-aware timestamp or `null` when the source supplies none.
`sectors` lists sectors from the full dataset, independent of filters and pages.
The default sort is symbol ascending. The API applies the selected sort before
pagination. Out-of-range pages are empty with the total preserved. Invalid page
bounds return HTTP 422.

Add `q` to search for part of a symbol or company name and `sector` to match a
full sector name. For example, `/api/stocks?q=demo&sector=Technology&limit=1`
returns DEMOA with a matching total of two. Both filters ignore case and trim
surrounding whitespace. Blank filters are ignored. Each parameter accepts up to
100 characters. The API applies both filters before ordering and pagination.

Use `min_price` / `max_price` or `min_market_cap` / `max_market_cap` for
USD bounds, and `min_pe_ratio` / `max_pe_ratio` for P/E. For example,
`/api/stocks?sector=Technology&max_price=75` returns DEMOD. Bounds are
inclusive and combine with search and sector. Omit either bound for an
open-ended range. A stock with an unavailable metric is excluded only when
that metric has an active range. Malformed, nonfinite, or reversed bounds
return HTTP 422, as do negative price or market cap bounds. P/E may be negative.

Use `sort_by` with `symbol`, `name`, `sector`, `price`, `market_cap`, or
`pe_ratio` and set `sort_dir` to `asc` or `desc`. The default is symbol
ascending. For example, `/api/stocks?sector=Technology&sort_by=price&sort_dir=desc`
returns DEMOA before DEMOD. Sorting happens after filtering and before
pagination. Unavailable values appear last in either direction, and equal
values use ascending symbol order. Unsupported sort options return HTTP 422.

## Run the frontend

From the repository root in terminal 2, start Vite:

```sh
npm --prefix frontend run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

Open [the screener](http://127.0.0.1:5173/). Vite forwards `/api` requests to
`127.0.0.1:8000`. The screener displays the source and snapshot time when
available. The packaged source is labeled synthetic sample data. The table
displays prices and market capitalization in USD and marks unavailable metrics. Previous/Next
controls browse 50-row pages, preserve the API query, announce result ranges,
and disable invalid navigation. On narrow screens, focus the table region and
use arrow keys to scroll horizontally; row and column headers stay visible.
Loading, empty, and retryable error states remain available. Reload cancels the
previous request; late responses cannot replace current results.

Combine a symbol or company search and sector with minimum or maximum values
for price, market cap, and P/E. Leave either bound blank to leave that side
open. Enter USD amounts as plain numbers, such as `400000000` for $400 million.
Changing a filter returns to the first page. **Clear filters** restores the
unfiltered list. Select another column heading to sort it ascending, or select
the active heading to reverse the order. Sorting keeps your filters and returns
to the first page. Heading buttons also work with Enter or Space. Press Ctrl+C in each
terminal to stop the services.

## Replay a market day

To try the private screener while the market is closed, run:

```sh
npm --prefix frontend run replay
```

It opens [the replay page](http://localhost:5180/replay.html): the private
screener over a made-up day (60 `SYN` stocks) at 20 times real speed, so a new
snapshot arrives about every 15 seconds. It needs no sign-in, API, or Supabase
project, and it sends nothing to one. The page runs the private screen's own
loading, validation, and freshness code. Add `?at=10:55` to start at an Eastern
time, or `?speed=60` to change the speed. Nothing is published from 11:00 to
11:45, so the stale warning shows. Replay is a development server page only;
neither deployed build contains it. Its watchlist is separate, because the
browser stores one per port. Movers and since-last-close are still sample-data
mockups on the public page, so replay does not cover them.

## Verify the frontend

From the repository root, run:

```sh
npm --prefix frontend run lint
npm --prefix frontend run build
npm --prefix frontend run check:public-bundle
npm --prefix frontend run test:unit
```

ESLint checks TypeScript and TSX, including the frontend's tool configuration
and browser tests. The lint parser uses the TypeScript 6 API alongside the
TypeScript 7 compiler. The build runs strict TypeScript checking and writes
static assets to `frontend/dist/`.

Stop the development servers before running the browser test. On Linux, add
`--with-deps` to the install command if Chromium's system libraries are missing.

```sh
npm --prefix frontend exec -- playwright install chromium
npm --prefix frontend run test:e2e
```

`check:public-bundle` fails if the public build contains Supabase code, sign-in code, or any other private-only text listed in `scripts/check-public-bundle.mjs`.
`vite.config.ts` loads the private build's checks from
`frontend/private-site/policy.ts`, so the Docker image copies that file as well.
`test:unit` runs Node's test runner on the browser-side browsing, calendar,
freshness, and data checks. The browsing cases in
`tests/fixtures/browse_cases.json` also run against the API in pytest.

Each build also has an accessibility test that runs the axe checker
(`@axe-core/playwright`, `frontend/tests/axe.ts`) on its main pages, wide and at
320 pixels, and fails on any serious or critical WCAG 2.0/2.1 A or AA problem. The
check finds only what a tool can see, so it does not replace trying the page
with a keyboard. The row buttons are named "Watch SYMBOL" so the spoken name
starts with the visible word.

Leave ports 8000, 4173, 4174, and 4175 free. Playwright starts and stops the sample
API, the public Vite preview, and a private build on port 4174 that points at a
fake Supabase project answered by the tests. The private preview runs with `--mode private`, because Vite 8.4 refuses a second
preview process with the same project and mode, and the two previews start together. The private tests cover sign-in,
the TOTP code and setup, bar times, missing prices, stale and missed-day
labels, a store outage, a slow older reload that must not replace newer
prices, sign-out, and that the page never calls `/api` or
breaks its CSP. The suite extends the sample to 51 rows to exercise real pagination,
combined filters, range validation, keyboard sorting, and page reset. It also
tests recovery from an HTTP 503 and from a page that becomes out of range,
plus cancellation of a superseded search. A replay test runs the development
server on port 4175 and checks that nothing leaves the machine.
Failed runs retain `trace.zip`
under `dist/e2e-results/`. CI uploads available traces as `browser-failure-traces`.

Make focused Conventional Commits with working code and its tests together.
Use `uv run cz commit` for prompts, or `git commit -m "ci: validate conventions"`.
Separate independently reviewable tooling, feature, and documentation changes.
Update both `AGENTS.md` and `README.md` in each commit. Use the staged diff
to keep agent guidance and user-facing documentation current. A claim commit,
which only adds the `**Claimed by:**` line, is the one exception.
Each PR also ticks its `tasks/` checklist items and fixes any plan lines it
makes out of date; a production change made outside a PR gets a documentation
PR that does the same.

Claude Code implements changes by default and Codex reviews them. If Claude
Code runs out of usage, you can hand the existing branch and PR to Codex.
Use the PR comment and task checklist to find the last pushed commit, check
results, and next step. The [shared workflow](AGENTS.md#working-with-another-agent)
explains how to transfer a claim, assign reviews by who wrote the changes, and
record a self-review when the other agent is unavailable. Run the
`claim-task` skill (`/claim-task` in Claude Code, `$claim-task` in Codex) to check for existing claims,
add the claim line, push the branch, and open the draft PR in one step. The
[PR workflow](AGENTS.md#commits-and-pull-requests) puts review after the draft
opens. Run
`cross-review` (`/cross-review` in Claude Code, `$cross-review` in Codex) to review the other agent's changes
and post the findings as one comment.
Review findings still open after the second round, other than blockers, become
[follow-up tasks](tasks/plan.md#review-follow-ups) instead of more rounds. Start every
branch from freshly fetched `main` and avoid stacked PRs. Use squash
merging with the Conventional Commit PR title; development commits remain
reviewable within the PR. Follow the boundaries in the task checklist.

## Benchmark the stock endpoint

From the repository root, run the synthetic benchmark with one local API worker.
The smoke run checks response correctness. The full run prints JSON lines with
latency, throughput, errors, and server peak memory on Windows and Linux.
If a workload reports errors, the runner skips the rest of that dataset and
source combination, continues with the other groups, and exits nonzero.

```sh
uv run --locked python scripts/benchmark_stocks.py --smoke
uv run --locked python scripts/benchmark_stocks.py
```

Use `--sizes`, `--clients`, `--requests`, and `--warmup` to narrow a run. See the
[benchmark plan](tasks/benchmark-plan.md) for the workload and interpretation.

## GitHub verification

Use the [PR template](.github/pull_request_template.md) to record what changed,
which checks ran, and any hosted verification still pending.
Filter PRs with **Data collector**, **Deployment**, or **Hosted check pending**.
Use Conventional Commits labels such as `feat`, `fix`, and `docs` to filter
by the type of change in the PR title.

The [Checks workflow](.github/workflows/checks.yml) runs locked installation,
Ruff, pytest, and a stock benchmark correctness smoke check on pushes and PRs.
It also builds and installs a wheel outside the checkout to verify the API
import and packaged sample data. The frontend job uses Node.js 24 and `npm ci`
before linting, checking types, building, and running the Chromium browser
test. Download the `pytest-results`
artifact from the workflow run for the JUnit report, including when tests fail.
On PRs it also validates the branch name and every commit in the PR base-to-head
range with Commitizen. The [PR title workflow](.github/workflows/pr-title.yml)
checks Conventional Commit titles.

[Dependabot](.github/dependabot.yml) opens weekly version-update PRs on Mondays
for the frontend npm packages, the uv-managed Python packages, and the GitHub
Actions pins. Minor and patch bumps come as one grouped PR per ecosystem; a
major bump gets its own PR. The commit prefix (`build(deps)`, `ci(deps)`) keeps
titles valid, and the branch check accepts `dependabot/<ecosystem>/...` names.
The [CodeQL workflow](.github/workflows/codeql.yml) scans Python and
TypeScript on pushes and PRs to `main` and every Monday. Results show under
Security > Code scanning and are advisory; nothing requires them to merge.
Both are free only while the repository is public. GitHub dependency review is
not used because it is not free on the Free plan. Turn on Dependabot alerts
and security updates, and set code scanning to Advanced (not Default setup),
under Settings > Code security; the files alone do not enable them.

The [Docker smoke workflow](.github/workflows/docker.yml) lints the Dockerfile
with Hadolint, builds the runtime image, and checks the API and frontend assets
on pushes and pull requests. It also measures performance and accessibility
against the local container. Download `lighthouse-results` for the three
Lighthouse reports. Scores are advisory while we establish a baseline.
If the container checks fail, look for the `docker-smoke-logs` artifact.

After a Hostless deploy, run the smoke checks over HTTPS:

```sh
uv run --locked python scripts/smoke_container.py --https-host stock-vision.hostless.app
```

Verify protected Vercel previews with the
[hosted preview steps](#review-a-hosted-preview). The **Hosted Render smoke**
workflow remains available for the legacy Render deployment.

To check the local commit range after fetching `origin/main`:

```sh
uv run --locked cz check --rev-range origin/main..HEAD
```

## Troubleshoot and prevent regressions

| Symptom | What to check |
| --- | --- |
| `vite` is not recognized | Run `npm --prefix frontend ci` from the repository root, then retry. If npm omits development dependencies, add `--include=dev`. |
| The page opens but stocks fail to load | Open [API health](http://127.0.0.1:8000/api/health). For source development, keep the API running in terminal 1 while Vite runs in terminal 2. For Docker, inspect the container output. |
| Port already in use | Stop the source API before running Docker on port 8000. To keep it running, publish Docker with `-p 127.0.0.1:8080:8000`, open port 8080, and pass `--port 8080` to the smoke script. Playwright needs ports 8000 and 4173 free. |
| Docker fails to build or start | Use `docker info` to check the engine. Inspect the failing build step or run `docker logs stock-vision-sample` while the container exists. If it exited, use the output from the Docker terminal. |

1. Save the failing command, expected result, and output. In Actions, open the
   failing step and download any pytest report, browser trace, or Docker log
   artifact from that run.
2. Reproduce the failure at the smallest relevant boundary: API, browser, or
   packaged image. Record setup or runner failures separately from code failures.
3. Add a focused regression check where coverage is missing. Confirm it fails
   before the fix and passes after it. Extend CI only where coverage is missing.
4. Rerun the applicable checks and inspect Actions for the latest PR commit.

## Keep plans and checklists current

Plans and checklists live in [tasks/](tasks/), with long plans and their
review history in `tasks/plans/`. A change that is not a PR still counts:
hosted setup, a deploy, a collector switch, a branch cleanup, or an owner
acceptance. After one, open a small docs-only PR that logs it in the
[production deployment history](#production-deployment-history) and updates
the matching checklist and plan, or add the edits to the next open PR for that
task. The work is not finished until that PR is merged. A weekly audit (Mondays,
8:35 AM ET) checks `tasks/` and the deployment history against merged PRs and
opens a docs-only PR only when something is stale. [AGENTS.md](AGENTS.md#keeping-plans-and-checklists-current)
has the full rule and the table of where each fact lives.

The December 13 [improvements plan](tasks/plans/improvements/plan.md) lists the
approved, parked, and denied improvement ideas with their order and cost notes;
its [checklist](tasks/todo.md#task-approved-improvements) tracks each item.

## Repository agent guidance

Codex and Claude Code share one set of rules. [AGENTS.md](AGENTS.md) is the
source of truth, and [CLAUDE.md](CLAUDE.md) only imports it. Skills live in
`.agents/skills/`, which Codex scans; `.claude/skills/` holds symlinks to the
same folders for Claude Code. Reviewer agents are defined once in
`.codex/agents/` and copied to `.claude/agents/` with
`uv run --locked python scripts/sync_claude_agents.py`. The tests fail if the
symlinks or reviewer copies drift, or if a reviewer is missing from the
routing tables. The `stock-vision-test-gap-reviewer` checks
that each fix or new behavior has a test that would catch it, including a
regression test shown failing before the fix. The read-only
`stock-vision-security-reviewer`, adapted from the MIT-licensed VoltAgent
`security-auditor`, checks changes for leaked secrets, provider credential
handling, public/private exposure, hosted configuration, workflow permissions,
and dependency risk, and labels each finding blocker, should-fix, or nit.
In Claude Code, ask for a reviewer by name, such as "use the
stock-vision-security-reviewer on this diff", or run `/agents` to list them.
In Codex, name the reviewer in the request.

Both agents run the same hooks: Claude Code from `.claude/settings.json`
and Codex from `.codex/hooks.json`, which it loads once you trust the project.
Before an edit, `scripts/agent_hooks.py guard` refuses changes to generated
reviewers, `uv.lock`, `frontend/package-lock.json`, `.env` files,
`.stock-vision-private/`, and vendored Archify sources, and says which command
to use instead. After an edit, `scripts/agent_hooks.py tidy` applies Ruff to
Python files and ESLint to frontend files, and reports anything they cannot fix.
It reports unused imports and variables rather than deleting them, because the
next edit often uses them. Pre-commit and CI still enforce the same checks.

Before a shell command, `scripts/agent_hooks.py hosted` refuses one that would
write to the hosted Supabase project or change Vercel production, such as
`supabase db push`, `supabase migration list --remote`, or `vercel --prod`. A
preview against a loopback database URL is allowed. When you approve a hosted
write, the agent reruns that one write by itself, ending its line with
`# hosted-write-approved`.
The hook catches mistakes; it does not see MCP connector tools, `bash -c`
strings, or scripts. In Codex, open `/hooks` once after this changes and trust
the new hook, or Codex skips it.

[AGENTS.md](AGENTS.md) routes tasks to the checked-in skills and instructions in
`.agents/`; matching guidance can be read directly from those repository-relative
links without personal global copies. Use only the files relevant to the task.
See the [review routing](AGENTS.md#review-routing) and
[collector handoff](tasks/provider-experiments.md#hand-off-a-collector-review)
for when Codex or Claude Code invokes the offline collector reviewer during a PR review.

The [toolkit inventory](.agents/toolkit.md) records source snapshots, licenses,
adaptations, prerequisites, and verification limits. Updates are deliberate:
compare against a named source snapshot, preserve local edits and required support
files, review license/dependency changes, validate references and skill metadata,
then submit focused commits through the normal PR workflow. No automatic sync.

The repository lists three shared MCP servers: Context7 for library documentation,
Vercel for deployments, runtime logs, and errors, and Playwright for opening the app
in a browser, clicking through it, and taking screenshots while working on the UI.
Playwright runs locally through `npx` at a pinned version with an isolated browser
profile (nothing is saved between sessions) and writes screenshots to the ignored
`dist/playwright-mcp` folder; it uses your installed Chrome or downloads a browser
the first time. It needs Node.js 20 or newer. It started with plain `npx` on native Windows in both Codex and Claude Code; if `npx` ever
fails to start there, register a personal override that wraps it in `cmd /c`; see the
[UI tooling plan](tasks/plans/ui-tooling/plan.md#1-playwright-mcp). Claude Code reads them from
`.mcp.json` and asks you to approve them the first time. Codex reads
`.codex/config.toml` once you trust the project. Vercel needs a one-time sign-in:
run `/mcp` in Claude Code or `codex mcp login vercel`. Context7 works without a
key at lower rate limits. The tooling tests fail if the two lists differ in name, address, command, or arguments,
or if a local server stops pinning its package version.

Guidance does not install or authenticate external tools. If Context7 is
unavailable, use official documentation and disclose the fallback.
Web guidance uses bundled references first; its optional networked CLI is not
installed by this repository. Verify skill availability in a fresh Codex or Claude Code session
separately from file/link validation.
