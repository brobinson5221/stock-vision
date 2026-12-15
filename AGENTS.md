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
  Hostless identifiers, or ticker lists that reach Git, the public build or demo,
  logs, or error text. Safe path: synthetic values and private settings.
- Flag public code that imports `features/private/`, any importer of
  `sampleChange.ts` other than `PublicScreener.tsx`, and a new private-only
  string missing from `check:public-bundle`.

### Stale and superseded responses

- Flag a load that can overwrite newer data, or report an old failure after a
  newer success. Safe path: an abort signal or a newest-request id.
- Flag a freshness label that stops aging while the store is unreachable.

### View and filter state

- Flag a style change in `styles.css` that drops text below WCAG AA contrast or
  shows a gain or loss by colour alone. The header text must be true of both builds. The page is dark on purpose: give a new
  background an explicit dark colour, including in `private.css`.
- Flag a saved browser setting written from a tab's own copy instead of through `useStored`,
  or one kept for a ticker another tab has removed, and an edit that drops keyboard focus with its row or table, whether Enter, Tab, or Shift+Tab saved it.
- Flag a CSV export that drops the view's filters, sort, or a text column it shows, or writes text a
  spreadsheet would run. Known gaps are in the task checklist, not new findings.
- Flag a view switch that keeps the page offset, a sort or hidden range filter
  the new view cannot show, or old rows under new headings.
- Flag a browsing change made in only one of `stocks/service.py` and
  `browse.ts`, or without a shared case in `tests/fixtures/browse_cases.json`.

### Shell-command hooks

- In `scripts/agent_hooks.py`, check launcher forms such as
  `npm --prefix frontend exec --` and `npx package@version`, option values that
  come before the command, and chained commands. Each handled form needs a case
  in `tests/test_agent_hooks.py`.

### Collector and storage

- Flag a storage or heartbeat call that can delay or stop a sweep, publishing a
  sweep that did not pass, and exception text that can carry a URL or secret.
- Flag a fundamentals load that can replace the stored table with a partial or
  empty fetch, or that prints a key, connection string, or ticker.
- Flag a data-quality record that carries a ticker or price instead of counts,
  or a change that lets a zero close in a passing sweep's bars go uncounted.

- Flag report or email code that can log the Resend key, the recipient address,
  or exception text, or that can delay the next session.

## Shared agent setup

| What | Source of truth | How each tool finds it |
| --- | --- | --- |
| Rules | `AGENTS.md` | Codex reads it; `CLAUDE.md` imports it for Claude Code. |
| Skills | `.agents/skills/<name>/SKILL.md` | Codex scans `.agents/skills`; `.claude/skills/<name>` is a symlink to the same folder. A skill that only runs when asked sets `disable-model-invocation: true` for Claude Code and `policy.allow_implicit_invocation: false` in `agents/openai.yaml` for Codex. |
| Reviewer agents | `.codex/agents/<name>.toml` | Codex loads the TOML; `scripts/sync_claude_agents.py` generates `.claude/agents/<name>.md`. |
| Instructions | `.agents/instructions/` | Both read the linked files from the tables below. |
| Setup | `scripts/setup.sh` | Codex's local environment and Claude Code's cloud session-start hook both run it. |
| Codex review from Claude Code | `.claude/settings.json` declares the `codex@openai-codex` plugin, pinned. A session ending in the same checkout stops a running review. | Claude Code only; Codex is the reviewer. |
| MCP servers | `.mcp.json` and `.codex/config.toml` | Claude Code reads `.mcp.json`; Codex reads `.codex/config.toml` in a trusted project. Keep both lists the same. |
| Edit and shell hooks | `scripts/agent_hooks.py` | Claude Code registers it in `.claude/settings.json`; Codex registers it in `.codex/hooks.json` for `apply_patch` and `Bash` in a trusted project. |

