"""Claude Code hooks: block hand edits to protected files and tidy edited files.

Claude Code passes the tool call as JSON on stdin. `guard` runs before an edit
and exits 2 with a reason when the target is generated, locked, private, or
vendored. `tidy` runs after an edit and applies the same Ruff and ESLint fixes
that pre-commit and CI enforce, reporting anything they cannot fix.
"""

# ruff: noqa: INP001 -- Standalone repository utility, not an application package.
import argparse
import json
import os
import shutil
import subprocess
import sys
from fnmatch import fnmatch
from pathlib import Path, PurePosixPath

ROOT = Path(__file__).resolve().parents[1]
BLOCKED_EDIT = 2

PROTECTED = (
    (
        ".claude/agents/*.md",
        (
            "Generated reviewer. Edit .codex/agents/<name>.toml, then run "
            "`uv run --locked python scripts/sync_claude_agents.py`."
        ),
    ),
    ("uv.lock", "Lockfile. Change dependencies with `uv add` or `uv remove`."),
    (
        "frontend/package-lock.json",
        "Lockfile. Change dependencies with `npm --prefix frontend install`.",
    ),
    (".env", "Local credentials stay out of agent edits and commits."),
    (".env.*", "Local credentials stay out of agent edits and commits."),
    ("*/.env", "Local credentials stay out of agent edits and commits."),
    ("*/.env.*", "Local credentials stay out of agent edits and commits."),
    (".stock-vision-private/*", "Private collector output stays out of agent edits."),
    ("*/.stock-vision-private/*", "Private collector output stays out of agent edits."),
    (
        ".agents/skills/archify/*.py",
        "Vendored Archify source stays unchanged; see .agents/toolkit.md.",
    ),
)
ESLINT_SUFFIXES = {".ts", ".tsx", ".js"}
# An import or variable added in one edit is often used in the next, so report
# these instead of letting the autofix delete work in progress.
KEEP_IN_PROGRESS = ("--unfixable", "F401,F841,ERA001")


def repo_path(raw: str, root: Path = ROOT) -> PurePosixPath | None:
    """Return the path relative to the repository, or None when it is outside it."""
    path = Path(raw)
    if not path.is_absolute():
        path = root / path
    try:
        relative = path.resolve().relative_to(root.resolve())
    except ValueError:
        return None
    return PurePosixPath(relative.as_posix())


def protected_reason(path: PurePosixPath) -> str | None:
    text = path.as_posix()
    for pattern, reason in PROTECTED:
        if fnmatch(text, pattern):
            return reason
    return None


def edited_file(payload: dict) -> str | None:
    tool_input = payload.get("tool_input") or {}
    return tool_input.get("file_path") or tool_input.get("notebook_path")


def guard(payload: dict, root: Path = ROOT) -> int:
    raw = edited_file(payload)
    path = repo_path(raw, root) if raw else None
    reason = protected_reason(path) if path else None
    if reason is None:
        return 0
    print(f"Blocked edit to {path}: {reason}", file=sys.stderr)
    return BLOCKED_EDIT


def run(command: list[str], cwd: Path) -> subprocess.CompletedProcess[str]:
    return subprocess.run(command, cwd=cwd, capture_output=True, text=True, check=False)  # noqa: S603


def tidy(payload: dict, root: Path = ROOT) -> int:
    raw = edited_file(payload)
    path = repo_path(raw, root) if raw else None
    if path is None or not (root / path).is_file():
        return 0
    if path.suffix == ".py":
        uv = shutil.which("uv")
        if uv is None:
            return 0
        run([uv, "run", "--locked", "ruff", "format", str(path)], root)
        check = [uv, "run", "--locked", "ruff", "check", "--fix", *KEEP_IN_PROGRESS, str(path)]
        result = run(check, root)
    elif path.suffix in ESLINT_SUFFIXES and path.parts[0] == "frontend":
        frontend = root / "frontend"
        npm = shutil.which("npm")
        if npm is None or not (frontend / "node_modules").is_dir():
            return 0
        relative = PurePosixPath(*path.parts[1:]).as_posix()
        result = run([npm, "exec", "--", "eslint", "--fix", relative], frontend)
    else:
        return 0
    if result.returncode == 0:
        return 0
    print(f"Lint issues remain in {path}:\n{result.stdout}{result.stderr}", file=sys.stderr)
    return BLOCKED_EDIT


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("hook", choices=("guard", "tidy"))
    hook = parser.parse_args().hook
    payload = json.load(sys.stdin)
    root = Path(os.environ.get("CLAUDE_PROJECT_DIR", ROOT))
    return guard(payload, root) if hook == "guard" else tidy(payload, root)


if __name__ == "__main__":
    sys.exit(main())
