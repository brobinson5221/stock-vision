# Stock Vision task checklist

Status: PRs #7–9 have merged, including toolkit, table, CI, and browser coverage.
Task 9 merged in PR #10, and search and sector filtering merged in PR #11.
Financial ranges merged in PR #12, sorting in PR #13, and Docker packaging
in PR #14. Docker CI and the final runbook are implemented in PR #15.
All 25 tasks are implemented. Fresh-session toolkit discovery remains unverified.

Baseline checks (from repository root): `uv run --locked ruff check .`,
`uv run --locked ruff format --check .`, `uv run --locked pre-commit run --all-files`.
Commands for tools introduced below become executable contracts in their tasks.
Every task includes its coherent implementation and tests in the same commit;
messages below are intent examples and must be regenerated from staged diffs.
File lists are estimates; split work further before exceeding about five files.

## Task 1: Establish project identity

**Description:** Rename template metadata and lock it without changing the Python pin.

**Acceptance criteria:**
- [x] Project name is stock-vision
- [x] locked install succeeds.

**Verification:**
- [x] uv sync --locked; baseline checks.

Completed task 1: renamed metadata and refreshed the lockfile; Python 3.15 is
unchanged. Locked sync and baseline checks passed. At this task's revision, Ruff
found no Python source and pre-commit skipped its Python hooks.

**Dependencies:** None

**Files likely touched:** `pyproject.toml`, `uv.lock`.

**Estimated scope:** Medium (3-5 files maximum; task 1 is small).

**Commit intent:** `chore: initialize stock vision metadata`.

## Task 2: Validate contribution conventions

**Description:** Add CI validation for branch names, all PR commit messages, and existing hooks.

**Acceptance criteria:**
- [x] Valid examples pass and invalid examples fail
- [x] PR base-to-head range is checked
- [x] existing lint/title jobs remain.

**Verification:**
- [x] Run branch validator self-check; exercise Commitizen with valid and invalid messages; inspect Actions.

Two unittest cases cover 16 valid/invalid branch inputs. Commitizen accepted
valid messages and rejected an invalid message. GitHub push and PR checks passed
with branch validation, full PR commit-range validation, and existing hooks.

**Dependencies:** 1

**Files likely touched:** `.github/workflows/checks.yml`, `scripts/check_branch.py`, `tests/test_branch.py`, `.pre-commit-config.yaml`.

**Estimated scope:** Medium (3-5 files maximum; task 1 is small).

**Commit intent:** `ci: validate branch and commit conventions`.

## Task 3: Document the contribution loop

**Description:** Replace template setup instructions with the actual project workflow.

**Acceptance criteria:**
- [x] README covers uv, hooks, commit boundaries and serial PRs
- [x] AGENTS reflects current scope.

**Verification:**
- [x] Follow setup instructions; baseline checks; verify latest Actions.

**Dependencies:** 2

**Files likely touched:** `README.md`, `AGENTS.md`.

**Estimated scope:** Medium (3-5 files maximum; task 1 is small).

**Commit intent:** `docs: describe sequential contribution workflow`.

## Checkpoint: after task 3

- [x] All currently applicable tests, lint and builds pass; no checks bypassed.
- [x] Review diff and verify the capability introduced above manually.
- [x] Open/update the single scoped PR, verify latest CI, and wait for user review and merge before the next PR.

Locked setup, hook installation, Ruff, unittest, pre-commit, and Commitizen checks
passed locally and in GitHub Actions. Scoped self-review found no blockers.
There is no application build yet. Continue with task 4 only after PR #2 merges.

## Task 4: Establish the installable Python package

**Description:** Configure the root project to install `src/stock_vision` with a build backend, FastAPI runtime dependencies, and pytest tooling.

**Acceptance criteria:**
- [x] Locked install imports `stock_vision` without path overrides.
- [x] Wheel builds and imports in a clean environment outside the checkout.

**Verification:**
- [x] uv sync --locked; uv build; clean-environment wheel import check; baseline checks.

Packaging smoke test first failed with ModuleNotFoundError, then passed after
adding the src package and uv_build backend. All three pytest tests and both
legacy unittest cases pass. The wheel installed in a temporary Python 3.15
environment outside the checkout; isolated Python imported stock_vision from
that environment's site-packages, along with FastAPI and Uvicorn. Temporary
environment removed. CI now runs pytest so the packaging test is included.

**Dependencies:** 3

**Files likely touched:** `pyproject.toml`, `uv.lock`, `src/stock_vision/__init__.py`, `tests/integration/test_installed_package.py`.

**Estimated scope:** Medium (3-5 files maximum; task 1 is small).

**Commit intent:** `build: establish installable src package`.

## Task 4a: Define the sample-data boundary

**Description:** Add stock and paginated-query schemas plus a source function loading validated package data independently of HTTP.

**Acceptance criteria:**

- [x] Stock fields, nullable metrics, USD units and sample provenance have explicit contracts.
- [x] Sample data loads from the installed wheel without relying on the working directory.
- [x] Page inputs enforce default 50, maximum 100, positive limit, and nonnegative offset.

**Verification:**

- [x] Unit schema/source tests and wheel package-data check pass.

Twenty-four tests pass, including invalid and nonfinite metrics, null values,
immutable records, malformed resource data, and page bounds. The rebuilt wheel
loads all six synthetic rows in isolated Python outside the checkout. Temporary
verification environment removed; no HTTP handlers introduced.

**Dependencies:** 4

**Files likely touched:** `src/stock_vision/stocks/__init__.py`, `src/stock_vision/stocks/schemas.py`, `src/stock_vision/stocks/source.py`, `src/stock_vision/stocks/sample_stocks.json`, `tests/unit/test_stock_source.py`.

**Estimated scope:** Medium (5 files).

**Commit intent:** `feat: define validated sample stock source`.

## Checkpoint: after tasks 4-4a

