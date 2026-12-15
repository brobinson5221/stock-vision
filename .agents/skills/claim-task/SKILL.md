---
name: claim-task
description: Claim the next free task from a tasks/ checklist before starting work, so the other coding agent can see it. Use when asked to claim, pick up, or start the next task, or before beginning unclaimed checklist work. Pushes a branch and opens a draft PR.
disable-model-invocation: true
---

# Claim a task

Follow [Working with another agent](../../instructions/collaboration.instructions.md).
A claim is a pushed branch plus a draft PR that names the task. It is how Codex
and Claude Code avoid doing the same work. Because it pushes, neither agent
starts it on its own: `disable-model-invocation` covers Claude Code
(`/claim-task`) and `agents/openai.yaml` covers Codex (`$claim-task`).

## 1. Choose the checklist and task

Use the checklist and task the user named. Otherwise use the active
[pilot checklist](../../../tasks/intraday-pilot-todo.md) and take the first task
whose acceptance criteria are still unchecked and whose dependencies are done.

## 2. Check for an existing claim

```sh
git fetch origin --prune
git branch -r --list 'origin/claude/*' 'origin/codex/*'
git grep -n '\*\*Claimed by:\*\*' origin/main -- tasks/
gh api 'repos/{owner}/{repo}/pulls?state=open&per_page=100' --jq '.[] | "\(.number) \(.head.ref) \(.title)"'
```

The task is taken if a `**Claimed by:**` line sits under it on `main`, or an
open PR or a `claude/` or `codex/` branch names it. Read the PR bodies when a
title is unclear. If it is taken, move to the next free task, or ask the user
when they named that task.

## 3. Branch from updated main

Name the branch with the [conventional-branch](../conventional-branch/SKILL.md)
skill, using your own agent prefix, and validate it:

```sh
uv run --locked python scripts/check_branch.py <agent>/<type>/<description>
git switch -c <agent>/<type>/<description> origin/main
```

## 4. Commit and push the claim

Add one line directly under the task heading:

```markdown
**Claimed by:** <Codex or Claude Code> on `<branch>`
```

Commit only that line as the branch's first commit, with a subject such as
`chore: claim <short task name>`, following the
[commit-message-storyteller](../commit-message-storyteller/SKILL.md) skill. Then
push with `git push -u origin <branch>`.

## 5. Open the draft PR

Open a draft PR against `main` whose title is the Conventional Commit title for
the finished work and whose body names the task file and task heading. Use the
[PR template](../../../.github/pull_request_template.md) and mark verification as
pending. With the GitHub CLI:

```sh
gh api repos/{owner}/{repo}/pulls -f title='<type>: <summary>' -f head='<branch>' \
  -f base=main -F draft=true -f body='<body naming tasks/<file>.md and the task>'
```

Report the task, branch, and PR link to the user, then start the work.

## Release or finish

When the task is done or released, remove the `**Claimed by:**` line in the same
PR. For an owner-authorized transfer, follow step 7 of the shared workflow and
update the existing claim on the same branch and PR.
