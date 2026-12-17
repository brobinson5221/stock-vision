# ruff: noqa: INP001 -- A standalone script run by a workflow.
"""Print S&P 500 change announcements as `link<TAB>title`, or exit 1 if unreadable."""

import re
import sys
from datetime import date, datetime
from html import unescape
from urllib.request import Request, urlopen

ARCHIVE_URL = "https://press.spglobal.com/index.php?s=2429&l=100"
SINCE = date(2026, 12, 5)  # The December 4 notice is already pinned.
RELEASE = re.compile(
    r'<div class="wd_date">([^<]+)</div>\s*'
    r'<div class="wd_title"><a href="(https://press\.spglobal\.com/[^"\s]+)">([^<]+)</a>',
)
CHANGE = re.compile(r"join|add|leav|remov|delet|replac", re.IGNORECASE)


def notices(page):
    releases = RELEASE.findall(page)
    if not releases:
        message = "No releases found on the archive page."
        raise ValueError(message)
    found = []
    for published, link, raw in releases:
        title = " ".join(unescape(raw).split())
        day = datetime.strptime(published.strip(), "%b %d, %Y").date()  # noqa: DTZ007 -- A date only.
        if day >= SINCE and re.search(r"S&P 500\b", title) and CHANGE.search(title):
            found.append((link, title))
    return found


def main():
    try:
        request = Request(ARCHIVE_URL, headers={"User-Agent": "stock-vision-check"})
        with urlopen(request, timeout=60) as response:  # noqa: S310
            found = notices(response.read().decode("utf-8", "replace"))
    except (OSError, ValueError) as error:
        reason = getattr(error, "code", None) or type(error).__name__
        print(f"Could not read the S&P announcements page ({reason}).", file=sys.stderr)
        return 1
    for link, title in found:
        sys.stdout.buffer.write(f"{link}\t{title}\n".encode())
    return 0


if __name__ == "__main__":
    sys.exit(main())