When adding a skill, create a matching relative symlink in `.claude/skills/`.
When changing a reviewer, edit its TOML file and run
`uv run --locked python scripts/sync_claude_agents.py`.
`tests/test_agent_tooling.py` fails when the symlinks or generated reviewers drift,
or when a reviewer is missing from the review routing or the cross-review skill.
In both tools, the `guard` hook blocks hand edits to generated reviewers,
lockfiles, `.env` files, private collector output, and vendored Archify sources,
and the `tidy` hook runs Ruff or ESLint on each edited file. It reports unused
imports and variables instead of deleting them, since a later edit may use them.
The `hosted` hook denies hosted writes from a shell: `supabase db push`,
`migration repair`, `config push`, remote `migration list`, `migration up`,
`down`, `squash`, `db reset`, and `db query` without `--read-only`, plus Vercel
production deploys, `redeploy`, `promote`, and `rollback`. After Ben approves
one of them, run that one write by itself, ending its line with
`# hosted-write-approved`; never add it
without his approval. The hook does not see MCP connector tools, `bash -c`
strings, or scripts, so the approval rule still applies there. Codex runs a new
or changed hook only after you trust it in `/hooks`.
Change the protected list in `scripts/agent_hooks.py` with its tests in
`tests/test_agent_hooks.py`. Add new automation for both tools, and keep a
Claude Code-only or Codex-only piece only when the other tool has no equivalent.
Keep skill and instruction wording tool-neutral unless a step only applies to
one tool, and then name the tool.

## Working with another agent

Codex (in the Codex app or ChatGPT) and Claude Code both work in this
repository for the same owner. Neither tool sees the other's chat history, so
everything the other agent needs lives in the repository and on GitHub.

By default, Claude Code implements changes and Codex reviews them. If Claude
Code runs out of usage and the owner hands the task to Codex, Codex resumes
implementation from the existing branch, PR, and task checklist.

1. **Shared plan.** The checklists in `tasks/` are the plan. Use the checklist
   the user names; otherwise use the active
   [pilot checklist](tasks/intraday-pilot-todo.md). Record progress, results,
   and next steps there, not only in chat.
2. **Pick work.** Unless the user names a task, take the first task whose
   acceptance criteria are still unchecked, whose dependencies are done, and
   that nobody has claimed.
3. **Check claims first.** Fetch `origin`, then look for the task in open pull
   requests, in `claude/` and `codex/` branches, and in `**Claimed by:**` lines
   on `main`. If anyone holds it, pick another task or ask the user.
4. **Claim before working.** Start the branch from updated `main`. Add
   `**Claimed by:** <agent> on <branch>` under the task heading as the first
   commit, push, and open a draft PR whose body names the task file and task.
   The draft PR is the claim the other agent sees. Remove the line when the task
   is done or released. The [claim-task](.agents/skills/claim-task/SKILL.md)
   skill walks through steps 2 to 4.
5. **One task, one branch, one PR.** Use the `<agent>/<type>/<description>`
   branch from your own tool. Any number of PRs may be open, but each covers
   one claimed task. Never push to the other agent's branch unless the user
   hands that task over.
   If both PRs must change the same file, finish and merge one first.
