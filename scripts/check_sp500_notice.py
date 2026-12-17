# ruff: noqa: INP001 -- Standalone notice check for the collector.
"""Find S&P 500 change announcements and word the email about them."""

import re
from datetime import datetime, timedelta
from hashlib import sha256
from html import unescape
from http.client import HTTPException
from urllib.error import HTTPError
from urllib.request import Request

ARCHIVE_URL = "https://press.spglobal.com/index.php?s=2429&l=100"
TIMEOUT_SECONDS = 8
# A notice is repeated for this many days, so a missed run loses nothing.
REPEAT = timedelta(days=2)
RELEASE = re.compile(
    r'<div class="wd_date">([^<]+)</div>\s*'
    r'<div class="wd_title"><a href="(https://press\.spglobal\.com/[^"\s]+)">([^<]+)</a>',
)
CHANGE = re.compile(r"join|add|leav|remov|delet|replac", re.IGNORECASE)
STEPS = """This alert is best effort. Read every effective date in each notice;
some can be the same day.

1. Ask an agent to draft the pin PR for each date (it needs the private list).
2. Merge that PR. Then, before the effective date and outside 9:20 AM to 4 PM ET,
   update STOCK_VISION_SP500_CHANGES on Hostless and redeploy the collector with the
   merged pin. A setting that does not match the deployed pin skips the session.
3. Load the new names with scripts/load_reference.py.
4. If a session already ran on the old list, note it in the deployment history."""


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


def message_for(day, open_url):
    """Return ``(result, email)``; email is ``(key, subject, text)`` or None.

    The result carries only a status and a count, never page or exception text.
    """
    try:
        request = Request(ARCHIVE_URL, headers={"User-Agent": "stock-vision-check"})
        with open_url(request, timeout=TIMEOUT_SECONDS) as response:
            found = notices(response.read().decode("utf-8", "replace"), day - REPEAT)
    except (HTTPException, OSError, ValueError) as error:
        result = {"sp500_notice": "unreadable"}
        if isinstance(error, HTTPError):
            result["status"] = error.code
        if day.weekday():
            return result, None
        # Mondays only, so a blocked page is noticed without a daily email.
        text = "The collector could not read the S&P announcements page. Check the list by hand."
        return result, (f"sp500-broken-{day}", "Stock Vision: S&P 500 check is not working", text)
    if not found:
        return {"sp500_notice": "none"}, None
    lines = [f"{title}\n{link}" for link, title in found]
    text = "\n\n".join([*lines, STEPS])
    key = f"sp500-{day}-{sha256(text.encode()).hexdigest()[:16]}"
    return {"sp500_notice": "found", "count": len(found)}, (
        key,
        "Stock Vision: S&P 500 change",
        text,
    )
