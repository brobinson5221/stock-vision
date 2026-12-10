#!/usr/bin/env bash
# Install Stock Vision's locked dependencies. Shared by people, the Codex app's
# local environment, and Claude Code's session-start hook, so every checkout or
# worktree gets the same versions. Safe to run again.
set -euo pipefail

cd "$(dirname "$0")/.."

uv sync --locked

if git rev-parse --git-dir >/dev/null 2>&1; then
  uv run --locked pre-commit install
fi

node_major="$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)"
if [ "$node_major" -ge 24 ] && command -v npm >/dev/null 2>&1; then
  npm --prefix frontend ci --no-audit --no-fund
else
  echo "Skipped frontend dependencies: they need Node.js 24 or newer with npm." >&2
fi
