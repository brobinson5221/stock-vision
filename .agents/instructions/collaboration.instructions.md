# Working with another agent

Project rules moved from [AGENTS.md](../../AGENTS.md), and binding the same way.
Read them before claiming a task, reviewing a PR, or handing work over.

Codex (in the Codex app or ChatGPT) and Claude Code both work in this
repository for the same owner. Neither tool sees the other's chat history, so
everything the other agent needs lives in the repository and on GitHub.

By default, Claude Code implements changes and Codex reviews them. If Claude
Code runs out of usage and the owner hands the task to Codex, Codex resumes
implementation from the existing branch, PR, and task checklist.

1. **Shared plan.** The checklists in `tasks/` are the plan. Use the checklist
   the user names; otherwise use the active
   [pilot checklist](../../tasks/intraday-pilot-todo.md). Record progress, results,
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
   is done or released. The [claim-task](../skills/claim-task/SKILL.md)
   skill walks through steps 2 to 4.
5. **One task, one branch, one PR.** Use the `<agent>/<type>/<description>`
   branch from your own tool. Any number of PRs may be open, but each covers
   one claimed task. Never push to the other agent's branch unless the user
   hands that task over.
   If both PRs must change the same file, finish and merge one first.
6. **Cross-review.** Before the owner merges, each agent reviews changes
   authored by the other. After a handoff, pass the existing PR number to
   the review skill so the outgoing agent can review the incoming agent's
   changes. Use `ponytail-review` and the [review routing](../../AGENTS.md#review-routing),
   then post the findings as a PR comment because both agents push under the
   owner's GitHub account and cannot approve. The author fixes or answers each
   finding. The [cross-review](../skills/cross-review/SKILL.md) skill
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
   the [task checklist](../../tasks/todo.md), with a line in the
   [review follow-up plan](../../tasks/plan.md#review-follow-ups). Add both in the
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

## Evidence for each reviewer

| Reviewer | Evidence to supply |
| --- | --- |
| `stock-vision-collector-reviewer` | Scoped diff, runbook, and offline checker results for outcomes, gaps, and restart summaries. |
| `stock-vision-market-data-reviewer` | Dated source comparisons, aggregate coverage, or synthetic ticker and bar fixtures. |
| `stock-vision-data-engineering-reviewer` | Scoped write and read paths, validation cases, and failure or restart test results. |
| `stock-vision-architecture-reviewer` | App composition, route maps, and offline isolation or access tests. |
| `stock-vision-accessibility-reviewer` | Affected UI and keyboard results, screenshots, or accessibility-tree excerpts. |
| `stock-vision-documentation-reviewer` | Changed instructions, owning commands, and verification or hosted evidence. |
| `stock-vision-test-gap-reviewer` | Scoped diff, added or changed tests, and the regression test's failing and passing runs. |
| `stock-vision-security-reviewer` | Scoped diff, changed configuration and lockfile entries, and redacted scan or test output. It labels findings blocker, should-fix, or nit. |

Start each specialist with a clean child context and one question. Follow the
[offline handoff](../../tasks/provider-experiments.md#hand-off-a-collector-review).
The parent supplies redacted evidence, performs browser and command checks,
verifies findings, and owns the PR and its latest-commit checks. Keep offline,
hosted, and authorization evidence distinct. Ask each reviewer for findings,
supporting evidence, and verification gaps.