- [x] Installed package and sample resource work outside the checkout.
- [x] Baseline checks and source/schema tests pass; continue within the same PR.

## Task 4b: Expose paginated stock browsing

**Description:** Compose a feature router into the app, delegating pagination and stable ordering to HTTP-independent screening functions.

**Acceptance criteria:**

- [x] Health and stock endpoints return validated responses with items, total, limit, offset, and provenance.
- [x] Multiple pages, invalid bounds, empty/out-of-range pages, and stable ordering are tested.
- [x] Source dependency can be replaced in tests; request handling does not mutate shared data.

**Verification:**

- [x] uv run --locked pytest tests; baseline checks; HTTP tests use more than one page of data.

All 40 tests pass. HTTP tests traverse 105 unsorted rows over three pages using
a dependency override, check bounds/empty sources, and verify unchanged input.
Baseline checks and wheel build pass. TestClient emits the upstream httpx
deprecation warning; tests pass without suppressing it.

**Dependencies:** 4a

**Files likely touched:** `src/stock_vision/main.py`, `src/stock_vision/stocks/router.py`, `src/stock_vision/stocks/service.py`, `tests/integration/test_stocks_api.py`, `tests/unit/test_screening.py`.

**Estimated scope:** Medium (5 files).

**Commit intent:** `feat: expose paginated sample stock browsing`.

## Task 5: Set up the frontend build

**Description:** Create a minimal React/TypeScript Vite build without unused template assets.

**Acceptance criteria:**
- [x] Locked npm install works
- [x] production build passes
- [x] root page renders.

**Verification:**
- [x] npm --prefix frontend ci; npm --prefix frontend run build.

Verified with Node 24.14.1/npm 11.19.1. Production build type-checks with strict
TypeScript, and browser assertions confirmed the page heading and sample label
with no console errors. Browser session closed and verification server stopped.
No template assets or API connection added; frontend CI follows in task 7.

**Dependencies:** 4b

**Files likely touched:** `frontend/package.json`, `frontend/package-lock.json`, `frontend/index.html`, `frontend/tsconfig.json`, `frontend/src/main.tsx`.

**Estimated scope:** Medium (3-5 files maximum; task 1 is small).

**Commit intent:** `build: configure React frontend tooling`.

## Task 6: Connect the screener feature

**Description:** Add a typed feature API client and a screener container, leaving the app shell responsible only for page composition.

**Acceptance criteria:**
- [x] Screener requests the paginated API through the development proxy.
- [x] Loading/error/empty states exist and stale requests cannot overwrite current results.
- [x] App composition is separate from screener request state.

**Verification:**
- [x] Frontend build; manually test desktop/mobile, API outage and empty response.

Browser assertions verified six real API rows through Vite, 375px layout without
overflow, loading/empty/malformed-response states, API outage and recovery.
A controlled fetch that ignored aborts resolved old requests after the newest
result; the newest result stayed visible. Browser closed and both servers stopped.
No dependencies added. Table and pagination controls remain task 6a.

**Dependencies:** 5

**Files likely touched:** `frontend/src/main.tsx`, `frontend/src/App.tsx`, `frontend/src/features/screener/api.ts`, `frontend/src/features/screener/Screener.tsx`, `frontend/vite.config.ts`.

**Estimated scope:** Medium (3-5 files maximum; task 1 is small).

**Commit intent:** `feat: connect the screener feature to the stock API`.

## Task T1: Inventory the repository toolkit

**Description:** Inventory the selected skill packages and instruction sources
from the plan before copying. Preserve the four existing repository skills.

**Acceptance criteria:**

- [x] `.agents/toolkit.md` records sources, versions/revisions, licenses, destinations, required support files, and external-tool prerequisites.
- [x] Review content and identify personal paths, cross-package references, conflicting rules, and any redistribution gaps.
- [x] Expand T2/T3 into named batches of about five files before copying; keep required skill support files together and record any larger atomic package.

**Verification:** Inspect source packages and license files; compare existing
local copies; confirm each selected resource has a destination and source record.

Inventory: [repository toolkit](../.agents/toolkit.md). Six skill sources and
13 instruction snapshots are identified; four existing skill packages remain
untouched. Source hashes pin snapshots with incomplete adaptation history.
Planning/frontend cross-package references must be bundled locally. Readme
attribution and Vercel packaging-version/notice details must be recorded in T2.
Large web/React documentation packages are explicit atomic-copy exceptions;
this inventory does not claim a full independent security audit or discovery test.

**Dependencies:** 6; user-requested plan amendment.

**Files likely touched:** `.agents/toolkit.md`, `tasks/todo.md`.

**Estimated scope:** Small (2 files).

**Commit intent:** `docs: inventory repository agent toolkit`.

## Task T2: Add the selected local skill packages

**Description:** Copy the complete, reviewed packages in T1's named batches.
Add `planning-and-task-breakdown`, `conventional-branch`, `frontend-ui-engineering`,
`create-readme`, `modern-web-guidance`, and `react-best-practices` under
`.agents/skills/`. Retain existing `commit-message-storyteller`, `ponytail-review`,
`pr`, and `create-pr` rather than installing duplicates.

**Acceptance criteria:**

- [x] Each package includes SKILL.md and the support files it actually requires, with license/attribution preserved.
- [x] Personal absolute paths are adapted; required references resolve locally or name an explicit external prerequisite.
- [x] No unrelated skills, plugin caches, credentials, machine config, or optional agent registrations are copied.

**Verification:** Compare each package with its recorded source; inspect all
adaptations; validate metadata, links, and referenced scripts. Do not execute
copied helpers until their content and side effects have been reviewed.

Completed T2a–T2f in six focused commits. All six entrypoints pass the structural
skill validator; 305 copied package files include required references, licenses,
and source notices. Supporting files were byte-compared against their source
snapshots. The existing four skills are unchanged. Web-guidance CLI commands were not run;
web guidance is local-first with its optional CLI version pinned. Root routing
and fresh-session discovery remain T4. Full Git whitespace checking flags
inherited upstream document formatting; authored entrypoints/source notes pass.

