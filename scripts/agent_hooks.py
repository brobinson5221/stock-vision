"""Hooks for Claude Code and Codex: guard files and hosted writes, tidy edited files.

Both agents pass the tool call as JSON on stdin. Claude Code's Edit, Write, and
NotebookEdit tools name one file; Codex's apply_patch names files inside the
patch text. `guard` runs before an edit and exits 2 with a reason when any target
is generated, locked, private, or vendored. `tidy` runs after an edit and
applies the same Ruff and ESLint fixes that pre-commit and CI enforce, reporting
anything they cannot fix. `hosted` runs before a shell command and exits 2 when
it would write to the hosted Supabase project or Vercel production, unless the
write's own line ends with the override comment Ben's approval allows. It stops mistakes,
not an agent that sets out to get around it.
"""

# ruff: noqa: INP001 -- Standalone repository utility, not an application package.
import argparse
import itertools
import json
import os
import re
import shlex
import shutil
import subprocess
import sys
from fnmatch import fnmatch
from pathlib import Path, PurePosixPath
from urllib.parse import urlsplit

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


OVERRIDE = "# hosted-write-approved"
# A quoted heredoc body is data for the command that reads it, not more commands.
QUOTED_HEREDOC = re.compile(
    r"""(<<-?[ \t]*(['"])(\w+)\2[^\n]*\n).*?^[ \t]*\3[ \t\r]*$""",
    re.MULTILINE | re.DOTALL,
)
# Words that may come before the CLI name in the same shell command.
LAUNCHERS = frozenset(
    {
        "npx",
        "npm",
        "pnpm",
        "yarn",
        "bun",
        "bunx",
        "exec",
        "dlx",
        "x",
        "sudo",
        "env",
        "time",
        "command",
        "call",
        "cmd",
        "/c",
        "then",
        "do",
        "else",
        ".",
        "if",
        "elif",
        "while",
        "until",
        "!",
        "{",
    },
)
# Launcher options whose next word is a value, as in `npm --prefix frontend exec`.
LAUNCHER_VALUE_FLAGS = frozenset(
    {"--prefix", "--cwd", "--dir", "-C", "--workspace", "-w", "--package", "-p", "--filter", "-F"},
)
# Vercel options that take no value, so the word after one can be a subcommand.
VERCEL_SWITCHES = frozenset(
    {"--prod", "--yes", "-y", "--debug", "-d", "--no-color", "--force", "-f"},
)
SEPARATORS = "();<>|&\n"
# `"$(...)"` still runs, although the quotes make it one word.
SUBSTITUTION = re.compile(r"\$\(([^()]*)\)")
# Group 1 keeps a quoted string; a `#` comment outside one is dropped.
QUOTED_OR_COMMENT = re.compile(r"""("[^"]*"|'[^']*')|(?<![^\s;&|()])#[^\n]*""")
LOOPBACK = frozenset({"localhost", "127.0.0.1", "::1"})


def shell_commands(text: str) -> list[list[str]]:
    """Split a Bash or PowerShell line into commands; quoted text stays one word."""
    text = QUOTED_HEREDOC.sub(r"\1", text.replace("\r\n", "\n"))
    text = QUOTED_OR_COMMENT.sub(lambda match: match[1] or "", text)
    text = text.replace("\\\n", " ").replace("`\n", " ")
    lexer = shlex.shlex(text, posix=True, punctuation_chars=SEPARATORS)
    lexer.whitespace = " \t\r"
    lexer.whitespace_split = True
    lexer.commenters = ""
    lexer.escape = ""  # Keep the backslashes in Windows paths.
    try:
        tokens = list(lexer)
    except ValueError:  # Unbalanced quotes: check each piece rather than skip the check.
        return [piece.split() for piece in re.split(f"[{re.escape(SEPARATORS)}]", text)]
    commands, words = [], []
    for token in [*tokens, "\n"]:
        if set(token) <= set(SEPARATORS):
            commands.append(words)
            words = []
        else:
            words.append(token)
            for inner in SUBSTITUTION.findall(token):
                commands += shell_commands(inner)
    return commands


def program_name(word: str) -> str:
    """Reduce a path or package spec, such as npx's `supabase@3.6.0`, to the CLI name."""
    name = re.split(r"[\\/]", word)[-1].split("@")[0].lower()
    return re.sub(r"\.(cmd|exe|ps1)$", "", name)


