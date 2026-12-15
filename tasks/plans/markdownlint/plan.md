# Plan: lint Markdown with markdownlint

Goal: one pinned, free linter for the project's own Markdown, the same for
Claude Code, Codex, people and CI, on Windows and Linux.

## Steps

1. `.pre-commit-config.yaml`: add the upstream `DavidAnson/markdownlint-cli2`
   hook, pinned to the commit SHA of v0.24.2 (released 2026-11-20, older than
   the seven-day cooldown). No package is added to `frontend/` or `pyproject.toml`;
   pre-commit installs the hook itself. No `--fix`, so it never edits files.
2. `.markdownlint-cli2.jsonc`: turn off MD013 (long prose and table lines), MD032
   (40 older lists in task logs would need blank lines) and MD041 (`CLAUDE.md`
   must stay `@AGENTS.md`; the PR template starts at `##`). Ignore
   the copied skills under `.agents/skills` (all but the project-written
   `claim-task`, `cross-review` and `record-hosted-event`) and `.claude/**` (generated and
   links). Keep every other default.
3. Fix the real violations by hand: bare `<placeholder>` text that GitHub hides,
   a wrapped line starting with `+` that renders as a list, and a few blank-line
   slips.
4. `.github/workflows/checks.yml`: in the `lint` job, set up Node 24 with the
   same pinned action as the `frontend` job and run
   `uv run --locked pre-commit run markdownlint-cli2 --all-files`.
5. Update `AGENTS.md` and `README.md`. The pin is bumped by hand, like Gitleaks.

## Edge cases

- Passing a file name must still respect the ignores, because pre-commit passes
  staged file names.
- `.editorconfig` keeps trailing spaces in Markdown; MD009 allows two.

## Acceptance

- The hook passes on every tracked Markdown file in scope, on Windows and in CI.
- A bad file (skipped heading level, bare HTML) makes it fail.
- Other checks and tests stay green.

## Commits and PR

One PR: claim and plan, then the hook with its fixes and docs.
