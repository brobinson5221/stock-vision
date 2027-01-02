# Agent instructions

This file is the shared rulebook for every coding agent in this repository.
Codex reads it directly, and Claude Code reads it through `CLAUDE.md`, which
only imports `@AGENTS.md`. Put new rules here, not in `CLAUDE.md`.

## Code Review Rules

Codex's GitHub review follows this section. Report only what a normal,
documented run hits, as in step 6 of
[Working with another agent](#working-with-another-agent). Leave lint,
formatting, and commit style to CI.

### Public and private boundary

- Flag real prices, owner ids, passwords, connection strings, Supabase or
  Hostless identifiers, or ticker lists that reach Git, built files,
  logs, or error text. Safe path: synthetic values and private settings; a recorded rollback points at the private input instead of naming symbols.

### Stale and superseded responses

- Flag a load that can overwrite newer data, or report an old failure after a
  newer success. Safe path: an abort signal or a newest-request id.
- Flag a freshness label that stops aging while the store is unreachable.
- Flag a big-board state that shows an old price without greying it and saying so.
- Flag a period label that claims more sessions than the stored prices cover.

### View and filter state

- Flag a style change in `styles.css` that drops text below WCAG AA contrast or
  shows a gain or loss by colour alone. The header text must be true of both builds. The page is dark by default with a light theme:
  give a new colour a variable with a value for both, including in `private.css`.
- Flag a layout that scrolls the whole page sideways at any width from 320px, or a sized mark
  (such as a movers tile) whose size stops matching its value when it wraps.
- Flag a multi-stock chart whose lines are told apart by colour alone, or do not start on the same session.
- Flag a compact-rows style that shrinks a row's button below 24px or hides a cell's text.
- Flag a filter that applies while the closed "Filters" button does not count it.
- Flag a warning about stale, failed or missing data, or a due reminder, that shows only inside a
  closed panel or another menu section.
- Flag two "Group" choices that can show the same label.
- Flag a stock page that shows another session's line under "Today", or loses the table's view or
  keyboard focus on the way back.
- Flag a company description shown without its Wikipedia link and licence, or under another stock.
- Flag stored headlines that show under another stock, a link that is not `https`, or a news fetch
  that can replace the stored table with a partial or empty one. The same for stored SEC filings,
  which link only to `https://www.sec.gov/`; nothing may send the SEC an automated request.
- Flag a "usually beats or misses" verdict from under three quarters, or words that predict the next report.
- Flag an insider total or entry that counts an award, gift, exercise or tax withholding as a buy or sale,
  drops one of two identical lines in a filing, or counts an amendment's repeated line again.
- Flag a compare view that tells the two picks apart by colour alone, or stays empty when it is
  opened before its stocks load, or words that advise for or against a stock.
- Flag a private change that compares a price with a sweep from the wrong session.
- Flag a storage estimate that projects growth past the kept 90 days, or a size anyone but the owner reads.
- Flag a change that lets a reload within 30 minutes replace the "Since last visit" comparison.
- Flag a watchlist target price that is sent anywhere: targets stay in the browser.
- Flag a saved browser setting written from a tab's own copy instead of through `useStored`,
  or one kept for a ticker another tab has removed (the decision journal and research answers outlive the watchlist), and an edit that drops keyboard focus with its row or table, whether Enter, Tab, or Shift+Tab saved it.
- Flag a pasted ticker, including a BRK-B or BRK/B class spelling, that is dropped without being added or named.
- Flag a browser-kept copy of names, sectors, market cap, or P/E that stays after sign-out or hides a newer
  publish.
- Flag a CSV export that drops the view's filters, sort, or a text column it shows, or writes text a
  spreadsheet would run, or saves the shortened market cap shown on screen. Known gaps are in the task checklist, not new findings.
- Flag a price line drawn under "Today" from another session than the shown prices.
- Flag a "Past hour" move shown without both compared times, or measured against an old price.
- Flag a first half-hour breakout judged from an old price or a range with fewer than five prices.
- Flag a "Steady climbers" row whose collected prices jumped, dipped or stopped short of the shown price.
- Flag a new high or low measured against price lines from another snapshot, or described as official.
- Flag a saved column layout that can hide a column or move Symbol from first,
  and pinned columns that leave no room to scroll to the rest.
- Flag a view switch or an applied saved filter that keeps the page offset, a sort or hidden range filter
  the new view cannot show, or old rows under new headings.
- Flag a company size button that reads as pressed while the market cap range differs from its label.
- Flag a market cap shown or typed only as a long number: the page shows T, B, M and its
  filters take `500B`, expanded in the browser so sorting and CSV keep plain numbers.
- Flag a browsing change in `browse.ts` without a case in
  `tests/fixtures/browse_cases.json`.

- Flag a sign-in kept past the tab without the owner's tick, stored before the
  code is verified, or surviving sign-out or its 7 days.
- Flag a moving average taken over fewer sessions than its name says, or over sessions with one skipped.

- Flag a "My score" ranking that scores a missing or non-positive P/E or market cap instead of listing the
  stock as not ranked.
- Flag a volume write that can fail or delay the price publish, or a page that shows
  one sweep's volume beside another's prices.

- Flag a likeness figure in `alike.ts` that counts a move across a split, a missing session, or a session that has not closed.
- Flag a figure compared across stored days that a stock split can distort without restating it or
  showing nothing (`features/private/peak.ts` does both).

- Dollar, signed-percent and gain/loss formats live in `features/screener/format.ts`,
  and a view loads stored closes with `useViewCloses`. Flag a new copy.

### Shell-command hooks

- In `scripts/agent_hooks.py`, check launcher forms such as
  `npm --prefix frontend exec --` and `npx package@version`, option values that
  come before the command, and chained commands. Each handled form needs a case
  in `tests/test_agent_hooks.py`.

### Collector and storage

- Flag a database trigger on snapshots that can fail or slow a publish.
- Flag a storage or heartbeat call that can delay or stop a sweep, publishing a
  sweep that did not pass, and exception text that can carry a URL or secret.
- Flag reference SQL that lets an older file overwrite newer rows.
- Flag a past-close load that can write after a refused or thin answer, change a loaded session, or
  print a ticker or price.
- Flag an earnings load that can store part of its window, or a date shown as confirmed.
- Flag a split load that can replace the stored list after an answer it could not read in full, or a
  recap that restates a price for a split not between its two days.
- Flag a dividend load that can replace the stored list after an answer it could not read in full, or a
  buy-by day on or after the ex-date.
- Flag a fundamentals load that can replace the stored table with a partial or
  empty fetch, or that prints a key, connection string, or ticker.
- Flag a new fundamentals field that the publish function does not check, or
  that stops an older collector's payload from being stored, and a new saved
  figure without a new version in `companyCache.ts`.
- Finnhub jobs ask through `get_json` and run by hand through `command`, both in
  `publish_fundamentals.py`. Flag a new copy of either.
- The collector starts each after-close job with `run_fetch`, and Alpaca jobs page with
  `read_pages` in `publish_splits.py`. Flag a new copy of either.
- Flag a data-quality record that carries a ticker or price instead of counts,
  a change that lets a zero or unusable close in any completed bar go uncounted, or a `close_checked`
  that can be true without the final minute's bars.
- Flag a weekend recap that compares anything but the week's last stored sweep with
  the last one stored before the week.
- Flag a monthly recap that calls a month full unless it runs from the previous
  month's final close to this month's, with every trading day stored.
- Flag a provider request that sends a class-share ticker to Public with a hyphen.
- Flag a price check that can delay a sweep, or that logs a key, ticker, or price.
- Flag an extra ticker (`STOCK_VISION_EXTRA_SYMBOLS`) that can fail or stop a sweep, counts toward
  coverage or data quality, is logged by name, or lands in an index-wide figure on the page.

- Flag report or email code that can log the Resend key, the recipient address,
  or exception text, or that can delay the next session or its first sweep.

## Always

- Read `README.md`, `pyproject.toml`, and `.github/workflows/` before making changes.
- Keep real prices, owner ids, passwords, connection strings, Supabase or Hostless
  identifiers, and ticker lists out of Git, logs, and built files. Private storage
  holds real prices, so a hosted check reports only counts and times. It keeps 90 days of
  sweeps, so a query over `private_prices.snapshot` bounds the sessions it reads.
- Hosted writes (Supabase writes, Vercel production deploys, promotions, and
  rollbacks) need Ben's approval. After approval, run that one write by itself,
  ending its line with `# hosted-write-approved`; never add it without his approval.
  The hook does not see MCP connector tools, `bash -c` strings, or scripts, so the
  rule still applies there. Claude Code's permission rules also ask before the
  project Vercel server's deploy, promote, rollback, alias, and environment
  variable tools, and before `gh pr merge`.
- The public demo was removed from the repository. Its Hostless web app was
  deleted on December 24, 2026. Resuming the suspended Render service needs Ben's approval.
- An open `S&P 500 change:` issue means a pin, the Hostless changes setting, and
  the names are due before each effective date in the notice. Draft the pin only from the private list, never in CI.
  Close a test alert at once, so an open one is always real. A missing alert is
  not proof of no change: the PC check can be offline, so read its log if in doubt.
  After the session, confirm the opening record's list checksum and the names check, and record both.
- A Hostless setting change redeploys the collector, so ask for it before 9:20 AM
  or after 4 PM ET.
- Never hand-edit generated reviewers, lockfiles, `.env` files, or private
  collector output.
- Work on a `<agent>/<type>/<lowercase-kebab-description>` branch from fresh
  `origin/main`, with `<agent>` `claude` or `codex`. Use Conventional Commits.
  Preserve unrelated user edits.
- Update `AGENTS.md` or `README.md` in the same commit when it changes what they
  say, and tick the `tasks/` checklist items the change completes.
- Open PRs as drafts. Leave merging to Ben.

## Read before you start

Open each file that matches the task, before doing that work. These files are part
of this file. State a rule in one place and link to it.

| Before you | Read |
| --- | --- |
| Change or review the API, `frontend/`, or a deployed page | [Screener rules](.agents/instructions/screener.instructions.md) |
| Change or review the collector, private storage, `supabase/`, or their runbooks | [Collector rules](.agents/instructions/private-collector.instructions.md) |
| Claim a task, review a PR, or hand work over | [Collaboration](.agents/instructions/collaboration.instructions.md) |
| Branch, commit, or open or update a PR | [Pull requests](.agents/instructions/pull-requests.instructions.md) |
| Touch `tasks/`, or finish a deploy, migration, setting change, or acceptance | [Plans and records](.agents/instructions/records.instructions.md) |
| Fix a bug, add behavior, or change dependencies, tests, lint, or CI | [Tooling and validation](.agents/instructions/tooling-and-validation.instructions.md) |
| Change skills, reviewers, hooks, MCP servers, or instructions | [Agent setup](.agents/instructions/agent-setup.instructions.md) |
| Need a skill or an instruction file for a kind of work | [Guidance index](.agents/instructions/guidance-index.instructions.md) |

## Validation

Run `./scripts/setup.sh` once. Before submitting changes:

```sh
uv run --locked ruff check .
uv run --locked ruff format --check .
uv run --locked ty check
uv run --locked zizmor --offline .github
uv run --locked pytest tests
uv run --locked pre-commit run --all-files
```

Report what ran and what could not be checked.

## Working with another agent

The [seven steps](.agents/instructions/collaboration.instructions.md) cover
claiming, review, and handoff. Claim a task before working on it. Only a blocker
holds up a merge: a bug that a normal, documented run hits, such as wrong or stale
results, lost data, a security hole, or broken tests or CI.

## Keeping plans and checklists current

A fact has one home; link to it instead of copying it. See
[plans and records](.agents/instructions/records.instructions.md).

## Commits and pull requests

See [pull requests](.agents/instructions/pull-requests.instructions.md).

## Review routing

During a review in Codex or Claude Code, invoke the matching project reviewer by
name. Choose by the changed behavior and the evidence needed. Use the collector
reviewer for collector, scheduling, and log-checker changes. Add another reviewer
only for a distinct verification question. Unrelated changes use regular review.
Invocation happens during the agent's review. Evidence to supply
is listed in [collaboration](.agents/instructions/collaboration.instructions.md#evidence-for-each-reviewer).

| Changed behavior | Reviewer |
| --- | --- |
| Collector scheduling, execution, or session logs | `stock-vision-collector-reviewer` |
| Ticker universes, bar freshness, or price completeness | `stock-vision-market-data-reviewer` |
| Durable snapshot writes, retention, or recovery | `stock-vision-data-engineering-reviewer` |
| Public/private routing, source boundaries, or authentication | `stock-vision-architecture-reviewer` |
| Screener keyboard, focus, labels, or announcements | `stock-vision-accessibility-reviewer` |
| Setup, deployment, or recovery runbooks | `stock-vision-documentation-reviewer` |
| A fix or new behavior and the tests that cover it | `stock-vision-test-gap-reviewer` |
| Secrets, credentials, auth, hosted configuration, workflows, or dependencies | `stock-vision-security-reviewer` |

## Current documentation

Use Context7 MCP for library, framework, SDK, API, CLI, and cloud-service
documentation, including setup, syntax, configuration, and library-specific bugs.
Prefer Context7 over web search even for familiar APIs. Follow its
[workflow](.agents/instructions/context7.instructions.md).

Use Graphify MCP for questions about this repository's own code, under the
[agent setup rules](.agents/instructions/agent-setup.instructions.md#project-mcp-servers).
