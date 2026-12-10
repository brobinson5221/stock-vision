# ruff: noqa: INP001, PT009 -- Standard-library unittest; no test package required.
"""Check the guard and tidy edit hooks that Claude Code and Codex both register."""

import contextlib
import io
import json
import shutil
import tempfile
import unittest
from pathlib import Path
from runpy import run_path

ROOT = Path(__file__).resolve().parents[1]
hooks = run_path(str(ROOT / "scripts/agent_hooks.py"))
BLOCKED = hooks["BLOCKED_EDIT"]


def payload(path: str) -> dict:
    return {"tool_input": {"file_path": path}}


def patch(*headers: str, cwd: Path = ROOT) -> dict:
    """Build a Codex apply_patch hook payload that touches the given files."""
    body = "\n".join(["*** Begin Patch", *headers, "+x", "*** End Patch"])
    return {"cwd": str(cwd), "tool_name": "apply_patch", "tool_input": {"command": body}}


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

    def test_blocks_codex_patches_that_touch_protected_files(self):
        for header in (
            "*** Update File: uv.lock",
            "*** Add File: .claude/agents/new-reviewer.md",
            "*** Delete File: frontend/.env",
            "*** Update File: README.md\n*** Move to: .stock-vision-private/readme.md",
        ):
            with self.subTest(header=header):
                self.assertEqual(quiet(hooks["guard"], patch(header)), BLOCKED)

    def test_blocks_a_patch_when_any_file_is_protected(self):
        data = patch("*** Update File: README.md", "*** Update File: uv.lock")
        self.assertEqual(quiet(hooks["guard"], data), BLOCKED)

    def test_resolves_codex_paths_from_the_session_cwd(self):
        data = patch("*** Update File: package-lock.json", cwd=ROOT / "frontend")
        self.assertEqual(quiet(hooks["guard"], data), BLOCKED)

    def test_allows_codex_patches_to_ordinary_files(self):
        data = patch("*** Update File: src/stock_vision/main.py", "*** Add File: tests/new.py")
        self.assertEqual(quiet(hooks["guard"], data), 0)

    def test_reads_patches_passed_as_an_argument_list(self):
        data = patch("*** Update File: uv.lock")
        data["tool_input"]["command"] = ["apply_patch", data["tool_input"]["command"]]
        self.assertEqual(quiet(hooks["guard"], data), BLOCKED)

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

    def test_formats_files_named_in_a_codex_patch(self):
        path = self.write("# ruff: noqa: INP001\nx=1\n")
        relative = path.relative_to(ROOT).as_posix()
        self.assertEqual(quiet(hooks["tidy"], patch(f"*** Update File: {relative}")), 0)
        self.assertEqual(path.read_text(encoding="utf-8"), "# ruff: noqa: INP001\nx = 1\n")

    def test_skips_files_it_does_not_lint(self):
        self.assertEqual(quiet(hooks["tidy"], payload("README.md")), 0)


class SettingsTests(unittest.TestCase):
    def commands(self, path: str) -> dict[str, list[str]]:
        settings = json.loads((ROOT / path).read_text(encoding="utf-8"))
        return {
            event: [hook["command"] for entry in entries for hook in entry["hooks"]]
            for event, entries in settings["hooks"].items()
        }

    def test_claude_code_and_codex_register_both_hooks(self):
        for path in (".claude/settings.json", ".codex/hooks.json"):
            with self.subTest(path=path):
                commands = self.commands(path)
                self.assertTrue(any("agent_hooks.py guard" in c for c in commands["PreToolUse"]))
                self.assertTrue(any("agent_hooks.py tidy" in c for c in commands["PostToolUse"]))

    def test_codex_hooks_match_file_edits(self):
        settings = json.loads((ROOT / ".codex/hooks.json").read_text(encoding="utf-8"))
        for event in ("PreToolUse", "PostToolUse"):
            with self.subTest(event=event):
                self.assertEqual([e["matcher"] for e in settings["hooks"][event]], ["apply_patch"])


if __name__ == "__main__":
    unittest.main()