def flag_values(args: list[str], flag: str) -> list[str]:
    values = [arg.split("=", 1)[1] for arg in args if arg.startswith(f"{flag}=")]
    values += [value for arg, value in itertools.pairwise(args) if arg == flag]
    return values


def is_loopback_database(url: str) -> bool:
    try:
        parts = urlsplit(url)
        return parts.scheme.startswith("postgres") and parts.hostname in LOOPBACK
    except ValueError:
        return False


def supabase_write(args: list[str]) -> str | None:
    targets = flag_values(args, "--remote") + flag_values(args, "--db-url")
    if any(is_loopback_database(url) for url in targets):  # The runbook's local preview.
        return None
    flags = {arg.split("=", 1)[0] for arg in args}
    remote = bool(flags & {"--remote", "--linked", "--db-url"})
    words = [arg for arg in args if not arg.startswith("-")]
    for pair in itertools.pairwise(words):
        command = " ".join(pair)
        if command in {"db push", "migration repair", "config push"}:
            return command
        if remote and command in {
            "db reset",
            "migration list",
            "migration up",
            "migration down",
            "migration squash",
        }:
            return command
        if remote and command == "db query" and "--read-only" not in flags:
            return "db query without --read-only"
    return None


def vercel_write(args: list[str]) -> str | None:
    words = {
        arg
        for previous, arg in itertools.pairwise(["", *args])
        if not arg.startswith("-") and previous not in {"--cwd", "--scope"}
    }
    # Only these can exempt a command: a word after another option may be its value.
    subcommands = {
        arg
        for previous, arg in itertools.pairwise(["", *args])
        if arg in words
        and (not previous.startswith("-") or "=" in previous or previous in VERCEL_SWITCHES)
    }
    if words & {"promote", "rollback"}:
        return None if "status" in subcommands else "promote or rollback"
    if "redeploy" in words:  # It inherits the old deployment's target, often production.
        return "redeploy"
    targets = flag_values(args, "--target") + flag_values(args, "--environment")
    production = "--prod" in args or "production" in targets
    read_only = {"build", "dev", "env", "inspect", "list", "ls", "logs", "pull"}
    # `deploy build` deploys a folder named build, so `deploy` outranks the exceptions.
    if production and ("deploy" in words or not subcommands & read_only):
        return "production deploy"
    return None


def hosted_writes(command: str) -> list[str]:
    """Name each hosted write in a shell command."""
    checks = {"supabase": supabase_write, "vercel": vercel_write}
    found = []
    for words in shell_commands(command):
        value = False
        for index, word in enumerate(words):
            name = program_name(word)
            args = words[index + 1 :]
            if name in checks:
                if "--help" not in args and "-h" not in args:
                    what = checks[name](args)
                    if what:
                        found.append(f"{name} {what}")
                break
            if not (value or name in LAUNCHERS or word.startswith(("-", "$")) or "=" in word):
                break
            value = word in LAUNCHER_VALUE_FLAGS
    return found


def last_line(command: str) -> str:
    """Return the last shell line, counting continued and quoted text as part of it."""
    text = command.replace("\r\n", "\n").replace("\\\n", " ").replace("`\n", " ")
    text = QUOTED_OR_COMMENT.sub(lambda m: m[1].replace("\n", " ") if m[1] else m[0], text)
    return text.rstrip().rsplit("\n", 1)[-1]


def hosted(payload: dict) -> int:
    command = (payload.get("tool_input") or {}).get("command")
    if not isinstance(command, str):
        return 0
    writes = hosted_writes(command)
    # One approval covers one write, and only as the comment on that write's own line.
    line = last_line(command)
    if not writes or (len(writes) == 1 and line.endswith(OVERRIDE) and hosted_writes(line)):
        return 0
    print(
        f"Blocked hosted write: {', '.join(writes)}. Hosted writes need Ben's approval "
        "(AGENTS.md). After Ben approves it, run that one write by itself, ending its "
        f"line with `{OVERRIDE}`.",
        file=sys.stderr,
    )
    return BLOCKED_EDIT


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
    parser.add_argument("hook", choices=("guard", "tidy", "hosted"))
    hook = parser.parse_args().hook
    # Read bytes: a Windows code page cannot decode every command, and a crash lets it run.
    payload = json.load(sys.stdin.buffer)
    if hook == "hosted":
        return hosted(payload)
    root = Path(os.environ.get("CLAUDE_PROJECT_DIR") or ROOT)
    return guard(payload, root) if hook == "guard" else tidy(payload, root)


if __name__ == "__main__":
    sys.exit(main())