6. **Cross-review.** Before the owner merges, each agent reviews changes
   authored by the other. After a handoff, pass the existing PR number to
   the review skill so the outgoing agent can review the incoming agent's
   changes. Use `ponytail-review` and the [review routing](#review-routing),
   then post the findings as a PR comment because both agents push under the
   owner's GitHub account and cannot approve. The author fixes or answers each
   finding. The [cross-review](.agents/skills/cross-review/SKILL.md) skill
   walks through this step.
   Only a blocker holds up a merge: a bug that a normal, documented run hits,
   such as wrong or stale results, lost data, a security hole, or broken
   tests or CI. A finding that needs misuse or hand-edited files, and any nit,
   goes on the PR's follow-up list. Use an adversarial review for the plan
   and a normal review for the code, and stop after three review rounds; then
   ask the owner before starting another.
   Leftovers become tasks. After the second round, run another only to check a
   blocker fix. Every other finding still open, nits included, and any a later
   round raises, goes under a `Task: PR <number> review follow-ups` heading in
   the [task checklist](tasks/todo.md), with a line in the
   [review follow-up plan](tasks/plan.md#review-follow-ups). Add both in the
   reviewed PR; they are claimed and finished like any other task. A blocker is
   never deferred. A PR that changes only
   documentation, such as Markdown, task notes, or comments, skips this
   review. A plan for code work still gets its adversarial review. If the
   reviewing agent is unavailable, the author runs one self-review and
   records its scope and result in the PR.
   A review covers only the commit it ran on. After the first review, request
   a fresh review of the new head right after each push. When Codex is the
   reviewer, put `@codex review` in a PR comment. When Claude Code is the
   reviewer, have it run `cross-review` on the PR again. Each fresh review
   counts toward the three-round limit. A commit that only changes
   documentation, such as a claim line or a follow-up task, needs none.
7. **Hand off in writing.** Before transferring a task, push the work and
   record the last pushed commit, remaining work, checks run and their results,
   and the next step in a PR comment. Update the task checklist with the status
   and next step. If the outgoing agent stops before completing the handoff,
   the incoming agent checks the available checkout for unpushed commits and
   uncommitted edits before resuming and records any work it could not verify.
   On an owner-authorized handoff, update `**Claimed by:**` in the task
   checklist to name the incoming agent and keep the existing branch and PR.
   The owner squash-merges. After a merge, both agents start new work from
   updated `main`.

## Keeping plans and checklists current

A fact has one home. Link to it from everywhere else instead of copying it.

| Fact | Where it lives |
| --- | --- |
| Priorities, plans, and review history | `tasks/` (long plans and their reviews in `tasks/plans/<task>/`) |
| What is done and what is next | The matching checklist in `tasks/` |
| Who holds a task | The `**Claimed by:**` line and its draft PR |
| Live revisions, hosted setup, and rollbacks | [Production deployment history](tasks/deployment-history.md) |
| Private collector evidence | The [hosted evidence record](tasks/provider-experiments.md#record-hosted-collector-evidence) |
| Cross-session context, such as Ben's preferences | Project memory, never a plan or a status |

The project's shared files folder holds only inputs and private data, such as
S&P snapshots, and short pointers to the files above. Do not keep a second copy
of a plan or checklist there or in chat; chat history is not a record.

An event that is not a PR still changes the facts. Hosted setup (Supabase,
Hostless, Vercel), a deploy, a collector switch, a branch cleanup, and an owner
acceptance all count. When an agent or Ben finishes one, the agent opens a
small docs-only PR that logs it in the deployment history and ticks or fixes the
checklist and plan lines it affects, or adds those edits to the next open PR
for that task. A thread is not done until that PR is merged. Docs-only PRs skip
Codex review. The
[record-hosted-event](.agents/skills/record-hosted-event/SKILL.md) skill walks
through these steps and runs only when asked.

Changing a Hostless setting redeploys the collector worker, and a restart during
market hours loses the rest of that day, so ask for it before 9:20 AM or after
4 PM ET. Record a migration applied in the SQL editor in the hosted ledger too,
with the owner's approval. Private storage has held real prices since December
14, so a hosted check reports only counts and times. Its first full session ran
sweeps close to the 300-second limit (see the deployment history). To check the
hosted stale label outside market hours, move only the browser's `Date.now`.

An S&P 500 list change also needs its company names and sectors in private
storage; see
[Load company names and sectors](tasks/provider-experiments.md#load-company-names-and-sectors).

A weekly audit (Mondays, 8:35 AM ET) compares `tasks/` and the deployment history
with merged PRs and open branches, and opens a docs-only PR only when it finds
something stale.

## Project context

Read `README.md`, `pyproject.toml`, and `.github/workflows/` before making changes.
Keep [project priorities](tasks/plan.md) and the [task checklist](tasks/todo.md)
current as work progresses.
See the [subagent rollout](tasks/plan.md#stock-vision-subagent-rollout) for
review scopes, the collector pilot, and the offline evaluation.
The [review and verification plan](tasks/plan.md#review-and-verification-work)
sets the order for the hosted evidence, PR template, labels, and routing work.
For an explicit collector reviewer trial, use the [offline evaluation](tasks/provider-experiments.md#evaluate-the-collector-reviewer).

Before changing or reviewing the code, read the rules for its area. They are
part of this file:

- [Screener and public sample app](.agents/instructions/screener.instructions.md):
  the API, `frontend/`, and both deployed pages.
- [Private collector and storage](.agents/instructions/private-collector.instructions.md):
  the collector, private storage, `supabase/`, and their runbooks.

## Setup and dependencies

Run commands from the repository root. Use uv and follow the Python version in
`.python-version` and `project.requires-python`.
Keep npm's lockfile with frontend dependency changes. `npm audit` was clean on
2026-12-13; record any new warning in [the task checklist](tasks/todo.md).
Dependabot (`.github/dependabot.yml`) covers `/frontend` npm, root uv, and
GitHub Actions weekly, with minor and patch bumps grouped and a seven-day
cooldown. zizmor checks the workflows in the Checks job; pin each new action to a
commit. Keep its commit
prefixes Conventional and the `dependabot/<ecosystem>/` branch allowance in
`scripts/check_branch.py` in step with its ecosystems. Merge a Dependabot PR
only after its checks pass, like any other PR. CodeQL (`.github/workflows/codeql.yml`)
is advisory; do not add dependency review, which is not free on the Free plan.
Keep `.editorconfig` in step with `[tool.ruff]` in `pyproject.toml`: 100-column
Python lines, 4-space Python, TOML and SQL, 2-space everything else, and LF
endings. The frontend has no Prettier, so ESLint and `.editorconfig` set its style.
Keep Python tests in `tests/`. Create modules when the task introduces behavior.

```sh
./scripts/setup.sh
```

The script runs `uv sync --locked`, installs the pre-commit hooks, and runs
`npm --prefix frontend ci` when Node.js 24 or newer is available. Change
dependency setup in that script so every person and agent gets the same steps.

Use `uv run` for project commands, `uv add PACKAGE` for runtime dependencies, and
`uv add --dev PACKAGE` for development tools. Commit `pyproject.toml` and `uv.lock`
together when dependencies change.

## Validation

Keep the vendored Archify Python sources unchanged. Ruff excludes that package
from project lint and formatting, including when pre-commit passes file paths.

markdownlint-cli2 lints Markdown from pre-commit and the Checks job, for Claude
Code and Codex alike. `.markdownlint-cli2.jsonc` holds the disabled rules and
ignored paths: copied skills and `.claude/` are skipped, while the project's own
skills are linted. A new project-owned skill goes in that exception list. Fix a
finding rather than disabling its rule. The hook is pinned by commit SHA in
`.pre-commit-config.yaml`; Dependabot does not bump it, so update it by hand to a
release at least seven days old. Run it alone with
`uv run --locked pre-commit run markdownlint-cli2 --all-files`.

Follow the Ruff configuration in `pyproject.toml`. Before submitting changes:

```sh
uv run --locked ruff check .
uv run --locked ruff format --check .
uv run --locked ty check
uv run --locked zizmor --offline .github
uv run --locked pytest tests
uv run --locked pre-commit run --all-files
```

A `ty` type error fails CI. Fix the type; where code is wrong on purpose, use one
`# ty: ignore[rule]` with its reason. `ty` checks for Linux on every machine.
`uv run --locked pytest tests --cov` is advisory: CI runs it in its own
`continue-on-error` step with a three-minute limit, so the gating test run stays
uninstrumented.

Apply formatting with `uv run ruff format .`. Review hook changes and stage them
before retrying a commit. Run relevant tests when the project has them; report
what ran and what could not be checked. Lint success is not a passing test suite.

## Commits and pull requests

Work on a `<agent>/<type>/<lowercase-kebab-description>` feature branch, where
`<agent>` is `codex` for Codex and `claude` for Claude Code. Preserve
unrelated user edits, and submit changes through pull requests. Validate branch
names with `uv run --locked python scripts/check_branch.py BRANCH`.
Push, create PRs, and merge only within the user's authorization.

When authorized to submit changes, push the branch and open the PR as a draft
without asking the user to review or confirm the push or draft creation. Use a
permitted direct submission route and perform the review and CI checks on the
open draft. If direct submission is blocked, report the blocker and the draft's
actual status. Once the latest commit passes its checks and the change is ready,
mark it ready for review unless the user asked to keep it in draft. Leave
merging to the user.

Use Conventional Commits for commit subjects and PR titles, such as
`feat: add CSV import` or `docs: explain setup`. Always use the
`commit-message-storyteller` skill when available and base messages on the staged
diff.
Apply the label that matches the PR title type, such as `docs` for `docs:`.
Use the [PR template](.github/pull_request_template.md) for the summary,
verification results, and any remaining hosted checks.
Apply **Hosted check pending** when local checks passed and a check in the
hosted environment remains open.

Before every commit, review the staged diff and update both `AGENTS.md` and
`README.md` in the same commit. Record the change in the relevant sections of
each file so agent guidance and user instructions match the committed work.
A claim commit that only adds or removes a `**Claimed by:**` line is exempt;
reviewers should not flag it.
In the same PR, tick the `tasks/` checklist items the change completes and fix
any plan or checklist lines it makes out of date. Record a production change
made outside a PR, such as a deploy or a collector switch, the same way in a
documentation PR.

Every implementation plan must identify commit checkpoints and PR boundaries.
Commit each independently verifiable slice when it passes its checks. Keep a
fix and its regression test together, and give independent tests, tooling,
and documentation their own commits when they stand alone.

Claim each task before opening its PR, as described in
[Working with another agent](#working-with-another-agent). Use the repository
`pr` skill to write the PR body and `create-pr` to publish the branch, open the PR, and verify CI on the latest
commit. Review the scoped diff with `ponytail-review`. Leave merging to the
user. Start every branch from freshly fetched `origin/main`. Avoid stacked PRs.

Build the package with `uv build`. Verify wheel imports in a clean environment
outside the checkout when changing packaging; never add source-path overrides.
For runtime changes, build the image and run `scripts/smoke_container.py`
against the published localhost port using the [Docker runbook](README.md#run-with-docker).

Vercel builds only from `main`, so a PR has no preview until one is made by
hand with the [preview steps](README.md#review-a-hosted-preview).

Gitleaks guards the public repository against private details. `.gitleaks.toml`
extends the default rules with patterns for Supabase and Hostless identifiers,
connection strings with passwords, the writer password, the owner's user id,
ticker lists, and private snapshot files; `scripts/gitleaks.py` runs the pinned
release for the `gitleaks` pre-commit hook and the `secrets` CI job, so it
works the same for Claude Code and Codex. Put patterns there, never real
values, and add a case to `tests/unit/test_gitleaks_rules.py` with each new rule.
A finding is a blocker: remove the value and rotate it if it was real; never
rewrite history or allowlist a real one.

The workflows check Ruff, pytest, Gitleaks, PR branch names, all PR commit messages,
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

## Review routing

During a review in Codex or Claude Code, invoke the matching project reviewer
by name. Choose
by the changed behavior and the evidence needed. Use the collector reviewer
for collector, scheduling, and log-checker changes. Add another reviewer
only for a distinct verification question. Unrelated changes use regular
review. Invocation happens during the agent's review.

| Changed behavior | Reviewer | Evidence to supply |
| --- | --- | --- |
| Collector scheduling, execution, or session logs | `stock-vision-collector-reviewer` | Scoped diff, runbook, and offline checker results for outcomes, gaps, and restart summaries. |
| Ticker universes, bar freshness, or price completeness | `stock-vision-market-data-reviewer` | Dated source comparisons, aggregate coverage, or synthetic ticker and bar fixtures. |
| Durable snapshot writes, retention, or recovery | `stock-vision-data-engineering-reviewer` | Scoped write and read paths, validation cases, and failure or restart test results. |
| Public/private routing, source boundaries, or authentication | `stock-vision-architecture-reviewer` | App composition, route maps, and offline isolation or access tests. |
| Screener keyboard, focus, labels, or announcements | `stock-vision-accessibility-reviewer` | Affected UI and keyboard results, screenshots, or accessibility-tree excerpts. |
| Setup, deployment, or recovery runbooks | `stock-vision-documentation-reviewer` | Changed instructions, owning commands, and verification or hosted evidence. |
| A fix or new behavior and the tests that cover it | `stock-vision-test-gap-reviewer` | Scoped diff, added or changed tests, and the regression test's failing and passing runs. |
| Secrets, credentials, auth, hosted configuration, workflows, or dependencies | `stock-vision-security-reviewer` | Scoped diff, changed configuration and lockfile entries, and redacted scan or test output. It labels findings blocker, should-fix, or nit. |

Start each specialist with a clean child context and one question. Follow the
[offline handoff](tasks/provider-experiments.md#hand-off-a-collector-review).
The parent supplies redacted evidence, performs browser and command checks,
verifies findings, and owns the PR and its latest-commit checks. Keep offline,
hosted, and authorization evidence distinct. Ask each reviewer for findings,
supporting evidence, and verification gaps.

## Current documentation

Use Context7 MCP for library, framework, SDK, API, CLI, and cloud-service
documentation, including setup, syntax, configuration, and library-specific bugs.
Prefer Context7 over web search even for familiar APIs.
The project MCP files also add the Vercel server for deployments, runtime logs,
and errors behind the [hosted preview checks](README.md#review-a-hosted-preview).
The Playwright server (`@playwright/mcp`, pinned) drives a browser for UI work:
use it to look at the running app, and keep `frontend/tests/` as the checks CI runs.
It starts in an isolated profile, so never use it on a site that needs a login.
It has been confirmed in both tools on the owner's Windows PC with plain `npx`.
See the [UI tooling plan](tasks/plans/ui-tooling/plan.md).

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
| Claim a checklist task before starting it | [claim-task](.agents/skills/claim-task/SKILL.md) |
| Log a deploy, migration, collector switch, or acceptance | [record-hosted-event](.agents/skills/record-hosted-event/SKILL.md) |
| Plan a multi-file refactor before implementation | [refactor-plan](.agents/skills/refactor-plan/SKILL.md) |
| Repair imports, paths, or links after a file move | [repair-moved-file-references](.agents/skills/repair-moved-file-references/SKILL.md) |
| Name, validate, or create a branch | [conventional-branch](.agents/skills/conventional-branch/SKILL.md) |
| Write a commit message | [commit-message-storyteller](.agents/skills/commit-message-storyteller/SKILL.md) |
| Review code/configuration changes | [ponytail-review](.agents/skills/ponytail-review/SKILL.md) |
| Review the other agent's PR before the owner merges | [cross-review](.agents/skills/cross-review/SKILL.md) |
| Prepare a PR body or submission | [pr](.agents/skills/pr/SKILL.md), [create-pr](.agents/skills/create-pr/SKILL.md) |
| Build or modify frontend UI | [frontend-ui-engineering](.agents/skills/frontend-ui-engineering/SKILL.md) |
| Browser HTML/CSS/JavaScript behavior | [modern-web-guidance](.agents/skills/modern-web-guidance/SKILL.md); use bundled guides first |
| React component implementation or review | [react-best-practices](.agents/skills/react-best-practices/SKILL.md); apply React/Vite-relevant rules |
| Debug a browser flow interactively | [playwright](.agents/skills/playwright/SKILL.md); use the frontend verification guide for automated tests |
| Configure or troubleshoot dependency updates in GitHub | [dependabot](.agents/skills/dependabot/SKILL.md) |
| Supabase products, CLI, or MCP work | [supabase](.agents/skills/supabase/SKILL.md); hosted writes still need the owner's approval |
| SQL, schema, or migration changes | [supabase-postgres-best-practices](.agents/skills/supabase-postgres-best-practices/SKILL.md) |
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
