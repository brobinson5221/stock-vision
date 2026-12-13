# ruff: noqa: INP001 -- Run as a script; `scripts/` is not a package.
"""Run the pinned Gitleaks release with this repository's `.gitleaks.toml`.

Pre-commit, CI, Claude Code, and Codex all call this one script, so they use the
same Gitleaks version and rules. It downloads the release archive from GitHub
once, checks its SHA-256 against the table below, and caches the binary.

    python scripts/gitleaks.py staged             # files about to be committed
    python scripts/gitleaks.py commits BASE HEAD  # commits in BASE..HEAD
    python scripts/gitleaks.py history            # every commit on every branch
    python scripts/gitleaks.py dir PATH           # files under PATH, no Git needed

Gitleaks' own output is never shown: its verbose excerpts can include characters
next to a redacted value, such as a password beside a project reference. The script
prints only each finding's rule, file, line, and commit, so a public CI log never
repeats a private value.
Set `GITLEAKS_BIN` to use another binary, for example in an offline sandbox.
To bump the version, copy the new `gitleaks_<version>_checksums.txt` values below.
"""

import hashlib
import io
import json
import os
import platform
import stat
import subprocess
import sys
import tarfile
import tempfile
import urllib.request
import zipfile
from pathlib import Path

VERSION = "8.30.1"
RELEASE_URL = "https://github.com/gitleaks/gitleaks/releases/download/v{version}/{asset}"
# From gitleaks_8.30.1_checksums.txt, keyed by (system, machine).
CHECKSUMS = {
    ("linux", "x64"): "551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb",
    ("linux", "arm64"): "e4a487ee7ccd7d3a7f7ec08657610aa3606637dab924210b3aee62570fb4b080",
    ("darwin", "x64"): "dfe101a4db2255fc85120ac7f3d25e4342c3c20cf749f2c20a18081af1952709",
    ("darwin", "arm64"): "b40ab0ae55c505963e365f271a8d3846efbc170aa17f2607f13df610a9aeb6a5",
    ("windows", "x64"): "d29144deff3a68aa93ced33dddf84b7fdc26070add4aa0f4513094c8332afc4e",
    ("windows", "arm64"): "b95f5e4f5c425cedca7ee203d9afd29597e692c4924a12ed42f970537c72cc0f",
}
ROOT = Path(__file__).resolve().parents[1]
CONFIG = ROOT / ".gitleaks.toml"
NO_COMMIT = "0" * 40
USAGE = "usage: gitleaks.py staged | history | commits BASE HEAD | dir PATH"
COMMON = ["--no-banner", "--redact", "--config", str(CONFIG)]


def _platform():
    system = platform.system().lower()
    machine = platform.machine().lower()
    arch = "arm64" if machine in {"arm64", "aarch64"} else "x64"
    if (system, arch) not in CHECKSUMS:
        message = f"No pinned Gitleaks build for {system} {machine}; set GITLEAKS_BIN."
        raise SystemExit(message)
    return system, arch


def _cache_dir():
    base = os.environ.get("XDG_CACHE_HOME") or str(Path.home() / ".cache")
    return Path(base) / "stock-vision" / f"gitleaks-{VERSION}"


def ensure_binary():
    """Return the path to the pinned Gitleaks binary, downloading it if needed."""
    override = os.environ.get("GITLEAKS_BIN")
    if override:
        return override
    system, arch = _platform()
    exe = "gitleaks.exe" if system == "windows" else "gitleaks"
    target = _cache_dir() / exe
    if target.is_file():
        return str(target)
    suffix = "zip" if system == "windows" else "tar.gz"
    asset = f"gitleaks_{VERSION}_{system}_{arch}.{suffix}"
    url = RELEASE_URL.format(version=VERSION, asset=asset)
    print(f"Downloading {asset} (SHA-256 checked) ...", file=sys.stderr)
    try:
        with urllib.request.urlopen(url, timeout=120) as response:  # noqa: S310 -- fixed https URL
            data = response.read()
    except OSError as error:
        message = f"Could not download Gitleaks ({error}); set GITLEAKS_BIN to use a local copy."
        raise SystemExit(message) from error
    digest = hashlib.sha256(data).hexdigest()
    if digest != CHECKSUMS[system, arch]:
        message = f"Gitleaks archive checksum mismatch for {asset}: got {digest}."
        raise SystemExit(message)
    if suffix == "zip":
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            binary = archive.read(exe)
    else:
        with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as archive:
            member = archive.extractfile(exe)
            if member is None:
                message = f"{asset} has no {exe}."
                raise SystemExit(message)
            binary = member.read()
    target.parent.mkdir(parents=True, exist_ok=True)
    partial = target.with_suffix(".partial")
    partial.write_bytes(binary)
    partial.chmod(partial.stat().st_mode | stat.S_IXUSR)
    partial.replace(target)
    return str(target)


def build_command(binary, mode, args):
    """Return the Gitleaks command line for one mode."""
    if mode == "staged" and not args:
        return [binary, "git", "--staged", "--pre-commit", *COMMON, str(ROOT)]
    if mode == "history" and not args:
        return [binary, "git", *COMMON, str(ROOT)]
    if mode == "commits" and len(args) == 2:  # noqa: PLR2004
        base, head = args
        # A new branch push reports an all-zero base: scan only the head commit.
        log_opts = "-1 " + head if set(base) <= {"0"} else f"{base}..{head}"
        return [binary, "git", f"--log-opts={log_opts}", *COMMON, str(ROOT)]
    if mode == "dir" and len(args) == 1:
        return [binary, "dir", *COMMON, args[0]]
    raise SystemExit(USAGE)


def main(argv):
    if not argv:
        raise SystemExit(USAGE)
    with tempfile.TemporaryDirectory() as tmp:
        report = Path(tmp, "report.json")
        command = build_command(ensure_binary(), argv[0], argv[1:])
        command += ["--report-format", "json", "--report-path", str(report)]
        result = subprocess.run(  # noqa: S603
            command,
            check=False,
            cwd=ROOT,
            capture_output=True,
            text=True,
        )
        findings = json.loads(report.read_text(encoding="utf-8")) if report.is_file() else []
    for finding in findings:
        where = f"{finding['File']}:{finding['StartLine']}"
        commit = (finding.get("Commit") or "staged")[:12]
        print(f"{finding['RuleID']} at {where} (commit {commit})")
    if result.returncode and not findings:
        print("Gitleaks failed without findings; run it locally to see why.", file=sys.stderr)
    print(f"Gitleaks: {len(findings)} finding(s).")
    return result.returncode


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