**Dependencies:** T1.

**Files likely touched:** T1's named batches under `.agents/skills/` and source records.

**Estimated scope:** Repeat focused batches; one coherent commit per package/batch.

Execute these named batches with the shared acceptance/verification above and
the exact source records in `.agents/toolkit.md`:

| Batch | Package and required files | Scope |
| --- | --- | --- |
| T2a | planning-and-task-breakdown: entry, definition-of-done reference, LICENSE, SOURCE.md | 4 files |
| T2b | conventional-branch: complete package with source/license/UI metadata | 4 files |
| T2c | frontend-ui-engineering: entry, accessibility reference, LICENSE, SOURCE.md | 4 files |
| T2d | create-readme: entry, upstream license, explicit adaptation/source note | 3 files; finish attribution first |
| T2e | modern-web-guidance: entry plus 210 guides, LICENSE, SOURCE.md | 213 files; documented atomic-package exception |
| T2f | react-best-practices: entry, compiled guide, 72 rules, UI metadata, license/source notice | 77 files; documented atomic-package exception |

T2a–T2f run sequentially. Required supporting content stays in the same package;
do not split a package into commits with broken references just to hit a count.

**Commit intent:** `chore: vendor selected project skills` (scope per batch).

## Task T3: Add repository-local instruction files

**Description:** Copy the plan's applicable instruction files into
`.agents/instructions/` in T1's named batches, preserving attribution and adapting
references to repository paths.

Required topics: `context-engineering`, `context7`, `self-explanatory-code-commenting`,
`update-docs-on-code-change`, `code-review-generic`, `markdown`,
`github-actions-ci-cd-best-practices`, `codexer`, `html-css-style-color-guide`,
`playwright-typescript`, `containerization-docker-best-practices`, `instructions`,
and `prompt` (each named `<topic>.instructions.md`).

**Acceptance criteria:**

- [x] All selected instruction files and required references are present and portable.
- [x] Existing project conventions and user authorization boundaries remain intact.
- [x] Source records explain adaptations; files do not require the author's home directory or duplicate the full global router.

**Verification:** Check paths and attribution, review conflicting instructions,
and compare every copied file against its recorded source.

Completed T3a–T3c as three focused commits: 13 instructions and a shared upstream
MIT license. Source hashes matched the inventory before copying. Eleven files
are byte-identical; context7 and codexer only replace global Context7 references
with root AGENTS.md. Expected-content comparisons, attribution, personal-path,
file-count, and license checks passed. Root routing remains T4; files are not
claimed automatically loaded merely because they exist.

**Dependencies:** T2.

**Files likely touched:** T1's named instruction batches and source records.

**Estimated scope:** Repeat batches of about 3-5 files with focused commits.

| Batch | Instruction topics (each `<topic>.instructions.md`) | Scope |
| --- | --- | --- |
| T3a | context-engineering, context7, self-explanatory-code-commenting, update-docs-on-code-change; shared MIT LICENSE | 5 files |
| T3b | code-review-generic, markdown, github-actions-ci-cd-best-practices, codexer, html-css-style-color-guide | 5 files |
| T3c | playwright-typescript, containerization-docker-best-practices, instructions, prompt | 4 files |

T3a–T3c run sequentially with the shared acceptance/verification above. Preserve
source attribution and adapt the global-router reference in context7.

**Commit intent:** `docs: add project instruction guidance` (scope per batch).

## Task T4: Route and verify the local toolkit

**Description:** Wire conditional repository-relative instruction links into
AGENTS.md and update plan/README references to the actual local packages.

**Acceptance criteria:**

- [x] AGENTS.md tells agents when to read each instruction and how to use local skills, without requiring global copies.
- [x] README/toolkit records explain prerequisites and deliberate update procedure.
- [x] Representative backend, frontend, CI, and documentation tasks resolve their guidance; unrelated tasks do not load the whole toolkit.
- [x] Fresh-session local skill discovery is tested where available, with any untested runtime behavior reported explicitly.

**Verification:** Run a focused local path/reference check; inspect representative
task routing and missing-tool behavior; run baseline checks. A file existing is
not proof of fresh-session discovery. Keep one open PR and leave merge to the user.

Local link/route checks and all ten skill metadata validations passed. Manual
routing walkthroughs cover backend, frontend, CI, README, instruction authoring,
unrelated questions, and missing Context7. Fresh-session automatic discovery and
selection were not tested; no new Codex session was started, and the inventory
records this limit rather than inferring discovery from file presence.

**Dependencies:** T3.

**Files likely touched:** `AGENTS.md`, `README.md`, `.agents/toolkit.md`, `tasks/plan.md`, `tasks/todo.md`.

**Estimated scope:** Medium (5 files).

**Commit intent:** `docs: route and verify repository agent toolkit`.

## Checkpoint: after T1-T4

- [x] Selected skills and instructions are tracked locally with portable references and source/license records.
- [x] Required support resources resolve; runtime/tool prerequisites and unverified discovery are documented.
- [x] Baseline checks pass; submit the toolkit PR and wait for user merge before task 6a.

## Task 6a: Display accessible paginated results

**Description:** Add the feature's stock table and next/previous controls with responsive styles.

**Acceptance criteria:**

- [x] Table shows sample provenance, USD units, and unavailable values explicitly.
- [x] Pagination preserves queries, reports result counts, and disables invalid navigation.
- [x] Keyboard operation and narrow layouts work.

**Verification:**

- [x] Frontend build; manually traverse multiple pages and test API error/empty states at desktop/mobile sizes.

