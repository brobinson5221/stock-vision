# Tooling and validation

Project rules moved from [AGENTS.md](../../AGENTS.md), and binding the same way.
Read them before fixing a bug, adding behavior, or changing dependencies, packaging, lint, tests, or CI.

## Setup and dependencies

Run commands from the repository root. Use uv and follow the Python version in
`.python-version` and `project.requires-python`.
Keep npm's lockfile with frontend dependency changes. `npm audit` was clean on
2026-12-13; record any new warning in [the task checklist](../../tasks/todo.md).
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

## Build and packaging

Build the package with `uv build`. Verify wheel imports in a clean environment
outside the checkout when changing packaging; never add source-path overrides.
For runtime changes, build the image and run `scripts/smoke_container.py`
against the published localhost port using the [Docker runbook](../../README.md#run-with-docker).

## Secrets

Gitleaks guards the public repository against private details. `.gitleaks.toml`
extends the default rules with patterns for Supabase and Hostless identifiers,
connection strings with passwords, the writer password, the owner's user id,
ticker lists, and private snapshot files; `scripts/gitleaks.py` runs the pinned
release for the `gitleaks` pre-commit hook and the `secrets` CI job, so it
works the same for Claude Code and Codex. Put patterns there, never real
values, and add a case to `tests/unit/test_gitleaks_rules.py` with each new rule.
A finding is a blocker: remove the value and rotate it if it was real; never
rewrite history or allowlist a real one.

## Coverage for failures

For each reproducible failure or behavior that needs verification, identify the
expected result and check whether the existing suite enforces it. If coverage
is missing, add the smallest repeatable test or check at the relevant boundary.
For a regression, confirm the check fails before the fix and passes afterward.
For new behavior, verify that the check detects a representative bad result.
Run repeatable checks through the existing CI job when possible. Add a GitHub
Actions step or job when a recurring check needs a distinct command or
environment. Keep noisy performance measurements advisory until a stable
baseline and target exist. Record any verification blocker and follow the
[failure workflow](../../README.md#troubleshoot-and-prevent-regressions).
