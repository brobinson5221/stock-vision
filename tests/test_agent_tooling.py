# ruff: noqa: INP001, PT009 -- Standard-library unittest; no test package required.
"""Keep Codex and Claude Code reading the same guidelines, skills, and reviewers."""

import json
import tomllib
import unittest
from pathlib import Path
from runpy import run_path

ROOT = Path(__file__).resolve().parents[1]
sync = run_path(str(ROOT / "scripts/sync_claude_agents.py"))


def _launch(server):
    """Return how a server starts: its URL, or its command and arguments."""
    if "url" in server:
        return {"url": server["url"]}
    return {"command": server["command"], "args": server["args"]}


class SharedGuidelinesTests(unittest.TestCase):
    def test_claude_md_imports_agents_md(self):
        self.assertEqual((ROOT / "CLAUDE.md").read_text(encoding="utf-8").strip(), "@AGENTS.md")

    def test_every_skill_is_linked_for_claude(self):
        shared = sorted(path.name for path in (ROOT / ".agents/skills").iterdir() if path.is_dir())
        linked = sorted(path.name for path in (ROOT / ".claude/skills").iterdir())
        self.assertEqual(linked, shared)
        for name in shared:
            with self.subTest(skill=name):
                link = ROOT / ".claude/skills" / name
                self.assertTrue(link.is_symlink())
                self.assertEqual(link.resolve(), (ROOT / ".agents/skills" / name).resolve())

    def test_skills_have_required_frontmatter(self):
        for skill in sorted((ROOT / ".agents/skills").glob("*/SKILL.md")):
            with self.subTest(skill=skill.parent.name):
                lines = skill.read_text(encoding="utf-8").splitlines()
                self.assertEqual(lines[0], "---")
                header = lines[1 : lines.index("---", 1)]
                self.assertTrue(any(line.startswith("name:") for line in header))
                self.assertTrue(any(line.startswith("description:") for line in header))

    def test_claude_reviewers_match_codex_reviewers(self):
        expected = sync["expected_files"]()
        self.assertTrue(expected)
        actual = {
            path.name: path.read_text(encoding="utf-8")
            for path in (ROOT / ".claude/agents").glob("*.md")
        }
        self.assertEqual(actual, expected, "Run scripts/sync_claude_agents.py")

    def test_claude_reviewers_are_read_only(self):
        for text in sync["expected_files"]().values():
            self.assertIn("\ntools: Read, Grep, Glob\n", text)

    def test_every_reviewer_is_routed(self):
        routing = {
            "AGENTS.md": (ROOT / "AGENTS.md").read_text(encoding="utf-8"),
            "cross-review": (ROOT / ".agents/skills/cross-review/SKILL.md").read_text(
                encoding="utf-8",
            ),
        }
        for source in sorted((ROOT / ".codex/agents").glob("*.toml")):
            name = tomllib.loads(source.read_text(encoding="utf-8"))["name"]
            for where, text in routing.items():
                with self.subTest(reviewer=name, routing=where):
                    self.assertIn(f"| `{name}` |", text)

    def test_codex_and_claude_share_mcp_servers(self):
        claude = json.loads((ROOT / ".mcp.json").read_text(encoding="utf-8"))["mcpServers"]
        codex = tomllib.loads((ROOT / ".codex/config.toml").read_text(encoding="utf-8"))
        self.assertEqual(
            {name: _launch(server) for name, server in claude.items()},
            {name: _launch(server) for name, server in codex["mcp_servers"].items()},
        )

    def test_local_mcp_servers_pin_their_package_version(self):
        claude = json.loads((ROOT / ".mcp.json").read_text(encoding="utf-8"))["mcpServers"]
        for name, server in claude.items():
            if "command" not in server:
                continue
            with self.subTest(server=name):
                packages = [arg for arg in server["args"] if arg.startswith("@")]
                self.assertTrue(packages)
                for package in packages:
                    self.assertRegex(package, r"^@[\w.-]+/[\w.-]+@\d+\.\d+\.\d+")

    def test_explicit_only_skills_match_in_both_tools(self):
        for skill in sorted((ROOT / ".agents/skills").glob("*/SKILL.md")):
            with self.subTest(skill=skill.parent.name):
                claude = "\ndisable-model-invocation: true\n" in skill.read_text(encoding="utf-8")
                metadata = skill.parent / "agents/openai.yaml"
                text = metadata.read_text(encoding="utf-8") if metadata.exists() else ""
                codex = "allow_implicit_invocation: false" in text
                self.assertEqual(claude, codex)
