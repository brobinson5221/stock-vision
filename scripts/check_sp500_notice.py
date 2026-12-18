# ruff: noqa: INP001, S603, S607 -- Standalone PC script that runs the owner's gh with fixed arguments.
"""Ask GitHub to file an issue for each new S&P 500 change announcement."""

import json
import re
import subprocess
import sys
from datetime import date, datetime, timedelta
from html import unescape
from http.client import HTTPException
from urllib.request import Request, urlopen

ARCHIVE_URL = "https://press.spglobal.com/index.php?s=2429&l=100"
WORKFLOW = "sp500-notice.yml"
BROKEN_TITLE = "S&P 500 check is not working"
# Releases before this are already pinned; older than WINDOW is past acting on.
SINCE = date(2026, 12, 5)
WINDOW = timedelta(days=30)
RELEASE = re.compile(
    r'<div class="wd_date">([^<]+)</div>\s*'
    r'<div class="wd_title"><a href="(https://press\.spglobal\.com/[^"\s]+)">([^<]+)</a>',
)
CHANGE = re.compile(r"join|add|leav|remov|delet|replac", re.IGNORECASE)


def notices(page, since):
    releases = RELEASE.findall(page)
    if not releases:
        message = "No releases found on the archive page."
        raise ValueError(message)
    found = []
    for published, link, raw in releases:
        title = " ".join(unescape(raw).split())
        day = datetime.strptime(published.strip(), "%b %d, %Y").date()  # noqa: DTZ007 -- A date only.
        if day >= since and re.search(r"S&P 500\b", title) and CHANGE.search(title):
            found.append((link, title))
    return found


def gh(*args):
    done = subprocess.run(["gh", *args], check=True, capture_output=True, encoding="utf-8")
    return done.stdout


def file_issues(day, open_url, gh):
    """Dispatch the workflow for what is new; return the exit code."""
    try:
        request = Request(ARCHIVE_URL, headers={"User-Agent": "stock-vision-check"})
        with open_url(request, timeout=60) as response:
            page = response.read().decode("utf-8", "replace")
        found = notices(page, max(SINCE, day - WINDOW))
    except (HTTPException, OSError, ValueError) as error:
        print(f"Could not read the S&P announcements page ({type(error).__name__}).")
        # Mondays only, so one bad day does not file an issue.
        if day.weekday() == 0:
            gh("workflow", "run", WORKFLOW, "-f", f"title={BROKEN_TITLE}")
        return 1
    issues = json.loads(gh("issue", "list", "--state", "all", "--limit", "1000", "--json", "body"))
    filed = " ".join(issue["body"] or "" for issue in issues).split()
    new = [(link, title) for link, title in found if link not in filed]
    for link, title in new:
        gh("workflow", "run", WORKFLOW, "-f", f"title={title}", "-f", f"link={link}")
    print(f"{len(found)} recent S&P 500 notices, {len(new)} new.")
    return 0


if __name__ == "__main__":
    sys.exit(file_issues(date.today(), urlopen, gh))  # noqa: DTZ011 -- The PC's own date.
