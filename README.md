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
bar timestamp, and a stale label when a published snapshot has expired. The
private page starts its warning with "Data is stale." when prices are older than
the NYSE session calendar expects. A sweep's price requests overlap, at a fixed
rate, to stay inside five minutes. Its market cap and P/E come from Finnhub,
loaded by the hosted collector after each trading day's close (first on December 16); follow the
[fundamentals runbook](tasks/provider-experiments.md#load-market-cap-and-pe-from-finnhub).
See the
[pilot runbook](tasks/provider-experiments.md) to fetch real one-minute bars
locally with the Public Python SDK and Windows Credential Manager. The
[pilot checklist](tasks/intraday-pilot-todo.md) tracks the 500-stock SDK trial
and full-session verification before private screener integration. The
[local session runner](tasks/provider-experiments.md#run-one-trading-session)
records aggregate results every five minutes against a fixed cutoff for each
sweep, even when the collector starts in the following minute.
Use `--single-sweep` to verify one live sweep with the same aggregate metrics.
It waits automatically for a completed minute during the session.
A full session also logs one aggregate
[data-quality record](tasks/provider-experiments.md#read-the-daily-data-quality-record)
that flags missing tickers, unusable prices, and large jumps, with one extra fetch after the close for the last five minutes; `close_checked` says whether it reached the final minute.
The collector asks Public for class shares with a period and stores the manifest's hyphen form.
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
[intraday pilot checklist](tasks/intraday-pilot-todo.md). The public build
serves the bundled sample data.
The [collector runbook](tasks/provider-experiments.md#record-hosted-collector-evidence)
records the first recurring session and its post-close billing.
Passing `@sp500` sweeps can also be saved to an owner-only Supabase schema
once its private setting exists; see
[private storage](tasks/provider-experiments.md#publish-sp-500-sweeps-to-private-storage).
Set `STOCK_VISION_REPORT_RESEND_KEY` and `STOCK_VISION_REPORT_EMAIL` privately to get an email after the week's last
close with how many sweeps were stored each day, counts only ([plan](tasks/plans/weekly-report/plan.md)). The email
address must be your Resend account's own, and the `sweep_counts` migration must be applied first (the hosted
project has it since December 14). A sweep reaches private
storage about three minutes after its bar closes (four to five before December 17); the first real one did on December 14, when 76 of 77 sweeps were stored
and the private page's stale label was checked. Changing a
Hostless setting redeploys the collector, so do it before 9:20 AM or after 4 PM ET on a trading day.
A daily task on the owner's PC checks S&P's announcements page and has GitHub open an issue for each new
S&P 500 change ([runbook](tasks/provider-experiments.md#watch-for-sp-500-changes), set up December 17, 2026). It is best effort: read every
effective date in the notice, including additions that start the same day.
`scripts/load_reference.py` writes the SQL that gives the private page its company names and sectors; run it
at setup and before each S&P 500 change ([runbook](tasks/provider-experiments.md#load-company-names-and-sectors)).
Running an older file again leaves newer rows alone, and the secret scan blocks a committed one.
The December 21 names were loaded December 17 and
checked against that day's stored prices ([record](tasks/deployment-history.md)).
Set `STOCK_VISION_HEARTBEAT_URL` to a private Healthchecks.io ping URL and the collector pings it after each passing sweep (and while the market is closed on a weekday); see the
[heartbeat alert runbook](tasks/provider-experiments.md#set-up-the-collector-heartbeat-alert).
The public demo never reads it; the separate
[private screener page](tasks/provider-experiments.md#deploy-the-private-screener-page)
does, after the owner signs in with a password and a TOTP code. Closing the tab
signs out, unless "Keep me signed in on this device for 7 days" is ticked with the
code; then that browser opens without either until the 7 days end or the owner
signs out. Only the page enforces the 7 days, so tick it on your own computer only. The page keeps a
watchlist of up to 200 tickers in the browser only; use Watch on a row, then "My watchlist" (switching views returns to page one). In that view, type a group name on a row and
use "Group" to show one group; group names stay in the browser too, and removing a stock drops its group.
Extra spaces in a group name are dropped, and a name that matches a built-in choice is listed with "(your group)".
When results shrink under a later page, the table loads the last page that has rows.
Pressing Enter, Tab, or Shift+Tab on a row that leaves the shown group moves focus back to "My watchlist",
as does tabbing from that edit to anything else in the table.
The "Light theme" button in the header switches from the dark look, and the browser remembers it.
Open "Columns" above the table to move columns or pin up to two beside Symbol; a pin holds only
while it fits, and pins are off on a phone-width screen. The browser remembers the layout for the standard table and each change screen,
and the CSV export follows it.
Market cap shows in short form, such as $4.91T or $504.07B; sorting, filters, and CSV use the full number.
"Saved filters" keeps the current search, sector, ranges, and sort under a name, up to 20, in this
browser. Applying one on a change screen drops the market cap and P/E ranges.
"Export CSV" saves every row of the current view with its filters and sort (up to 2,000), with raw
numbers, each row's bar time when there is one, and group names in "My watchlist". The private page's file holds real prices, so keep
it on your own machine.
Both builds have a "Compare" view: pick two stocks to see their facts and rankings side by side, and see them on a market map of market cap against P/E, on a
chart of how P/E is spread, and against their sector's median. It uses only the rows already loaded, and the picks
are not saved.
The private page's "Gaps" view lists the stocks that opened 2% or more above or below the previous session's
last close, using the first and last collected prices. It needs `private_change_baselines` too, and shows no
table when the previous session stopped early, today's first sweep is missing, or a day was skipped. A stock
split shows as a large gap.
Above the movers tiles, the private "All stocks" view shows one block per S&P 500 sector with the median
stock's change since the previous session's last close; pressing one sets the Sector filter. It hides under the
same conditions as "Gaps".
The private table also draws each stock's collected prices as two lines, today and the last five stored
sessions, with the percent change from the first price; the public demo does not.
The public demo has the same watchlist over its fictional sample, also in the browser only; its build never includes
Supabase, sign-in, or private-only text (`check:public-bundle` enforces this).
The public demo also has "Today's movers" and "Since last close" mockups; the owner approved the look on December 12. Their
comparison prices are made up in the browser. The private page has both views with real stored sweeps:
"today" starts from the first collected price (about 9:35 AM ET) and "last close" is the previous session's
last collected price, so neither is the official figure, and a stock split shows as a false move until the
comparison passes it. They need the `private_change_baselines` view
([runbook](tasks/provider-experiments.md#add-the-change-views)). Switching views
clears the table until the new rows load. The two change views show only the price range filter and put
the change next to the symbol in green or red with its sign. The screener looks like a market board
(picked by the owner on December 16): navy, condensed type, and a dense table. On "All stocks" the public
demo shows the seven biggest made-up moves as tiles above it (sized by the move on a wide screen, equal and wrapped on narrow ones); the private page shows the same tiles
from today's first collected prices. The sector and range filters sit behind "Filters", which counts the ones in use. Both
builds share the page header, which says only what both builds do, and one stylesheet,
`frontend/src/styles.css`, so a look change reaches the private page too.
Its other saved screens are in an [approved proposal](tasks/private-screens-proposal.md). CI checks that schema against a disposable
PostgreSQL 17 server whose image is pinned by digest; locally, set `STOCK_VISION_TEST_DATABASE_URL` to an
administrator URL for a throwaway server to run those tests, or they skip.
The tests apply the migration as a non-superuser, as hosted Supabase does.
`scripts/writer_password.py` reads the writer's password at a hidden prompt and
prints only SQL that holds its SCRAM verifier, and the database refuses snapshots dated in the future.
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
The December 21 rebalance took effect at that
session's open ([record](tasks/deployment-history.md)).
The [604-symbol trial plan](tasks/intraday-pilot-plan.md#604-symbol-trial-plan)
describes the larger-universe capacity test. The December 11 step 0 projection
put 604-symbol sweeps over the five-minute deadline, so the hosted trial day
is skipped.

Stock Vision is for its owner's own use, so the public demos have been off since December 21, 2026
([record](tasks/deployment-history.md)): the Hostless web app is paused, the Render service is suspended, and the
public Vercel project asks for the owner's Vercel login. The repository stays public, and the private page and the
collector are unaffected.

`frontend/vercel.json` still forwards `/api/*` to Hostless, so a `stock-vision` Vercel preview cannot load stocks
while that app is paused. Check a change locally with the [sample API](#run-the-sample-api) or
[Docker](#run-with-docker). To host the demo again, the owner resumes the Hostless app first.

See the [production deployment history](tasks/deployment-history.md) for live revisions, smoke results, and rollback targets.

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

The [agent toolkit](.agents/toolkit.md) includes project copies of
skills for interactive browser debugging, Dependabot, refactor
planning, and repairing references after file moves. It also has Supabase's two
agent skills for Supabase and Postgres work.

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

CI also fails on a Python type error from [ty](https://github.com/astral-sh/ty),
which checks for Linux so every machine reports the same errors:

```sh
uv run --locked ty check
uv run --locked zizmor --offline .github
```

Test coverage of `src/` and `scripts/` is advisory and never blocks a change:

```sh
uv run --locked pytest tests --cov
```

Both are set up in `pyproject.toml`.

Markdown is linted by
[markdownlint-cli2](https://github.com/DavidAnson/markdownlint-cli2) (free, MIT)
as a pre-commit hook and in the Checks job. Its first run downloads the pinned
version, and it never edits files.
[.markdownlint-cli2.jsonc](.markdownlint-cli2.jsonc) lists the disabled rules
and the skipped copied skills. To check every file:

```sh
uv run --locked pre-commit run markdownlint-cli2 --all-files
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
open. Enter USD amounts as plain numbers; market cap also takes K, M, B, or T, such as `400M` or `1.5T`.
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
neither deployed build contains it. Its watchlist is saved apart from your
real one. Movers and since-last-close are still sample-data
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

Screen behaviour is tested against the private page in
`frontend/tests/private.spec.ts`; the public copies go when the
[demo is removed](tasks/plans/remove-demo/plan.md).

Stop the development servers before running the browser test. On Linux, add
`--with-deps` to the install command if Chromium's system libraries are missing.

```sh
npm --prefix frontend exec -- playwright install chromium
npm --prefix frontend run test:e2e
```

`check:public-bundle` fails if the public build contains Supabase code, sign-in code, or any other private-only text listed in `frontend/scripts/check-public-bundle.mjs`.
`vite.config.ts` loads the private build's checks from
`frontend/private-site/policy.ts`, so the Docker image copies that file as well.
Both Vercel projects build only from `main`; branch pushes make no
preview, which saves the Hobby deployment limit. Vercel reads this from the
pushed branch, so merge `main` into older branches to stop their previews.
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
import and packaged sample data. The same job lists type errors and adds a
coverage table to the run summary; neither one fails the run, and the coverage
step stops after three minutes. The frontend job uses Node.js 24 and `npm ci`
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
not used because it is not free on the Free plan. [zizmor](https://docs.zizmor.sh/) checks the
workflows for security mistakes in the Checks job, and Dependabot waits seven days after a release before it
proposes a version update. Turn on Dependabot alerts
and security updates, and set code scanning to Advanced (not Default setup),
under Settings > Code security; the files alone do not enable them.

The [Docker smoke workflow](.github/workflows/docker.yml) lints the Dockerfile
with Hadolint, builds the runtime image, and checks the API and frontend assets
on pushes and pull requests. It also measures performance and accessibility
against the local container. Download `lighthouse-results` for the three
Lighthouse reports. Scores are advisory while we establish a baseline.
If the container checks fail, look for the `docker-smoke-logs` artifact.

If the owner hosts the demo again, run the smoke checks over HTTPS after a Hostless deploy:

```sh
uv run --locked python scripts/smoke_container.py --https-host stock-vision.hostless.app
```

See [hosted previews](#review-a-hosted-preview) for what is hosted now.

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

A test must not depend on today's date or on the real S&P 500 change pins, which take
effect on their own dates. Give it a fixed clock or day and its own pins, and read
constants such as `SP500_SOURCE_DATE` from the module instead of copying them.

## Keep plans and checklists current

Plans and checklists live in [tasks/](tasks/), with long plans and their
review history in `tasks/plans/`. A change that is not a PR still counts:
hosted setup, a deploy, a collector switch, a branch cleanup, or an owner
acceptance. After one, open a small docs-only PR that logs it in the
[production deployment history](tasks/deployment-history.md) and updates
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
source of truth, and [CLAUDE.md](CLAUDE.md) only imports it. Its `Code Review
Rules` section tells Codex's GitHub review what to flag, and the area rules for
the [screener](.agents/instructions/screener.instructions.md) and the
[collector](.agents/instructions/private-collector.instructions.md) sit in linked
files so that `AGENTS.md` stays under Codex's 32 KiB default limit. `AGENTS.md`
itself holds only what every session needs; its "Read before you start" table
links the rest, which agents open when the task calls for it. Each rule is
stated in one place. Skills live in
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
and `.stock-vision-private/`, and says which command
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
strings, or scripts. Claude Code's project settings therefore also ask before
the project Vercel server's deploy, promote, rollback, alias, and environment
variable tools and before `gh pr merge`, and deny reading the root `.env` files
with its file tools. These rules do not cover claude.ai connectors, `gh api`, or
a shell command that reads `.env`. In Codex, open `/hooks` once after this changes and trust
the new hook, or Codex skips it.

Claude Code's project settings also declare OpenAI's
[Codex plugin](https://github.com/openai/codex-plugin-cc) (Apache-2.0, pinned to `v1.0.6`), so Claude can
ask Codex for a review. It needs Node.js 18.18 or later on `PATH` and the Codex CLI signed in, and reviews
use your ChatGPT usage. If `/codex:review` is missing, run `/plugin install codex@openai-codex` and then
`/reload-plugins`. The pinned release shares one Codex process per checkout and stops it when any Claude
Code session there ends, so don't close another session in the same folder while a review runs.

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