Browser assertions checked six live API rows, USD/null display, and three-page
navigation over a 105-row response fixture. Query parameters were preserved;
keyboard Enter and horizontal scrolling worked. Layouts at 320/768/1024/1440px
had no page overflow. Text contrast measured at least 6.48:1; border/focus at
least 4.75:1. Empty/out-of-range pages, simulated 503 errors, and recovery passed
on desktop/mobile. Native semantics and focus were checked; no screen-reader
session was run. Verification browser and servers were closed.

**Dependencies:** 6, T4

**Files likely touched:** `frontend/src/features/screener/StockTable.tsx`, `frontend/src/features/screener/Screener.tsx`, `frontend/src/styles.css`.

**Estimated scope:** Medium (3 files).

**Commit intent:** `feat: display accessible paginated stock results`.

## Checkpoint: after tasks 5-6a

- [x] All currently applicable tests, lint and builds pass; no checks bypassed.
- [x] Review diff and verify the capability introduced above manually.
- [x] Continue within the same sample-browsing PR after this internal checkpoint.

## Task 7: Verify source builds in CI

**Description:** Add API tests and frontend lint/type-check/build checks when sources exist.

**Acceptance criteria:**

- [x] Backend tests plus a wheel build/install smoke check run in CI without source-path overrides.
- [x] Frontend checks run from locked dependencies.
- [x] The workflow uploads pytest reports even when tests fail.

**Verification:**

- [x] Verify pytest, an isolated wheel install, and clean frontend install, lint, and build locally.
- Inspect the latest Actions run and its `pytest-results` artifact before review.

**Dependencies:** 6a

**Implementation:** The Checks workflow adds the wheel smoke check, JUnit report,
and Node.js job. `frontend/package.json` runs Oxlint without a separate config file.

**Estimated scope:** Medium (3-5 files maximum; task 1 is small).

**Commit intent:** `ci: verify API tests and frontend builds`.

## Task 8: Test the browser-to-API path

**Description:** Add a small browser test against the real local API and built frontend.

**Acceptance criteria:**
- [x] Browser loads sample rows and traverses multiple pages from the real API.
- [x] Reload recovers after a single HTTP 503.
- [x] Failure traces are retained and services cleaned up.

**Verification:**
- [x] `npm --prefix frontend run test:e2e` passes. A deliberate local assertion
  failure retained a trace with network and DOM snapshots. Both ports were
  released after the test run.

**Dependencies:** 7

**Implementation:** Playwright starts Vite preview and `tests/e2e_server.py`,
which extends the packaged sample through FastAPI's dependency override.
The frontend CI job installs Chromium, runs the test, and uploads failure traces.

**Estimated scope:** Medium (3-5 files maximum; task 1 is small).

**Commit intent:** `test: verify sample stock browsing end to end`.

## Task 9: Document the runnable sample

**Description:** Record exact launch/test commands and sample limitations.

**Acceptance criteria:**
- [x] Fresh checkout instructions launch both processes.
- [x] AGENTS and checklist describe actual commands and state.

**Verification:**
- [x] Followed the setup and launch guide in a fresh Windows clone. API health,
  stock pagination, and the rendered six-row table were verified. Baseline checks,
  40 pytest tests, frontend lint and build, and the Chromium test passed.
- Verify the latest GitHub Actions runs on the documentation PR before review.

**Dependencies:** 8

**Files likely touched:** `README.md`, `AGENTS.md`, `tasks/todo.md`.

**Estimated scope:** Medium (3-5 files maximum; task 1 is small).

**Commit intent:** `docs: document the sample screener`.

## Checkpoint: after task 9

- [x] All applicable local tests, lint, and builds pass.
- [x] Review the diff and verify the documented launch manually.
- [x] Documentation PR #10 merged after its checks passed.

## Task 10: Search by company and sector

**Description:** Implement the backend half of search/sector filtering; Task 10a completes the same vertical slice.

**Acceptance criteria:**
- [x] Case-insensitive symbol/name search combines with sector.
- [x] Filtering precedes pagination and totals describe all matching results.
- [x] API and unit tests cover combined filters, page boundaries, and empty matches.

**Verification:**
- [x] All 48 pytest cases passed, including the API and unit tests for filtering.
  Browser verification of the controls follows in Task 10a.

**Dependencies:** 9

**Files likely touched:** Backend step: `src/stock_vision/stocks/schemas.py`, `src/stock_vision/stocks/router.py`, `src/stock_vision/stocks/service.py`, `tests/unit/test_screening.py`, `tests/integration/test_stocks_api.py`. Then complete Task 10a below before the feature is done.

**Estimated scope:** Medium (3-5 files maximum; task 1 is small).

**Commit intent:** `feat: filter stocks by company and sector`.

## Task 10a: Connect search controls

**Description:** Complete the search/sector slice in the screener feature.

**Acceptance criteria:**

- [x] Search and sector controls call the typed API and reset offset when changed.
- [x] Browser tests cover combined filters, empty/reset behavior and stale responses.

**Verification:**

- [x] Frontend lint and build pass. Three Chromium tests cover browsing and
  recovery, combined filters at 320px, and cancellation of a superseded request.

**Dependencies:** 10

**Files likely touched:** `frontend/src/features/screener/api.ts`, `frontend/src/features/screener/Filters.tsx`, `frontend/src/features/screener/Screener.tsx`, `frontend/tests/screener.spec.ts`.

**Estimated scope:** Medium (4 files).

**Commit intent:** `feat: connect stock search controls`.

## Checkpoint: after tasks 10-10a

- [x] API and browser tests verify filtering before pagination and page reset.
- [x] Search and sector filtering are complete in PR #11 before numeric filters.

## Task 11: Filter financial ranges

**Description:** Implement numerical filter contracts and screening logic; Task 11a completes the same vertical slice.

**Acceptance criteria:**
- [x] Bounds are inclusive and combine with search and sector.
- [x] Malformed, nonfinite, and reversed ranges return HTTP 422.
- [x] Null metrics are excluded from active ranges.

