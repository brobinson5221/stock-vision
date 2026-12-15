# Plans, checklists, and records

Project rules moved from [AGENTS.md](../../AGENTS.md), and binding the same way.
Read them before changing anything in `tasks/`, or after a deploy, migration, setting change, or acceptance.

A fact has one home. Link to it from everywhere else instead of copying it.

| Fact | Where it lives |
| --- | --- |
| Priorities, plans, and review history | `tasks/` (long plans and their reviews in `tasks/plans/<task>/`) |
| What is done and what is next | The matching checklist in `tasks/` |
| Who holds a task | The `**Claimed by:**` line and its draft PR |
| Live revisions, hosted setup, and rollbacks | [Production deployment history](../../tasks/deployment-history.md) |
| Private collector evidence | The [hosted evidence record](../../tasks/provider-experiments.md#record-hosted-collector-evidence) |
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
[record-hosted-event](../skills/record-hosted-event/SKILL.md) skill walks
through these steps and runs only when asked.

Changing a Hostless setting redeploys the collector worker, and a restart during
market hours loses the rest of that day, so ask for it before 9:20 AM or after
4 PM ET. Record a migration applied in the SQL editor in the hosted ledger too,
with the owner's approval. Private storage has held real prices since December
14, so a hosted check reports only counts and times. Its first full session ran
sweeps close to the 300-second limit (see the deployment history). To check the
hosted stale label outside market hours, move only the browser's `Date.now`.

A weekly audit (Mondays, 8:35 AM ET) compares `tasks/` and the deployment history
with merged PRs and open branches, and opens a docs-only PR only when it finds
something stale.

## Where plans live

Keep [project priorities](../../tasks/plan.md) and the [task checklist](../../tasks/todo.md)
current as work progresses.
See the [subagent rollout](../../tasks/plan.md#stock-vision-subagent-rollout) for
review scopes, the collector pilot, and the offline evaluation.
The [review and verification plan](../../tasks/plan.md#review-and-verification-work)
sets the order for the hosted evidence, PR template, labels, and routing work.
For an explicit collector reviewer trial, use the [offline evaluation](../../tasks/provider-experiments.md#evaluate-the-collector-reviewer).
