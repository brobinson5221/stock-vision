"""Generate Claude Code reviewer agents from the Codex reviewer definitions.

`.codex/agents/*.toml` is the source of truth. Each file becomes
`.claude/agents/<name>.md` with the same name, description, and instructions.
Codex runs these reviewers without a shell, so the Claude copies only get the
read-only Read, Grep, and Glob tools. Run with --check to fail when the
generated files are missing or out of date.
"""

# ruff: noqa: INP001 -- Standalone repository utility, not an application package.
import argparse
import json
import sys
import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE_DIR = ROOT / ".codex" / "agents"
TARGET_DIR = ROOT / ".claude" / "agents"
READ_ONLY_TOOLS = "Read, Grep, Glob"


def render(source: Path) -> tuple[str, str]:
    """Return the target file name and Markdown for one Codex agent file."""
    agent = tomllib.loads(source.read_text(encoding="utf-8"))
    name = agent["name"]
    header = (
        "---\n"
        f"name: {name}\n"
        f"description: {json.dumps(agent['description'])}\n"
        f"tools: {READ_ONLY_TOOLS}\n"
        "---\n\n"
        f"<!-- Generated from .codex/agents/{source.name} by "
        "scripts/sync_claude_agents.py. Edit the TOML file, then rerun. -->\n\n"
    )
    return f"{name}.md", header + agent["developer_instructions"].strip() + "\n"


def expected_files() -> dict[str, str]:
    return dict(render(source) for source in sorted(SOURCE_DIR.glob("*.toml")))


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="report drift without writing")
    args = parser.parse_args()

    expected = expected_files()
    actual = {path.name: path.read_text(encoding="utf-8") for path in TARGET_DIR.glob("*.md")}
    stale = sorted(name for name, text in expected.items() if actual.get(name) != text)
    extra = sorted(set(actual) - set(expected))

    if args.check:
        for name in stale:
            print(f"Out of date: .claude/agents/{name}", file=sys.stderr)
        for name in extra:
            print(f"No Codex source: .claude/agents/{name}", file=sys.stderr)
        if stale or extra:
            print("Run: uv run --locked python scripts/sync_claude_agents.py", file=sys.stderr)
            return 1
        return 0

    TARGET_DIR.mkdir(parents=True, exist_ok=True)
    for name in stale:
        (TARGET_DIR / name).write_text(expected[name], encoding="utf-8")
    for name in extra:
        (TARGET_DIR / name).unlink()
    return 0


if __name__ == "__main__":
    sys.exit(main())