**Verification:**
- [x] All 64 pytest cases pass, including equal, reversed, omitted, and nonfinite
  bounds, null metrics, and filtering before pagination. Browser checks for
  ranges follow in Task 11a.

**Dependencies:** 10a

**Files likely touched:** Backend step: `src/stock_vision/stocks/schemas.py`, `src/stock_vision/stocks/router.py`, `src/stock_vision/stocks/service.py`, `tests/unit/test_screening.py`, `tests/integration/test_stocks_api.py`. Then complete Task 11a below.

**Estimated scope:** Medium (3-5 files maximum; task 1 is small).

**Commit intent:** `feat: filter stocks by financial ranges`.

## Task 11a: Connect financial range controls

**Description:** Complete numerical filtering in the screener feature.

**Acceptance criteria:**

- [x] Controls preserve search and sector and reset offset when bounds change.
- [x] Validation errors are visible and null metrics obey the API contract.

**Verification:**

- [x] Frontend lint, build, and all four Chromium tests pass. The range test
  covers inclusive and invalid bounds, null metrics, and clearing at 320px.

**Dependencies:** 11

**Files likely touched:** `frontend/src/features/screener/api.ts`, `frontend/src/features/screener/Filters.tsx`, `frontend/src/features/screener/Screener.tsx`, `frontend/tests/screener.spec.ts`.

**Estimated scope:** Medium (4 files).

**Commit intent:** `feat: connect financial range controls`.

## Checkpoint: after tasks 11-11a

- [x] API and browser tests pass for inclusive and reversed bounds and pagination.
- [x] Financial range filtering is complete in PR #12 before sort controls.

## Task 12: Sort screening results

**Description:** Add validated sort keys and direction with deterministic results.

**Acceptance criteria:**
- [x] Sorting preserves filters.
- [x] Null values sort last in both directions.
- [x] Equal values use ascending symbol order across page boundaries.

**Verification:**
- [x] API and unit tests cover sort options, nulls, ties, and filter preservation.
  Browser sort and reset tests follow in Task 12a.

**Dependencies:** 11a

**Files likely touched:** Backend step: `src/stock_vision/stocks/schemas.py`, `src/stock_vision/stocks/router.py`, `src/stock_vision/stocks/service.py`, `tests/unit/test_screening.py`, `tests/integration/test_stocks_api.py`. Then complete Task 12a below.

**Estimated scope:** Medium (3-5 files maximum; task 1 is small).

**Commit intent:** `feat: sort filtered stock results`.

## Task 12a: Connect sorting controls

**Description:** Complete sorting in the table and verify the complete screening flow.

**Acceptance criteria:**

- [x] Sort controls preserve filters, reset offset, and support keyboard interaction.
- [x] Browser tests verify ordering and stable page boundaries, including nulls and ties.

**Verification:**

- [x] The local API tests, frontend lint and build, and five Chromium tests pass.
- Verify GitHub Actions on the latest PR revision before marking it ready.

**Dependencies:** 12

**Files likely touched:** `frontend/src/features/screener/api.ts`, `frontend/src/features/screener/StockTable.tsx`, `frontend/src/features/screener/Screener.tsx`, `frontend/tests/screener.spec.ts`, `tasks/todo.md`.

**Estimated scope:** Medium (5 files).

**Commit intent:** `feat: connect stock sorting controls`.

## Checkpoint: after tasks 12-12a

- [x] Applicable local tests, lint, and builds pass.
- [x] Review the diff and verify keyboard sorting against the real API in Chromium.
- [x] Sorting PR #13 merged after its checks passed.

## Task 13: Package the application

**Description:** Build frontend assets and serve them with FastAPI in a final runtime image.

**Acceptance criteria:**
- [x] The non-root runtime installs the built wheel without development dependencies or source-path overrides.
- [x] The sample page and API work on one origin.
- [x] API errors remain JSON.

**Verification:**
- [x] Built `stock-vision:local` and ran `scripts/smoke_container.py` against
  a temporary localhost port. Chromium rendered all six rows through the
  same-origin API. Verified UID 10001, the installed wheel, and absence of
  pytest, Node, and source overrides. Stopped the verification container.

**Dependencies:** 12a

**Files likely touched:** `Dockerfile`, `.dockerignore`, `src/stock_vision/main.py`, `tests/integration/test_stocks_api.py`, `scripts/smoke_container.py`.

**Estimated scope:** Medium (3-5 files maximum; task 1 is small).

**Commit intent:** `build: package the screener with Docker`.

## Task 14: Verify the runtime image in Actions

**Description:** Build and test the final container in CI.

**Acceptance criteria:**
- [x] CI starts and tests the image built in the same job.
- [x] API readiness is bounded to 30 seconds, with a separate smoke test timeout.
- [x] Failure logs are collected before container cleanup, which runs on success,
  failure, and cancellation.

**Verification:**
- [x] Replayed the workflow commands locally. Health, API, HTML, and assets
  passed. A forced smoke failure produced logs, and both containers were removed.
- [x] GitHub Actions passed the Docker smoke job for both push and pull request
  events on the workflow commit. The forced failure was verified locally.

**Dependencies:** 13

**Files likely touched:** `.github/workflows/docker.yml`, `scripts/smoke_container.py`.

**Estimated scope:** Medium (3-5 files maximum; task 1 is small).

**Commit intent:** `ci: smoke test the Docker runtime`.

## Task 15: Complete the local runbook

**Description:** Document container usage and the failure-to-regression workflow.

**Acceptance criteria:**
- [x] README covers source and container startup, troubleshooting, and regression checks.
- [x] Task status matches local and hosted evidence.
- [x] The sample limitations appear at the top of the README.

**Verification:**
- [x] A fresh Windows clone launched both modes and showed six rows in Chromium.
  Baseline checks, 75 pytest cases, frontend lint and build, five Chromium
  tests, and the Docker smoke check passed.
