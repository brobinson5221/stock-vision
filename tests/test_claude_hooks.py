# ruff: noqa: INP001, PT009 -- Standard-library unittest; no test package required.
"""Check the Claude Code guard and tidy hooks registered in .claude/settings.json."""

import contextlib
import io
import json
import shutil
import tempfile
import unittest
from pathlib import Path
from runpy import run_path

ROOT = Path(__file__).resolve().parents[1]
hooks = run_path(str(ROOT / "scripts/claude_hooks.py"))
BLOCKED = hooks["BLOCKED_EDIT"]


def payload(path: str) -> dict:
    return {"tool_input": {"file_path": path}}


def quiet(hook, data: dict) -> int:
    with contextlib.redirect_stderr(io.StringIO()):
        return hook(data, ROOT)


class GuardTests(unittest.TestCase):
    def test_blocks_generated_locked_private_and_vendored_files(self):
        for path in (
            ".claude/agents/stock-vision-collector-reviewer.md",
            "uv.lock",
            "frontend/package-lock.json",
            ".env",
            "frontend/.env.local",
            ".stock-vision-private/session.log",
            ".agents/skills/archify/modules/code-analysis/extract/cpp/extract.py",
            str(ROOT / "uv.lock"),
        ):
            with self.subTest(path=path):
                self.assertEqual(quiet(hooks["guard"], payload(path)), BLOCKED)

    def test_allows_source_tests_reviewer_toml_and_outside_paths(self):
        for path in (
            "src/stock_vision/main.py",
            "frontend/src/App.tsx",
            ".codex/agents/stock-vision-collector-reviewer.toml",
            ".agents/skills/archify/SKILL.md",
            "README.md",
            "/tmp/notes.md",  # noqa: S108 -- Path string only; nothing is written.
        ):
            with self.subTest(path=path):
                self.assertEqual(quiet(hooks["guard"], payload(path)), 0)

    def test_ignores_calls_without_a_file(self):
        self.assertEqual(quiet(hooks["guard"], {"tool_input": {"command": "ls"}}), 0)


@unittest.skipIf(shutil.which("uv") is None, "uv is required to run Ruff")
class TidyTests(unittest.TestCase):
    def write(self, text: str) -> Path:
        folder = Path(tempfile.mkdtemp(dir=ROOT / "tests"))
        self.addCleanup(shutil.rmtree, folder)
        path = folder / "sample.py"
        path.write_text(text, encoding="utf-8")
        return path

    def test_formats_python_files(self):
        path = self.write("# ruff: noqa: INP001\nx=1\n")
        self.assertEqual(quiet(hooks["tidy"], payload(str(path))), 0)
        self.assertEqual(path.read_text(encoding="utf-8"), "# ruff: noqa: INP001\nx = 1\n")

    def test_reports_lint_it_cannot_fix(self):
        path = self.write("def f(x):\n    return eval(x)\n")
        self.assertEqual(quiet(hooks["tidy"], payload(str(path))), BLOCKED)

    def test_keeps_an_import_that_a_later_edit_will_use(self):
        text = "# ruff: noqa: INP001\nimport os\n"
        path = self.write(text)
        self.assertEqual(quiet(hooks["tidy"], payload(str(path))), BLOCKED)
        self.assertEqual(path.read_text(encoding="utf-8"), text)

    def test_skips_files_it_does_not_lint(self):
        self.assertEqual(quiet(hooks["tidy"], payload("README.md")), 0)


class SettingsTests(unittest.TestCase):
    def test_settings_register_both_hooks(self):
        settings = json.loads((ROOT / ".claude/settings.json").read_text(encoding="utf-8"))
        commands = {
            event: [hook["command"] for entry in entries for hook in entry["hooks"]]
            for event, entries in settings["hooks"].items()
        }
        self.assertTrue(any("claude_hooks.py guard" in c for c in commands["PreToolUse"]))
        self.assertTrue(any("claude_hooks.py tidy" in c for c in commands["PostToolUse"]))


if __name__ == "__main__":
    unittest.main()
