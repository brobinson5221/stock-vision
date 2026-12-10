"""Edit hooks for Claude Code and Codex: block protected files, tidy edited files.

Both agents pass the tool call as JSON on stdin. Claude Code's Edit, Write, and
NotebookEdit tools name one file; Codex's apply_patch names files inside the
patch text. `guard` runs before an edit and exits 2 with a reason when any target
is generated, locked, private, or vendored. `tidy` runs after an edit and
applies the same Ruff and ESLint fixes that pre-commit and CI enforce, reporting
anything they cannot fix.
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


PATCH_HEADERS = ("*** Add File: ", "*** Update File: ", "*** Delete File: ", "*** Move to: ")


def patch_paths(command: object) -> list[str]:
    """Return the files named in a Codex apply_patch command (a string or argv list)."""
    parts = command if isinstance(command, list) else [command]
    paths = []
    for part in parts:
        if not isinstance(part, str):
            continue
        paths.extend(
            line.removeprefix(header).strip()
            for line in part.splitlines()
            for header in PATCH_HEADERS
            if line.startswith(header)
        )
    return paths


def edited_files(payload: dict) -> list[str]:
    tool_input = payload.get("tool_input") or {}
    single = tool_input.get("file_path") or tool_input.get("notebook_path")
    if single:
        return [single]
    return patch_paths(tool_input.get("command"))


def targets(payload: dict, root: Path) -> list[PurePosixPath]:
    """Return edited paths inside the repository, resolving relative ones from the agent's cwd."""
    base = Path(payload.get("cwd") or root)
    found = []
    for raw in edited_files(payload):
        path = Path(raw) if Path(raw).is_absolute() else base / raw
        relative = repo_path(str(path), root)
        if relative is not None:
            found.append(relative)
    return found


def guard(payload: dict, root: Path = ROOT) -> int:
    blocked = [(path, protected_reason(path)) for path in targets(payload, root)]
    blocked = [(path, reason) for path, reason in blocked if reason]
    for path, reason in blocked:
        print(f"Blocked edit to {path}: {reason}", file=sys.stderr)
    return BLOCKED_EDIT if blocked else 0


def run(command: list[str], cwd: Path) -> subprocess.CompletedProcess[str]:
    return subprocess.run(command, cwd=cwd, capture_output=True, text=True, check=False)  # noqa: S603


def lint(path: PurePosixPath, root: Path) -> subprocess.CompletedProcess[str] | None:
    """Apply Ruff or ESLint fixes to one file; return the check result, or None if skipped."""
    if path.suffix == ".py":
        uv = shutil.which("uv")
        if uv is None:
            return None
        run([uv, "run", "--locked", "ruff", "format", str(path)], root)
        check = [uv, "run", "--locked", "ruff", "check", "--fix", *KEEP_IN_PROGRESS, str(path)]
        return run(check, root)
    if path.suffix in ESLINT_SUFFIXES and path.parts[0] == "frontend":
        frontend = root / "frontend"
        npm = shutil.which("npm")
        if npm is None or not (frontend / "node_modules").is_dir():
            return None
        relative = PurePosixPath(*path.parts[1:]).as_posix()
        return run([npm, "exec", "--", "eslint", "--fix", relative], frontend)
    return None


def tidy(payload: dict, root: Path = ROOT) -> int:
    status = 0
    for path in targets(payload, root):
        if not (root / path).is_file():
            continue
        result = lint(path, root)
        if result is not None and result.returncode != 0:
            print(f"Lint issues remain in {path}:\n{result.stdout}{result.stderr}", file=sys.stderr)
            status = BLOCKED_EDIT
    return status


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("hook", choices=("guard", "tidy"))
    hook = parser.parse_args().hook
    payload = json.load(sys.stdin)
    root = Path(os.environ.get("CLAUDE_PROJECT_DIR") or ROOT)
    return guard(payload, root) if hook == "guard" else tidy(payload, root)


if __name__ == "__main__":
    sys.exit(main())