- Verify the latest GitHub Actions runs on PR #15 before review.

**Dependencies:** 14

**Files likely touched:** `README.md`, `AGENTS.md`, `tasks/plan.md`, `tasks/todo.md`.

**Estimated scope:** Medium (3-5 files maximum; task 1 is small).

**Commit intent:** `docs: document verified screener operation`.

## Checkpoint: after task 15

- [x] All applicable local tests, lint, and builds passed.
- [x] Reviewed the diff and verified source and Docker launches.
- [x] [PR #15](https://github.com/brobinson5221/stock-vision/pull/15) passed its checks and merged.

## Harness engineering checkpoints

- [x] **Collector log checker.** Read an aggregate export for one trading
  date and count each scheduled slot once. Flag duplicate summaries and
  distinguish an in-progress or incomplete run from a final result. Test
  one fixture with 74 passing sweeps, two timeouts, and one low-coverage
  sweep, followed by two restart summaries. Verify the check preserves the
  passing result and surfaces the restarts. Submit the checker, fixtures,
  and runbook update in one PR.
- [x] **Repository navigation.** Trace the public sample and private
  collector from `AGENTS.md` to their entry points and verification commands.
  Keep each rule in its owning document. Check the updated links and command
  references. Submit the guidance changes in a separate documentation PR.
- [x] **Public/private integration check.** Use a distinct synthetic private
  snapshot fixture. Assert that the default public API still returns only
  the synthetic sample and cannot expose fixture-only symbols or values.
  Verify the test catches a public app wired to the private fixture. Run
  the check in the existing offline CI suite and submit it in a focused PR.

## Subagent rollout checkpoints

The [intraday pilot checklist](intraday-pilot-todo.md) owns the remaining
collector and private S&P 500 screener milestones. Review-role trials below
run when matching work comes up.

The owner accepted the December 8 recurring result of 73 of 77. The
[provider runbook](provider-experiments.md#record-hosted-collector-evidence)
records the separate automated verdict and the missing log entry.

- [x] Prepare one repository-scoped collector reviewer and document its
  offline evaluation. Confirm fresh-chat discovery, the expected synthetic
  outcomes, and the incomplete-session case before submitting the pilot PR.
  Codex CLI 0.173.0 discovered and invoked the role in a fresh read-only
  session. Its report matched both synthetic checker cases. The incomplete
  report left throttling unknown and both reports left freshness unverified.
- [ ] Complete the hosted collector checks in Task 6. Verify the final
  summary and threshold, the worker waiting without a restart, and the
  post-run cost. Record the available disconnect evidence and any gaps.
- [x] Add the aggregate evidence template to the provider runbook in the
  collector PR. Use it for one independent reviewer trial and compare
  verified findings, duplication, and omissions with the regular review.
  Both reviews flagged the missing full export and limits of the billing
  and post-close snapshots. The independent reviewer caught the draft's
  dropped December 4 follow-up. The regular review verified the threshold,
  deployment metadata, and failure slots against the runner and dashboard.
  The independent reviewer needed those source details to verify them.
- [x] Add the general PR template in a focused change while hosted evidence
  is pending.
- [x] Verified that the new PR form on `main` uses the merged template.
- [x] Configure **Data collector**, **Deployment**, and
  **Hosted check pending**. Confirm all three are available in the GitHub
  pull request label filter.
- [x] Create a GitHub label for every type accepted by the PR title check.
  Apply the matching type label when preparing a PR.
- [x] Add the delegation table and evidence handoff in a separate documentation
  PR after the pilot caught the missing December 4 follow-up. In a fresh
  checkout, verify links and the offline checker command. In separate fresh
  Codex CLI checks, verify repository skill discovery and that a collector
  review invokes the named role while an unrelated README review stays local.
- [x] Add the production deployment history with one verified entry for
  service, deployed commit, hosted smoke result, and rollback target. The
  public Hostless app passed HTTPS smoke checks on `2320a8b`, and its
  dashboard offered the previous successful deployment `fe9393e` for rollback.
- [x] Trial market-data quality on the December 7 collector evidence. The
  independent review confirmed the shared cutoff, identified the limits of
  the aggregate freshness and timing evidence, and found a missing-slot test gap.
- [x] Add project-scoped market data, accessibility, architecture, data
  engineering, and documentation roles. Route each by changed behavior in
  `AGENTS.md`. Preserve the existing collector reviewer.
- [x] In a fresh read-only Codex CLI 0.173.0 session, invoke all five new
  roles by name. Each found its synthetic issue and identified a verification
  gap. Confirm an unrelated typo-only review belongs in regular review.
- [ ] Record which of the five new roles adds verified findings or reduces
  duplicate work when it reviews a matching real change.
  First data point, PR #84: the data engineering reviewer found the same
  ownership blocker as the collector reviewer, so it added no unique finding
  there. The market data, accessibility, architecture, and documentation roles
  have not yet reviewed a matching real change.
- [x] Cover a missing sweep record with a synthetic checker test that retains
  the worker summary. The checker already returns `incomplete` for that case.
- [ ] When a collector failure exposes a coverage gap, add a synthetic
  regression fixture and exercise it in existing offline CI with the fix.
- [x] Document the Claude Code and Codex handoff, including claim transfer,
  the PR record, review by change author, and the self-review fallback.

## Security reviewer

- [x] Add a read-only `stock-vision-security-reviewer` in `.codex/agents/`,
  adapted from the MIT-licensed VoltAgent `security-auditor` and tailored to
  this repository: secrets, provider credentials, the public/private boundary,
  the Vercel proxy, Hostless and storage access, and dependency risk.
- [x] Generate the Claude Code copy and route the reviewer in `AGENTS.md` and
  the cross-review skill.
- [x] Record the upstream source and license in the toolkit inventory.

## Keep plans and checklists current

- [x] Require each PR or production change to tick its `tasks/` checklist
  items and fix the plan lines it affects in the same PR, in `AGENTS.md` and
  `README.md`.
- [x] Add a matching checkbox to the PR template.
- [x] Cover steps that are not PRs (hosted setup, deploys, branch cleanup):
  log each in the deployment history in a small docs PR, and add the "where
  each fact lives" table to `AGENTS.md`.
- [x] Move the long plans and review notes from the shared files folder into
  `tasks/plans/` so the repository is the only copy.
- [ ] Run the weekly staleness audit (Mondays, 8:35 AM ET); first run Monday
  2026-12-14. It opens a docs-only PR only when something is stale.

## Task: Clear the frontend `npm audit` warnings

Found 2026-12-11 in the Vercel build log. Both are dev-only (ESLint's
dependency tree); `npm audit --omit=dev` reports 0, so nothing ships to the browser.
The owner chose to track it here instead of fixing it now.

- [x] Update `cross-spawn` (critical, Windows-only command injection) and
  `minimatch` (low) in `frontend/package-lock.json`. Dependabot's grouped bump
  (PR 124) already moved them to `cross-spawn` 7.1.2 and `minimatch` 11.0.13.
- [x] Confirm `npm audit` is clean and `npm run lint` and the frontend tests still pass.
  On 2026-12-13, `npm audit` reported 0 vulnerabilities on `main` at `51e7dd0`, and
  its `frontend` CI job passed. GitHub showed no open Dependabot alerts.

## Task: PR 114 review follow-ups

Open after the reviews of the
[hosted-write guard](https://github.com/brobinson5221/stock-vision/pull/114)
at `ebe9dea`. Depends on that PR merging; tick anything it fixes before then.

- [x] Deny `npm --prefix frontend exec -- vercel --prod`: the hook reads
  `frontend` as the command and allows the deploy (Codex P2). Add a regression test.
- [x] Do not read a `vercel` option value, other than one for `--cwd` or
  `--scope`, as a read-only subcommand.
- [x] Require the override comment on the write's own line, not at the end of
  the whole call.

## Task: Approved improvements

Approved by the owner on December 13; the order, cost notes, and decisions are
in the [improvements plan](plans/improvements/plan.md). Each line is its own
task and PR: claim it first, and get the owner's approval of a screen's look
before building its UI. Parked: 3, 4, 38. Denied: 40.

### Reliability and trust

- [ ] 41 ntfy.sh push notifications (long random private topic).
- [x] 19 Collector heartbeat alert through Healthchecks.io. Merged in PR 119; the
  Hostless setting went live on December 13 (see the
  [deployment history](deployment-history.md)). The collector sent
  its first ping on December 14; the owner confirmed the check is green.
- [x] 20 "Data is stale" banner on the private page. The amber freshness box
  from Task 10 already warned; PR 133 made it lead with "Data is stale."
  Live on the hosted private page since December 14; see the
  [deployment history](deployment-history.md).
- [x] 21 Weekly uptime report from stored sweep counts, by email
  ([plan](plans/weekly-report/plan.md)). Switched on December 14
  ([history](deployment-history.md)); the first email is due Friday, December 18.
- [x] 23 Daily data-quality check (missing tickers, zero prices, odd jumps). The
  collector logs one
  [record of counts](provider-experiments.md#read-the-daily-data-quality-record)
  per full session. It reached the hosted worker on December 14, and logged its
  first record that day (see the [deployment history](deployment-history.md)).
- [x] 24 A daily task on the owner's PC has GitHub open an issue for each S&P 500 change
  ([plan](plans/sp500-change-alert/plan.md)). The pin PR is drafted on request:
  it needs the private list. S&P blocks GitHub's runners and Hostless.
- [x] 22 Replay mode: `npm --prefix frontend run replay` plays a synthetic day at
  20x on the private screener ([plan](plans/replay/plan.md)).
- [ ] 42 UptimeRobot checks for the Vercel pages (optional).

### Dev tooling

- [x] 29 Dependabot and CodeQL. GitHub dependency review is dropped: not free
  on the Free plan; add it only if confirmed free. Config and workflow added; the owner still
  turns on Dependabot alerts and security updates and sets code scanning to
  Advanced in Settings > Code security, then checks the first Monday PRs.
- [x] 30 Code review rules in `AGENTS.md` for Codex, and a trim of the file to
  under Codex's 32 KiB default instruction limit.
- [x] 31 `ty` type checker and coverage in CI (advisory first). The existing type
  errors are fixed and `ty` now blocks CI; coverage stays advisory.
- [x] 32 Gitleaks secret scan (MIT license checked; pre-commit and blocking CI job;
  history was clean, so no advisory phase was needed).
- [x] 33 Supabase agent skills (MIT), copied into `.agents/skills/`.
- [x] 34 Codex plugin for Claude Code (Apache-2.0), declared in the project settings.
- [x] 35 zizmor workflow linter, a step in the Checks job.

### Screens that need no real data

- [x] 1 Style pass on the movers and since-close mockups. Ben picked the
  trading desk style from three options.
- [x] 2 Dark and light theme toggle.
- [x] 6 Compare two tickers side by side: market map and sector bars, picked by
  the owner from mockups on December 21 ([plan](plans/compare/plan.md)).
- [x] 8 Pin and reorder columns, remembered per screen.
- [x] 9 Saved filters.
- [x] 10 Export the current view to CSV.
- [ ] 17 Watchlist notes.
- [x] 18 Watchlist groups, one per watched stock, saved in the browser
  ([plan](plans/screener-extras/plan.md)).
- [x] 36 Market board redesign ([plan](plans/market-board/plan.md)).

### Screens and signals that need the first real snapshot

The first real snapshot arrived on December 14. Wait for the owner-only view (Task 10 follow-up).

- [ ] 5 Sector heat strip.
- [ ] 7 Sparkline per row from stored sweeps.
- [ ] 11 Since-last-visit movers.
- [ ] 12 Unusual-move flag.
- [ ] 13 Gap-up and gap-down list.
- [ ] 14 Relative strength versus the S&P 500 and the sector.
- [ ] 15 New high and new low list.
- [ ] 16 Volume proxy. First check whether Public's bars include volume.

### Daily rhythm

- [ ] 25 Morning briefing email, sent from the collector worker through Resend.
- [ ] 26 Close diary, template-based, stored privately (no paid AI model).
- [ ] 28 Weekend recap, template-based (no paid AI model).
- [ ] 27 Price alerts through ntfy.sh. Needs the watchlist on the server; relax
  the browser-only rule in `AGENTS.md` only in this PR, with the owner's
  sign-off on it.

### Bigger swings

- [ ] 37 Keep longer history. Check the stored size first; 30 days is about
  140 MB of the 500 MB free limit.
- [ ] 36 Backtest a screen against stored history (after 37).
- [ ] 39 Second price source cross-check on about 20 tickers per sweep.

## Task: PR 134 review follow-ups

Claimed-by: Claude, `claude/fix/review-follow-ups`; [plan](plans/review-fixes/plan.md).

- [x] Two replay tabs sync their watchlists: replay mode re-sends the
  `replay:` storage event under the real key.

## Task: PR 143 review follow-ups

Claimed-by: Claude, `claude/fix/review-follow-ups`; [plan](plans/review-fixes/plan.md).

- [x] A sweep that misses the coverage threshold keeps its zero-close flags.
- [x] One fetch after the close checks the last five minutes of bars.
- [x] A nonnumeric close that reaches `completed_bar` is counted as `bad_price`.
  The Public SDK rejects one first, so in a live run that sweep shows as
  `collector_error` instead.

## Task: Keep the writer password off the screen

Code scanning alert #2; see the [plan](plans/writer-password/plan.md).

- [x] `writer_password.py` never prints the password.

## Task: Load company names and sectors

See the [plan](plans/reference-load/plan.md).

- [x] One command turns the saved list into the reference insert, checked against the session's pinned list.

## Task: PR 156 review follow-ups

Claimed-by: Claude, `claude/fix/review-follow-ups`; [plan](plans/review-fixes/plan.md).

- [x] An emptied later page loads the last page with rows, so "Export CSV" no
  longer saves a view the page does not show.

## Task: PR 151 review follow-ups

Claimed-by: Claude, `claude/fix/review-follow-ups`; [plan](plans/review-fixes/plan.md).

- [x] A group named `All groups` or `No group` is listed with "(your group)".
- [ ] Two tabs saving group names at the same instant can lose one: `useStored`
  reads then writes without a cross-tab lock. Left on December 21: one person
  cannot type in two tabs at once.
- [x] Replay tabs sync watchlist groups.
- [x] Moving the only stock on a later page to another group loads the last
  page with rows.

## Task: Lint Markdown with markdownlint

See the [plan](plans/markdownlint/plan.md).

- [x] Pre-commit and CI run a pinned markdownlint-cli2, and `main` passes it.

## Failure-driven work during every task

- [ ] For observed failures, retain the logs and reproduce the cause.
- [ ] Add a focused regression test; extend CI only when coverage is missing.
- [ ] Demonstrate the check fails before the fix and passes after it.
- [ ] Record unavailable checks honestly; infrastructure outages are not code passes.

## Task: Private fundamentals

Approved by the owner on December 14. P/E and market cap on the private page
from Finnhub's free plan; see the [plan](plans/fundamentals/plan.md).

- [x] Storage, daily fetch script and page columns, with tests and runbook.
- [x] Owner: save the Finnhub key and writer connection string, and schedule the fetch.
- [x] Apply the migration (owner approval) before merging.

## Task: PR 154 review follow-ups

Claimed-by: Claude, `claude/fix/review-follow-ups`; [plan](plans/review-fixes/plan.md).

- [x] A Gitleaks rule blocks a committed reference SQL file, with a test case.
- [x] A rerun of an older SQL file leaves newer reference rows alone.
- [x] The runbook says to copy the SQL as UTF-8.
- [x] Tests cover a non-ASCII name, a space-separated class ticker, and the
  generated SQL on the disposable Postgres.

## Task: Hosted fundamentals fetch

Approved by the owner on December 16; see the [plan](plans/hosted-fundamentals/plan.md).

- [x] The collector fetches after the close when `FINNHUB_API_KEY` is set
- [x] Owner: set the key in Hostless outside market hours
- [x] First hosted fetch confirmed in the database, then the PC task removed

## Task: Slow price sweeps

Approved by the owner on December 16, after 26 of 77 sweeps timed out.

- [x] Price requests overlap at the same rate, with tests
- [x] Owner: merge and redeploy outside market hours
- [x] A full session on the new code stores all 77 sweeps, with sweep times recorded

## Task: Date-independent tests

Claimed-by: Claude, `claude/fix/date-independent-tests`.

Approved by the owner on December 21, after the lint job failed on the S&P 500 change date.

- [x] The universe validation test ignores the real change pins and today's date
- [x] The unit suite passes with the clock set to mid-2027 and to January 2029

## Task: Remove unused files

Approved by the owner on December 21.

- [x] Finished planning and review notes nothing links to are removed
- [x] The storage probe and the Yahoo probe are removed, with their CI step
- [x] The vendored Archify skills and their settings are removed

## Task: Price class-share tickers

Claimed-by: Claude, `claude/fix/class-share-prices`; [plan](plans/class-share-prices/plan.md).

- [x] The collector asks Public for class shares with a period, with a test.
- [x] An unpublished run returns a bar for each affected ticker.
- [x] The December 22 closing check is recorded.
- [ ] Owner: redeploy the collector outside market hours.
- [ ] A full session stores their closes and reports `never_priced: 0`.
