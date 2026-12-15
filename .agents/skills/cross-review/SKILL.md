---
name: cross-review
description: Review the other coding agent's pull request before the owner merges it, choosing project reviewers from the changed paths and posting the findings as one PR comment. Use when asked to cross-review, review the Codex PR, or review the Claude PR.
disable-model-invocation: true
---

# Cross-review a pull request

Follow step 6 of [Working with another agent](../../instructions/collaboration.instructions.md).
Review changes authored by the other agent. Both agents push under the
owner's GitHub account and cannot approve, so the review is a
PR comment. Because it posts to GitHub, neither agent starts it on its own:
`disable-model-invocation` covers Claude Code (`/cross-review`) and
`agents/openai.yaml` covers Codex (`$cross-review`).

A review covers only the commit it ran on. When the author pushes more commits
after a review, review the new head again (step 1 onward) before the owner
merges, and say which commit you reviewed. When Codex is the reviewer, the
author requests it in a PR comment with `@codex review`. Each repeat counts
as a round toward the limit of three in step 6 of
[Working with another agent](../../instructions/collaboration.instructions.md).

## 1. Load the PR

For a handoff, use the existing PR number and read the handoff comment to
identify the changes the other agent authored. Otherwise use the PR number
the user gave or list open PRs from the other agent's prefix and ask which one
when there is more than one. If the PR changes only documentation, such as
Markdown, task notes, or comments, stop and say it needs no cross-review.

```sh
gh api 'repos/{owner}/{repo}/pulls?state=open&per_page=100' --jq '.[] | "\(.number) \(.head.ref) \(.title)"'
git fetch origin main <head-branch>
git diff origin/main...origin/<head-branch> --stat
```

Read the PR body, the task it names in `tasks/`, and earlier review comments.
Review the head branch without pushing to it.

## 2. Route by changed paths

Always run the [ponytail-review](../ponytail-review/SKILL.md) skill on the
scoped diff. Then add a project reviewer from the
[review routing](../../../AGENTS.md#review-routing) table only for a distinct
question the diff raises:

| Changed paths | Reviewer |
| --- | --- |
| `scripts/public_session.py`, `scripts/check_collector_log.py`, collector scheduling | `stock-vision-collector-reviewer` |
| Ticker manifests, `scripts/prepare_sp500.py`, `scripts/refresh_sp500.py`, bar freshness | `stock-vision-market-data-reviewer` |
| Snapshot writes, retention, or recovery | `stock-vision-data-engineering-reviewer` |
| `src/stock_vision/main.py`, routes, source boundaries, authentication | `stock-vision-architecture-reviewer` |
| `frontend/src/` keyboard, focus, labels, announcements | `stock-vision-accessibility-reviewer` |
| README runbooks, `tasks/` setup or recovery steps | `stock-vision-documentation-reviewer` |
| A fix or new behavior in `src/`, `scripts/`, or `frontend/src/` | `stock-vision-test-gap-reviewer` |
| Secrets or credential handling, `frontend/vercel.json`, `Dockerfile*`, `.github/workflows/`, auth, or dependency manifests and lockfiles | `stock-vision-security-reviewer` |

Give each reviewer a clean context, one question, and the redacted evidence it
asks for. Run the commands, tests, and browser checks yourself, and verify each
reviewer finding against the code before keeping it.

## 3. Post one comment

Post a single PR comment with the verified findings, most severe first. Mark a
finding as a blocker only when a normal, documented run hits it; list misuse
cases and nits as follow-ups. For each
one give the file and line, what breaks, the evidence, and the smallest fix.
Then list what you could not verify. Say plainly when you found nothing.

```sh
gh api repos/{owner}/{repo}/issues/<number>/comments -F body=@review.md
```

End the comment with a line naming the reviewing agent, such as
`Reviewed by Claude Code` or `Reviewed by Codex`, and add any footer your tool
requires. Report the comment link to the user. The PR's author fixes or answers
each finding; the owner merges.
