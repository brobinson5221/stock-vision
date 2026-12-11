# UI tooling plan for Claude Code and Codex

Status (updated 2026-12-11): Ben installed Plannotator on his PC on 2026-12-10;
Playwright MCP was added to the shared MCP files in the `claude/chore/playwright-mcp`
PR (pinned 0.0.87); it still needs Ben's try-out on his PC. Ben confirmed it works in Codex. The axe check is in the `claude/test/axe-accessibility-check` PR. The Task 8 private
screener page (PR #88) shipped without them, so start the rest when the next
UI task begins. Written 2026-12-10.

## The short version

| Tool | What it gives you | Cost | Verdict |
| --- | --- | --- | --- |
| Playwright MCP (`@playwright/mcp`, Microsoft) | Lets Claude and Codex open the app in a real browser, click around, read the page, take screenshots | Free (Apache-2.0) | **Adopt**, shared in the repo for both agents |
| Plannotator (`backnotprop/plannotator`) | Opens an agent's plan or diff in your browser so you can mark it up and send notes back | Free (MIT/Apache) | **Try on your PC only**, not in the repo |
| axe accessibility check (`@axe-core/playwright`) | Fails the e2e test when the screener has accessibility problems | Free | **Adopt** as a small PR |
| Playwright screenshot comparison (`toHaveScreenshot`) | Fails CI when the page looks different from an approved picture | Free, already installed | **Adopt later**, once the UI settles |
| Design skills already on hand | UI build and review guidance | Free | **Use**, nothing to install |
| Chrome DevTools MCP, Lighthouse CI, Storybook, Figma | Overlap with the above or need designs/components we don't have | Free to paid | **Skip for now** |

## 1. Playwright MCP

**What it does.** An MCP server that starts a browser and gives the agent tools
like "go to this page", "click", "type", "take a snapshot of the page", "take a
screenshot", "read console errors". It's for the agent checking its own UI
work by hand. It doesn't replace the `frontend/tests/screener.spec.ts` e2e test
that CI runs.

**Checked in the current docs (Context7, playwright-mcp README):**
- Needs Node.js 20+. The repo already wants Node 24 for the frontend.
- Claude Code: `claude mcp add playwright npx @playwright/mcp@latest`.
- Codex: `[mcp_servers.playwright]` with `command = "npx"` and
  `args = ["@playwright/mcp@latest"]` in `config.toml`.
- Useful flags: `--isolated` (browser profile kept in memory, no saved logins),
  `--headless`, `--output-dir` (where screenshots go).
- Microsoft's own note: for coding agents, the Playwright **CLI plus a skill**
  uses fewer tokens than the MCP. The repo already has that skill
  (`.agents/skills/playwright`, uses `playwright-cli`). So the MCP is an extra,
  for longer click-through sessions, not the only way.

**How it fits the repo.** Both MCP files hold only `url` servers today, and
`tests/test_agent_tooling.py` compares just the URLs. Playwright MCP is a local
(`command`) server, so that test needs to compare `command` and `args` too.

Planned entries (pin a version instead of `@latest`, so a new release can't
change behavior without a PR):

```jsonc
// .mcp.json
"playwright": {
  "type": "stdio",
  "command": "npx",
  "args": ["-y", "@playwright/mcp@<pinned>", "--isolated", "--output-dir", "dist/playwright-mcp"]
}
```

```toml
# .codex/config.toml
[mcp_servers.playwright]
command = "npx"
args = ["-y", "@playwright/mcp@<pinned>", "--isolated", "--output-dir", "dist/playwright-mcp"]
```

**Windows (your PC) caveat, needs a real check.** Native Windows often needs
`cmd /c npx ...` instead of plain `npx` for local MCP servers (reported for
Claude Code; not confirmed either way for Codex). A shared file with `cmd /c`
would break cloud sessions, which run Linux. Plan: keep plain `npx` in the
shared files, try it on your PC, and only if it fails add a personal override
with the same name (`claude mcp add --scope local playwright -- cmd /c npx -y
@playwright/mcp@<pinned> --isolated`). Codex's override would go in
`~/.codex/config.toml`; check which file wins before relying on it.

Also: your Claude desktop app already has a Playwright plugin turned on. Check
for a duplicate before adding a second one.

**Risks.**
- Runs code: `npx` downloads and runs the package. Pinning the version limits it.
- Downloads binaries: uses your installed Chrome by default; if missing,
  `npx @playwright/mcp install-browser chromium` downloads one (~150 MB).
- The agent can visit any site. `--isolated` keeps your logins out of it.
  The origin allow-list option is not a security boundary per the docs.
- Telemetry: none documented.

## 2. Plannotator

**What it does.** When an agent finishes a plan, it opens in your browser. You
highlight parts, leave comments, then approve or send it back. Also
`/plannotator-review` (review the current diff like a PR) and
`/plannotator-annotate <file>`. Version 0.29.27 as of Dec 9, 17k stars, very
active (many commits a day, so it changes fast).

**Install (from the README, checked today).** You run these, on your PC:
1. Read the script first, then install a pinned version in PowerShell:
   `& ([scriptblock]::Create((irm https://plannotator.ai/install.ps1))) -Version vX.Y.Z`
   (or add `--minimal` for just the binary, no auto-setup).
2. Claude Code: `/plugin marketplace add backnotprop/plannotator`, then
   `/plugin install plannotator@plannotator`, then restart.
3. Codex: on macOS/Linux it's automatic. **On native Windows, Codex hooks are
   experimental and the installer prints manual steps.** Without them you still
   get `$plannotator-review`, `$plannotator-annotate`, `$plannotator-last`.

**Settings to turn on first** (user environment variables):
- `DO_NOT_TRACK=1` stops the daily anonymous ping and usage totals.
- `PLANNOTATOR_SHARE=disabled` stops share links (large ones upload to their server).
- `PLANNOTATOR_AI=disabled` stops its built-in "Ask AI" and review agents.

**Risks.**
- `irm ... | iex` runs a remote script with your permissions. Read it, pin the version.
- It edits Claude and Codex settings (hooks, skills, commands). Undo with
  `plannotator uninstall`.
- It only works where the agent runs on your PC. **Claude threads in this
  project run in the cloud, so they won't use it.** It helps with Claude Code
  or Codex sessions you run locally.
- Fast-moving project, so updates may change behavior.

**Why not in the repo.** It's a personal review tool, it installs per machine,
and a repo hook would fire for every session. Just mention it in AGENTS.md as an
optional local tool.

## 3. Other candidates

**axe accessibility check (adopt).** Add `@axe-core/playwright` as a frontend
dev dependency and one check in `screener.spec.ts` that fails on serious
violations. Runs in the existing CI e2e job, no new service. Pairs with the
`stock-vision-accessibility-reviewer`. Risk: a new npm package (Deque, widely used).

**Screenshot comparison (adopt later).** Playwright's built-in
`expect(page).toHaveScreenshot()`. Nothing new to install. Fonts render
differently on Windows and Linux, so approved pictures have to be made in CI's
Linux (or the Docker image), never on your PC. Wait until the layout stops
changing every day, or it will fail all the time.

**Skills already here (use).** In the repo for both agents:
`frontend-ui-engineering`, `react-best-practices`, `modern-web-guidance`,
`playwright`. `PRODUCT.md` is the brief. Claude also has UI review plugins in
this account (`ui-design-review`, `ui-consistency`, `design`), but those are
Claude-only, so treat them as extra checks and not the shared process.

**Skip for now.**
- Chrome DevTools MCP (Google): mostly overlaps with Playwright MCP. Look again
  only for performance tracing.
- Lighthouse CI: performance scores are noisy, and AGENTS.md keeps noisy checks
  advisory. Maybe later.
- Storybook: worth it with many components; the app has a handful.
- Figma MCP: only if you start designing in Figma.

## Order and who does what

1. **Start trigger:** the first UI task gets claimed.
2. **PR 1, Claude** (`claude/chore/playwright-mcp`): add Playwright MCP to both
   files, extend the matching test to `command`/`args`, update AGENTS.md and
   README. It changes a test, so Codex reviews it (max 3 rounds).
3. **You, on your PC:** pull main, trust the project in Codex, approve the
   server in Claude Code, ask each agent to open the local app and take a
   snapshot. Tell me if `npx` fails on Windows and I'll write the override.
4. **You, optional:** install Plannotator with the three settings above. Try it
   in Claude Code first; do the Codex manual steps only if you like it.
5. **PR 2, Claude:** axe check in the e2e test (code, so Codex reviews).
6. **PR 3, later:** screenshot baselines made in CI.
7. **Docs-only follow-ups** (for example the AGENTS.md line about Plannotator)
   skip Codex review.

Everything here is free. The only downloads are npm packages, a browser if
Chrome is missing, and the Plannotator binary.
