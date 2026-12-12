---
name: record-hosted-event
description: Log a deploy, hosted migration, collector switch, branch cleanup, or owner acceptance in a small docs-only PR. Use when asked to record a hosted event or a step taken outside a PR. Pushes a branch and opens a PR.
disable-model-invocation: true
---

# Record a hosted event

[Keeping plans and checklists current](../../../AGENTS.md#keeping-plans-and-checklists-current)
requires this after any event that is not a PR, such as Supabase, Hostless, or
Vercel setup, a deploy, a collector switch, a branch cleanup, or an owner
acceptance. Because this skill pushes, neither agent starts it on its own:
`disable-model-invocation` covers Claude Code (`/record-hosted-event`) and
`agents/openai.yaml` covers Codex (`$record-hosted-event`).

It only records. It never deploys, migrates, or changes a hosted service.

## 1. Collect the facts

Get each of these from the person, a command you ran, or the service dashboard.
Write "pending" for what nobody has verified; never infer a result.

- Date of the check in ET, and the service.
- Live revision. For a hosted migration, the migration file name.
- What the hosted check showed, using aggregates only.
- Rollback target.
- Whether the owner accepted something the automated verdict did not.

Keep user ids, passwords, DSNs, tokens, and ticker lists out of the record.

## 2. Find the branch

If an open PR already covers this task, add the edits there, on your own tool's
branch only. Otherwise start from updated `main`:

```sh
git status --short
git fetch origin
git switch -c <agent>/docs/record-<event> origin/main
```

Stop and ask if `git status` lists changes that are not yours.

## 3. Write it once

| Fact | Where |
| --- | --- |
| Production or hosted Supabase change | A row in the [deployment history](../../../README.md#production-deployment-history) |
| Collector session evidence | The [hosted evidence record](../../../tasks/provider-experiments.md#record-hosted-collector-evidence) |
| Done or next | The matching checklist in [tasks/](../../../tasks/) |

A fact has one home, so link to it from other places. Search `tasks/`,
`README.md`, and `AGENTS.md` for lines the event makes out of date, such as
"pending" or "has not run", and fix them.

## 4. Commit and open the PR

Every commit updates both `README.md` and `AGENTS.md`, so change the line in
each that the event affects. Then check, commit, and open the PR:

```sh
git diff --check
uv run --locked python scripts/check_branch.py <branch>
```

Use the [create-pr](../create-pr/SKILL.md) skill with a `docs:` title and the
`docs` label. A docs-only PR skips the Codex review. Leave merging to the owner,
and report the PR link; the task is not done until it is merged.
