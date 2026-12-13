"""Validate the project's <agent>/<type>/<description> branch convention.

Codex branches start with codex/ and Claude branches start with claude/.
Dependabot update branches (dependabot/<ecosystem>/...) are also accepted.
"""

# ruff: noqa: INP001 -- Standalone repository utility, not an application package.
import argparse
import re
import sys


def is_valid_branch(branch: str) -> bool:
    # Dependabot names its own branches; the config in .github/dependabot.yml fixes the ecosystems.
    if re.fullmatch(r"dependabot/(npm_and_yarn|uv|github_actions)/[A-Za-z0-9._@/~+-]+", branch):
        return True
    return (
        re.fullmatch(
            r"(codex|claude)/(feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)/"
            r"[a-z0-9]+(?:-[a-z0-9]+)*",
            branch,
        )
        is not None
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("branch")
    if not is_valid_branch(parser.parse_args().branch):
        sys.exit("Expected codex/ or claude/, then <type>/<lowercase-kebab-description>.")
