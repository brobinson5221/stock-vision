# Plan: block hosted writes from agent shells

AGENTS.md already needs Ben's approval for hosted writes. This makes both agents
stop and say so before running one. It guards against mistakes, not against an
agent that sets out to get around it.

## Steps

1. Add a `hosted` subcommand to `scripts/agent_hooks.py`. It reads
   `tool_input.command`, splits it into shell commands with `shlex` (so quoted
   text such as a commit message is not a command), and exits 2 with a reason
   for a hosted write.
2. Register it on `Bash|PowerShell` in `.claude/settings.json` and on `Bash` in
   `.codex/hooks.json`, run with `uv run --no-project` so a stale lockfile can
   never block every shell command. The script is standard library only.
3. Read hook stdin as bytes, so non-ASCII text on Windows cannot crash the hook
   open.
4. Tests in `tests/test_agent_hooks.py`; README and AGENTS.md lines.

## Blocked

| Command | When |
| --- | --- |
| `supabase db push`, `migration repair`, `config push` | always |
| `supabase migration list`, `migration up`, `migration down`, `migration squash`, `db reset` | with `--remote` or `--linked` |
| `supabase db query` | with `--remote` or `--linked` and no `--read-only` |
| `vercel`, `vercel deploy` | with `--prod`, `--target production` or `--environment production` |
| `vercel redeploy` | always, because it inherits the old deployment's target |
| `vercel promote`, `vercel rollback` | unless only `status` |

A Supabase command whose target is a loopback database URL
(`--remote=postgresql://...@127.0.0.1/...`, `localhost` or `[::1]`, also as
`--db-url`) is allowed: that is the runbook's disposable-database preview.

Launchers count: `npx supabase@3.6.0`, `npm exec`, `pnpm dlx`, `bunx`, `.cmd`
and full paths, env-var prefixes. `--help` is allowed.

## Override

One command at a time: end it with `# hosted-write-approved` after Ben approves
that command. The deny message says so.

## Acceptance

- Every row above is denied from Bash and PowerShell forms, and allowed with the
  marker.
- Local forms, hosted reads from the runbook, and quoted or searched mentions of
  these commands are allowed.
- The runbook's local preview with a loopback URL is allowed, and the hosted
  dry run next to it is denied.
- The settings test changes in the same commit: Codex `PreToolUse` has
  `apply_patch` and `Bash`, `PostToolUse` still only `apply_patch`.
- The other `guard` and `tidy` tests still pass; CI is green.

## Not covered

Hosted writes through MCP connector tools, `bash -c "..."` or
`powershell -Command "..."` strings, and scripts that call the CLIs.

## Commits and PR

One commit: hook, tests, settings, docs, this plan. One PR.
