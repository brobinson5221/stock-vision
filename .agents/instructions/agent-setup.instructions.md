# Shared agent setup

Part of [AGENTS.md](../../AGENTS.md) and binding the same way.

| What | Source of truth | How each tool finds it |
| --- | --- | --- |
| Rules | `AGENTS.md` | Codex reads it; `CLAUDE.md` imports it for Claude Code. |
| Skills | `.agents/skills/<name>/SKILL.md` | Codex scans `.agents/skills`; `.claude/skills/<name>` is a symlink to the same folder. A skill that only runs when asked sets `disable-model-invocation: true` for Claude Code and `policy.allow_implicit_invocation: false` in `agents/openai.yaml` for Codex. |
| Reviewer agents | `.codex/agents/<name>.toml` | Codex loads the TOML; `scripts/sync_claude_agents.py` generates `.claude/agents/<name>.md`. |
| Instructions | `.agents/instructions/` | Both read the files linked from `AGENTS.md` and the [guidance index](guidance-index.instructions.md). |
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
lockfiles, `.env` files, and private collector output,
and the `tidy` hook runs Ruff or ESLint on each edited file. It reports unused
imports and variables instead of deleting them, since a later edit may use them.
The `hosted` hook denies hosted writes from a shell: `supabase db push`,
`migration repair`, `config push`, remote `migration list`, `migration up`,
`down`, `squash`, `db reset`, and `db query` without `--read-only`, plus Vercel
production deploys, `redeploy`, `promote`, and `rollback`. The approval steps,
and what the hook cannot see, are under [Always](../../AGENTS.md#always). Codex runs a new
or changed hook only after you trust it in `/hooks`.
`.claude/settings.json` also holds Claude Code-only `ask` rules for hosted
writes and merges that the hook cannot see, and `deny` rules for reading `.env`
files. Codex has no equivalent here. Rules for claude.ai connectors belong in
your user settings, since their tool names differ by account.
Change the protected list in `scripts/agent_hooks.py` with its tests in
`tests/test_agent_hooks.py`. Add new automation for both tools, and keep a
Claude Code-only or Codex-only piece only when the other tool has no equivalent.
Keep skill and instruction wording tool-neutral unless a step only applies to
one tool, and then name the tool.

## Project MCP servers

The project MCP files also add the Vercel server for deployments, runtime logs,
and errors behind the [hosted preview checks](../../README.md#review-a-hosted-preview).
The Playwright server (`@playwright/mcp`, pinned) drives a browser for UI work:
use it to look at the running app, and keep `frontend/tests/` as the checks CI runs.
It starts in an isolated profile, so never use it on a site that needs a login.
See the [UI tooling plan](../../tasks/plans/ui-tooling/plan.md).
The [Graphify](https://app.graphify.com) server answers questions about the indexed code
graph of this repository: where a symbol is, who calls it, what a change touches, and which
tests cover it. Each result names the commit it was built from, so search the checkout for
anything changed since. It can also miss links in unchanged code, so read `coverage.status`
and search the checkout before concluding that a caller or test does not exist. The shared
address ends in `?repo=`, which picks this repository. Its free plan indexes only `README.md` from the documents and allows
10 PR reviews a month, so start one only when the owner asks. What its `remember` and wiki
tools save leaves this machine: keep the
[private values](../../AGENTS.md#always) out of it.
