# ruff: noqa: INP001, PT009 -- Standard-library unittest; no test package required.
"""Check the guard, tidy, and hosted-write hooks that Claude Code and Codex both register."""

import contextlib
import io
import json
import shutil
import subprocess
import sys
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


def shell(command: str) -> int:
    with contextlib.redirect_stderr(io.StringIO()):
        return hooks["hosted"]({"tool_name": "Bash", "tool_input": {"command": command}})


HOSTED_WRITES = (
    "supabase db push",
    "supabase db push --remote --dry-run --skip-vault",
    "npx supabase@3.6.0 db push --linked",
    "npx --yes supabase@3.6.0 --debug db push",
    "cd private && supabase migration repair --status applied 20261211120000",
    "supabase migration list --remote",
    "supabase migration list --linked",
    "supabase migration up --remote=abcdefgh",
    "supabase db reset --remote",
    "supabase config push",
    'npx supabase@3.6.0 db query --remote=abc "delete from private_prices.snapshot"',
    "supabase db push --remote=postgresql://postgres@db.abc.supabase.co:5432/postgres",
    "vercel --prod",
    "vercel deploy --prod",
    "vercel --cwd frontend/private-site deploy --prod --yes",
    "vercel deploy --target=production",
    "vercel deploy --environment production",
    "vercel redeploy https://example.vercel.app",
    "vercel promote https://example.vercel.app",
    "vercel rollback",
    r'& "C:\Users\me\AppData\Roaming\npm\vercel.cmd" --prod',
    r".\node_modules\.bin\vercel.ps1 --prod",
    "$env:SUPABASE_YES=1; npx supabase@3.6.0 db push",
    "SUPABASE_YES=1 supabase db push",
    "git status\nsupabase db push",
    "supabase db push \\\n  --remote",
    "x=$(supabase migration list --remote)",
    "# preview it, don't apply\nsupabase db push --remote --dry-run",
    "if supabase db push --remote; then echo ok; fi",
    "while ! vercel --prod; do sleep 5; done",
    "vercel deploy build --prod",
    "cat > notes.md <<'EOF'\nnotes\nEOF\nsupabase db push",
    "vercel --prod # see --help",
    'out="$(supabase migration list --remote)"',
    "supabase db query `\r\n  --remote=abc 'delete from t'",
    "vercel --scope dev --prod",
    'gh issue comment 1 -b "# title"; vercel --prod',
    "npm --prefix frontend exec -- vercel --prod",
    "pnpm -C frontend exec vercel --prod",
    "pnpm -w supabase db push",
    "vercel --token list --prod",
    "vercel rollback -t status",
)
ALLOWED_COMMANDS = (
    'git commit -m "docs: explain supabase db push and vercel --prod"',
    "git commit -m \"$(cat <<'EOF'\nfix: block vercel --prod\nEOF\n)\"",
    "grep -rn 'supabase db push' tasks/",
    "echo vercel --prod",
    "git status # vercel --prod",
    "supabase login",
    "supabase link --project-ref abc",
    "supabase migration list",
    "supabase db reset",
    "supabase db push --help",
    'npx supabase@3.6.0 db query --remote=abc --read-only "select 1"',
    "supabase db push --remote=postgresql://postgres:pw@127.0.0.1:5432/probe --dry-run",
    "supabase migration list --remote postgres://postgres@localhost:5432/probe",
    "vercel",
    "vercel deploy",
    "vercel build --prod",
    "vercel ls --prod",
    "vercel pull --environment=production",
    "vercel logs example.vercel.app --environment production",
    "vercel rollback status",
    "cat > body.md <<'EOF'\nsupabase db push\nvercel --prod\nEOF\ngit status",
    "vercel --cwd frontend build --prod",
    "git status # then; vercel --prod",
    "vercel deploy # not --prod",
    "npm --prefix frontend run build",
    "vercel --token=abc ls --prod",
    "vercel --debug build --prod",
)


class HostedTests(unittest.TestCase):
    def test_blocks_hosted_writes(self):
        for command in HOSTED_WRITES:
            with self.subTest(command=command):
                self.assertEqual(shell(command), BLOCKED)

    def test_allows_reads_local_runs_and_mentions(self):
        for command in ALLOWED_COMMANDS:
            with self.subTest(command=command):
                self.assertEqual(shell(command), 0)

    def test_override_allows_the_approved_command(self):
        for command in HOSTED_WRITES[:3]:
            with self.subTest(command=command):
                self.assertEqual(shell(f"{command} # hosted-write-approved"), 0)

    def test_override_follows_a_continued_or_quoted_write(self):
        for command in (
            "supabase db push \\\n  --remote",
            'supabase db query --remote=abc "delete\nfrom t"',
            "cd private\nsupabase db push",
        ):
            with self.subTest(command=command):
                self.assertEqual(shell(f"{command} # hosted-write-approved"), 0)

    def test_override_covers_one_write_at_the_end(self):
        for command in (
            "supabase db push\necho done # hosted-write-approved",
            "supabase db push # hosted-write-approved\nvercel --prod",
            "supabase db push && vercel --prod # hosted-write-approved",
            'echo "# hosted-write-approved"; vercel --prod',
        ):
            with self.subTest(command=command):
                self.assertEqual(shell(command), BLOCKED)

    def test_script_reads_non_ascii_payloads_from_stdin(self):
        data = {"tool_input": {"command": "echo \u201cdone\u201d; vercel --prod"}}
        result = subprocess.run(  # noqa: S603 -- Fixed local script.
            [sys.executable, str(ROOT / "scripts/agent_hooks.py"), "hosted"],
            input=json.dumps(data, ensure_ascii=False).encode(),
            capture_output=True,
            check=False,
        )
        self.assertEqual(result.returncode, BLOCKED)
        self.assertIn(b"# hosted-write-approved", result.stderr)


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

    def test_each_tool_matches_its_edit_and_shell_tools(self):
        for path, expected in (
            (".claude/settings.json", "Bash|PowerShell"),
            (".codex/hooks.json", "Bash"),
        ):
            with self.subTest(path=path):
                entries = json.loads((ROOT / path).read_text(encoding="utf-8"))["hooks"]
                shell_entry = entries["PreToolUse"][-1]
                self.assertEqual(shell_entry["matcher"], expected)
                self.assertIn("--no-project", shell_entry["hooks"][0]["command"])
                self.assertIn("agent_hooks.py hosted", shell_entry["hooks"][0]["command"])

    def test_claude_asks_before_merges_and_denies_env_reads(self):
        rules = json.loads((ROOT / ".claude/settings.json").read_text(encoding="utf-8"))
        ask, deny = rules["permissions"]["ask"], rules["permissions"]["deny"]
        for tool in ("Bash", "PowerShell"):
            self.assertIn(f"{tool}(gh pr merge *)", ask)
            self.assertIn(f"{tool}(gh * pr merge *)", ask)
        self.assertIn("mcp__vercel__request_promote", ask)
        self.assertIn("Read(./.env)", deny)

    def test_codex_edit_hooks_match_apply_patch(self):
        settings = json.loads((ROOT / ".codex/hooks.json").read_text(encoding="utf-8"))
        self.assertEqual(settings["hooks"]["PreToolUse"][0]["matcher"], "apply_patch")
        self.assertEqual([e["matcher"] for e in settings["hooks"]["PostToolUse"]], ["apply_patch"])


if __name__ == "__main__":
    unittest.main()
