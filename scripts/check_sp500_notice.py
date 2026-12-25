# ruff: noqa: INP001, S603, S607 -- Standalone PC script that runs the owner's gh with fixed arguments.
"""Ask GitHub to file an issue for each new S&P 500 change announcement."""

import json
import re
import subprocess
import sys
from datetime import date, datetime, timedelta
from html import unescape
from http.client import HTTPException
from time import sleep
from urllib.error import HTTPError
from urllib.request import Request, urlopen

ARCHIVE_URL = "https://press.spglobal.com/index.php?s=2429&l=100"
WORKFLOW = "sp500-notice.yml"
BROKEN_TITLE = "S&P 500 check is not working"
ALERT_PREFIX = "S&P 500 change: "
# The dispatch only queues the workflow, so wait up to two minutes for its issue.
WAITS, WAIT_SECONDS = 12, 10
# A run missed while the PC slept starts before the network is back. Counting
# tries, not clock time, keeps the wait going if the PC sleeps again.
OFFLINE_TRIES, OFFLINE_SECONDS = 30, 60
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


def read_page(open_url, wait):
    request = Request(ARCHIVE_URL, headers={"User-Agent": "stock-vision-check"})
    tries = OFFLINE_TRIES
    while True:
        try:
            with open_url(request, timeout=60) as response:
                return response.read().decode("utf-8", "replace")
        except HTTPError:  # The site answered, so waiting will not help.
            raise
        except OSError:
            tries -= 1
            if not tries:
                raise
            wait(OFFLINE_SECONDS)


def gh(*args):
    done = subprocess.run(["gh", *args], check=True, capture_output=True, encoding="utf-8")
    return done.stdout


def filed_links(gh):
    """Return the links that already have an alert issue."""
    listed = gh("issue", "list", "--state", "all", "--limit", "1000", "--json", "title,body")
    bodies = [i["body"] or "" for i in json.loads(listed) if i["title"].startswith(ALERT_PREFIX)]
    return set(" ".join(bodies).split())


def file_issues(day, open_url, gh, wait=sleep):
    """Dispatch the workflow for what is new; return the exit code."""
    try:
        page = read_page(open_url, wait)
        found = notices(page, max(SINCE, day - WINDOW))
    except (HTTPException, OSError, ValueError) as error:
        print(f"Could not read the S&P announcements page ({type(error).__name__}).")
        # The workflow files this once while it stays open.
        gh("workflow", "run", WORKFLOW, "-f", f"title={BROKEN_TITLE}")
        return 1
    filed = filed_links(gh)
    new = [(link, title) for link, title in found if link not in filed]
    for link, title in new:
        gh("workflow", "run", WORKFLOW, "-f", f"title={title}", "-f", f"link={link}")
    missing = {link for link, _ in new}
    for _ in range(WAITS):
        if not missing:
            break
        wait(WAIT_SECONDS)
        missing -= filed_links(gh)
    print(f"{len(found)} recent S&P 500 notices, {len(new)} new, {len(missing)} not filed.")
    return 1 if missing else 0


if __name__ == "__main__":
    sys.exit(file_issues(date.today(), urlopen, gh))  # noqa: DTZ011 -- The PC's own date.
