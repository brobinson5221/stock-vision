# Agent instructions

## Project context

Read `README.md`, `pyproject.toml`, and `.github/workflows/` before making changes.
Discover source layout, run commands, and test commands from the current project.
Keep this guidance updated as the project grows.
Follow the [harness engineering checklist](tasks/todo.md#harness-engineering-checkpoints)
for planned improvements to collector log verification, navigation, and CI.
Use the [offline log checker](tasks/provider-experiments.md#check-an-exported-collector-log)
to verify session outcomes and identify extra restart summaries.

Stock Vision has an installable `src/stock_vision/` package and pytest tests,
including standard-library unittest cases for its branch validator. A minimal
React/TypeScript Vite frontend lives in `frontend/src/`, with a stock table and
page controls. The Chromium browser test exercises the built frontend and real
API routes. The [Docker image](README.md#run-with-docker) serves both on one
origin. Follow `tasks/plan.md` and `tasks/todo.md`.
Keep Python tests separate in `tests/`.
Create modules only when their task introduces behavior.

Run the sample API with `uv run --locked uvicorn stock_vision.main:app --reload`.
Health is `/api/health`; browsing is `/api/stocks`. Routes delegate ordering and
pagination to `stocks/service.py`, using the injectable sample source.

Run the [Public session pilot](tasks/provider-experiments.md#run-one-trading-session)
locally with the fixed universe and exchange-confirmed session boundaries.
Keep provider calls out of CI and report only aggregate results.
Pass each sweep's cutoff to the collector so a late process start uses the
same completed bar minute as the runner.
Use `--single-sweep` on the session runner to verify one live sweep with
aggregate-only output before starting a full session. Let the runner wait
for a completed minute and measure the deadline from that bar cutoff.
Compare the first hosted sweep against the
[Windows pilot result](tasks/intraday-pilot-todo.md#task-6--verify-the-live-hostless-pilot).
Follow the [hosted universe runbook](tasks/provider-experiments.md#validate-the-hosted-pilot-universe).
Use `--validate-universe --stay-alive` before the hosted live trial and pause
the worker after reading its result. Pass `@pilot` as the symbol input for
hosted sweeps so each run checks the pinned Windows checksum.
For the hosted one-sweep trial, use `--single-sweep --stay-alive` and pause
after the report so process exit does not trigger another sweep.
Use `--stay-alive` for the full hosted session as well, and pause the worker
after its final summary.
For recurring collection, use one replica with `--recurring --stay-alive @pilot`.
Keep the published NYSE dates current and pause for unscheduled closures.
Use `Dockerfile.collector` for the Hostless pilot. Run the collector image and
test target with networking disabled using the
[Linux collector runbook](tasks/provider-experiments.md#verify-the-linux-collector).
For the synthetic Hostless worker, invoke the smoke script directly with
`--stay-alive` to avoid shell quoting in the worker command.
See the [hosted worker result](tasks/intraday-pilot-todo.md#task-5--run-the-collector-image-on-hostless)
before proceeding to the live pilot.
Follow the [cloud collector plan](tasks/intraday-pilot-plan.md) and its
checklist for Hostless work. Verify the card-free resource allowance before
creating job or storage resources.

Use Node.js 24 for frontend work. Run `npm --prefix frontend ci`, then follow
the [two-terminal launch steps](README.md#run-the-sample-api). Validate with
`npm --prefix frontend run lint` and `npm --prefix frontend run build`
(TypeScript checking plus Vite production build). Keep npm's lockfile with
dependency changes. `App.tsx` composes the page; `features/screener/` owns API
validation and request state. Vite proxies `/api` to `127.0.0.1:8000`; run both
processes for local verification. Preserve cancellation and stale-result guards.
After building, run `npm --prefix frontend run test:e2e` with Chromium installed
and ports 8000 and 4173 free. See [frontend verification](README.md#verify-the-frontend).

Vercel previews proxy `/api` to the Hostless sample app. Follow the
[hosted preview checks](README.md#review-a-hosted-preview) after changing the
rewrite or deployed sample API.

## Setup and dependencies

Run commands from the repository root. Use uv and follow the Python version in
`.python-version` and `project.requires-python`.

```sh
uv sync --locked
uv run pre-commit install
```

Use `uv run` for project commands, `uv add PACKAGE` for runtime dependencies, and
`uv add --dev PACKAGE` for development tools. Commit `pyproject.toml` and `uv.lock`
together when dependencies change.

## Validation

Keep the vendored Archify Python sources unchanged. Ruff excludes that package
from project lint and formatting, including when pre-commit passes file paths.

Follow the Ruff configuration in `pyproject.toml`. Before submitting changes:

```sh
uv run --locked ruff check .
uv run --locked ruff format --check .
uv run --locked pytest tests
uv run --locked pre-commit run --all-files
```

Apply formatting with `uv run ruff format .`. Review hook changes and stage them
before retrying a commit. Run relevant tests when the project has them; report
what ran and what could not be checked. Lint success is not a passing test suite.

## Commits and pull requests

Work on a `codex/<type>/<lowercase-kebab-description>` feature branch, preserve
unrelated user edits, and submit changes through pull requests. Validate branch
names with `uv run --locked python scripts/check_branch.py BRANCH`.
Push, create PRs, and merge only within the user's authorization.

When authorized to open a PR, submit it yourself and verify CI for the latest
commit. Prefer a permitted direct submission tool over a form that requires
the user to click Submit. If every permitted route requires user interaction,
explain the exact step the user must take. Leave merging to the user.

Use Conventional Commits for commit subjects and PR titles, such as
`feat: add CSV import` or `docs: explain setup`. Always use the
`commit-message-storyteller` skill when available and base messages on the staged
diff.

Before every commit, review the staged diff and update both `AGENTS.md` and
`README.md` in the same commit. Record the change in the relevant sections of
each file so agent guidance and user instructions match the committed work.

Every implementation plan must identify commit checkpoints and PR boundaries.
Commit each independently verifiable slice when it passes its checks. Keep a
fix and its regression test together, and give independent tests, tooling,
and documentation their own commits when they stand alone.

Keep one PR open at a time. Use the repository `pr` skill to write the PR body
and `create-pr` to publish the branch, open the PR, and verify CI on the latest
commit. Review the scoped diff with `ponytail-review`. Leave merging to the
user. After the PR merges, fetch `origin/main` and start the next branch from
that updated base. Avoid stacked PRs.

Build the package with `uv build`. Verify wheel imports in a clean environment
outside the checkout when changing packaging; never add source-path overrides.
For runtime changes, build the image and run `scripts/smoke_container.py`
against the published localhost port using the [Docker runbook](README.md#run-with-docker).

The workflows check Ruff, pytest, PR branch names, all PR commit messages,
and PR titles. Locally validate commits with
`uv run --locked cz check --rev-range origin/main..HEAD` after fetching main.
Use squash merging with the PR title as the commit message. Verify current
rulesets before assuming checks are required.

For each reproducible failure or behavior that needs verification, identify the
expected result and check whether the existing suite enforces it. If coverage
is missing, add the smallest repeatable test or check at the relevant boundary.
For a regression, confirm the check fails before the fix and passes afterward.
For new behavior, verify that the check detects a representative bad result.
Run repeatable checks through the existing CI job when possible. Add a GitHub
Actions step or job when a recurring check needs a distinct command or
environment. Keep noisy performance measurements advisory until a stable
baseline and target exist. Record any verification blocker and follow the
[failure workflow](README.md#troubleshoot-and-prevent-regressions).

## Current documentation

Use Context7 MCP for library, framework, SDK, API, CLI, and cloud-service
documentation, including setup, syntax, configuration, and library-specific bugs.
Prefer Context7 over web search even for familiar APIs.

1. Call `resolve-library-id` first unless an exact `/org/project` ID is supplied.
2. Select the most relevant reputable match, using a version-specific ID when
   appropriate. Refine mismatched searches.
3. Call `query-docs` with that ID and a focused query per concept.
4. Base the implementation or answer on the fetched documentation.

General programming concepts, business-logic debugging, and refactoring or review
without library-specific questions do not need Context7. If it is unavailable,
use official documentation and disclose the fallback.

## Repository-local guidance

For Impeccable frontend work, use [PRODUCT.md](PRODUCT.md) as the product brief
and follow the shared code-first setting. Keep hook registration, consent, and
scan caches local to the developer's environment.

Use the linked project copies for matching work unless the user specifies another
source. Read only applicable instruction files and skill entrypoints, then any
supporting references that task needs. Do not load the entire toolkit for every
request. These files supplement project rules and do not grant tool access or
authorization. Global copies are not required.

| When working on | Read and follow |
| --- | --- |
| Codebase context or changes across files | [context-engineering](.agents/instructions/context-engineering.instructions.md) |
| Library/tool documentation through Context7 | [context7](.agents/instructions/context7.instructions.md), with the workflow above |
| Code and its comments | [self-explanatory-code-commenting](.agents/instructions/self-explanatory-code-commenting.instructions.md) |
| Application code, interfaces, dependencies, or configuration | [update-docs-on-code-change](.agents/instructions/update-docs-on-code-change.instructions.md) |
| A scoped diff, PR, commit, or source review | [code-review-generic](.agents/instructions/code-review-generic.instructions.md) |
| Markdown editing or review | [markdown](.agents/instructions/markdown.instructions.md) |
| GitHub Actions workflows | [github-actions-ci-cd-best-practices](.agents/instructions/github-actions-ci-cd-best-practices.instructions.md) |
| Python library research or implementations using it | [codexer](.agents/instructions/codexer.instructions.md) |
| Browser HTML/CSS, styling, or colors | [html-css-style-color-guide](.agents/instructions/html-css-style-color-guide.instructions.md) |
| TypeScript Playwright specs, fixtures, or page objects | [playwright-typescript](.agents/instructions/playwright-typescript.instructions.md) |
| Dockerfiles, builds, Compose, or container configuration | [containerization-docker-best-practices](.agents/instructions/containerization-docker-best-practices.instructions.md) |
| AGENTS.md or custom instruction files | [instructions](.agents/instructions/instructions.instructions.md) |
| Reusable prompts or instruction authoring | [prompt](.agents/instructions/prompt.instructions.md) |

| Task | Local skill entrypoint |
| --- | --- |
| Plan or revise multi-step work | [planning-and-task-breakdown](.agents/skills/planning-and-task-breakdown/SKILL.md) |
| Plan a multi-file refactor before implementation | [refactor-plan](.agents/skills/refactor-plan/SKILL.md) |
| Repair imports, paths, or links after a file move | [repair-moved-file-references](.agents/skills/repair-moved-file-references/SKILL.md) |
| Name, validate, or create a branch | [conventional-branch](.agents/skills/conventional-branch/SKILL.md) |
| Write a commit message | [commit-message-storyteller](.agents/skills/commit-message-storyteller/SKILL.md) |
| Review code/configuration changes | [ponytail-review](.agents/skills/ponytail-review/SKILL.md) |
| Prepare a PR body or submission | [pr](.agents/skills/pr/SKILL.md), [create-pr](.agents/skills/create-pr/SKILL.md) |
| Build or modify frontend UI | [frontend-ui-engineering](.agents/skills/frontend-ui-engineering/SKILL.md) |
| Browser HTML/CSS/JavaScript behavior | [modern-web-guidance](.agents/skills/modern-web-guidance/SKILL.md); use bundled guides first |
| React component implementation or review | [react-best-practices](.agents/skills/react-best-practices/SKILL.md); apply React/Vite-relevant rules |
| Debug a browser flow interactively | [playwright](.agents/skills/playwright/SKILL.md); use the frontend verification guide for automated tests |
| Configure or troubleshoot dependency updates in GitHub | [dependabot](.agents/skills/dependabot/SKILL.md) |
| Create or refresh README | [create-readme](.agents/skills/create-readme/SKILL.md) |
| Create a requested system or workflow diagram | [archify](.agents/skills/archify/SKILL.md) |
| Visualize a requested branch diff or pull request | [archify-pr](.agents/skills/archify-pr/SKILL.md) |

See [toolkit sources and verification](.agents/toolkit.md) for licenses, snapshots,
prerequisites, and update procedure. If a required tool is unavailable, report it
and use a documented fallback where possible; do not silently install tools or
change global configuration. File/link checks do not prove automatic skill
discovery or selection in a fresh session.

## Optional diagrams

Trace diagrams to the relevant source and distinguish the public synthetic
screener from the private intraday pilot. Use aggregate pilot results in
shareable diagrams. Publishing a diagram to a PR requires the user's
authorization. See the [private intraday pilot plan](tasks/intraday-pilot-plan.md).
