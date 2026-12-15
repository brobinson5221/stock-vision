# Commits and pull requests

Project rules moved from [AGENTS.md](../../AGENTS.md), and binding the same way.
Read them before branching, committing, or opening or updating a PR.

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
Use the [PR template](../../.github/pull_request_template.md) for the summary,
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
[Working with another agent](collaboration.instructions.md). Use the repository
`pr` skill to write the PR body and `create-pr` to publish the branch, open the PR, and verify CI on the latest
commit. Review the scoped diff with `ponytail-review`. Leave merging to the
user. Start every branch from freshly fetched `origin/main`. Avoid stacked PRs.

Vercel builds only from `main`, so a PR has no preview until one is made by
hand with the [preview steps](../../README.md#review-a-hosted-preview).

The workflows check Ruff, pytest, Gitleaks, PR branch names, all PR commit messages,
and PR titles. Locally validate commits with
`uv run --locked cz check --rev-range origin/main..HEAD` after fetching main.
Use squash merging with the PR title as the commit message. Verify current
rulesets before assuming checks are required.
