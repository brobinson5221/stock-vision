# ruff: noqa: INP001 -- Standalone private job, run by hand on the owner's PC.
"""Fetch company websites, industries and descriptions into the owner-only table.

Websites and industries come from Finnhub; descriptions come from Wikipedia
(CC BY-SA 4.0), found through its list of S&P 500 companies. Prints counts only.
"""

import argparse
import json
import sys
import time
from html.parser import HTMLParser
from http import HTTPStatus
from urllib.parse import quote, unquote

import httpx
from publish_fundamentals import KEY_ENV, PAUSE, secret
from publish_snapshot import DSN_ENV, Publisher, connector

PROFILE_URL = "https://finnhub.io/api/v1/stock/profile2"
WIKI_URL = "https://en.wikipedia.org/w/api.php"
ARTICLE = "https://en.wikipedia.org/wiki/"
# Wikimedia refuses requests without a descriptive agent.
AGENT = "stock-vision-company-info/1.0 (personal project; python-httpx)"
BATCH = 20  # Wikipedia's most intro extracts in one request.
# Wikipedia allows about ten requests a minute from an agent with no contact address.
WIKI_PAUSE = 7
# The database refuses anything longer.
WEBSITE, INDUSTRY, DESCRIPTION, LINK = 300, 100, 1500, 500
MESSAGES = {
    "no_tickers": "No snapshot tickers are available.",
    "key_refused": "Finnhub refused the API key.",
    "no_list": "Wikipedia's company list could not be read; the stored values were kept.",
    "too_little_data": "Too little data came back; the stored values were kept.",
}


class Constituents(HTMLParser):
    """Map each symbol in the list's table to the article its company name links."""

    def __init__(self):
        super().__init__()
        self.articles = {}
        self.inside = False
        self.cells = []
        self.title = None

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "table":
            self.inside = attrs.get("id") == "constituents"
        elif not self.inside:
            return
        elif tag == "tr":
            self.cells, self.title = [], None
        elif tag == "td":
            self.cells.append("")
        elif tag == "a" and len(self.cells) == 2 and self.title is None:  # noqa: PLR2004
            href = attrs.get("href") or ""
            # A red link has no article; it points at an editing page instead.
            if href.startswith("/wiki/"):
                self.title = unquote(href.removeprefix("/wiki/").split("#")[0]).replace("_", " ")

    def handle_data(self, data):
        if self.inside and self.cells:
            self.cells[-1] += data

    def handle_endtag(self, tag):
        if tag == "table":
            self.inside = False
        elif tag == "tr" and self.inside and self.title:
            self.articles[self.cells[0].strip()] = self.title


def wiki(client, sleep, **params: str):
    """Return one Wikipedia API answer's body, or raise ValueError."""
    params |= {"format": "json", "formatversion": "2"}
    try:
        for attempt in range(2):
            sleep(WIKI_PAUSE)
            response = client.get(WIKI_URL, params=params)
            if response.status_code != HTTPStatus.TOO_MANY_REQUESTS or attempt:
                break
            wait = response.headers.get("retry-after", "")
            sleep(min(int(wait), 300) if wait.isdigit() else 60)
        response.raise_for_status()
        return response.json()
    except httpx.HTTPError:
        raise ValueError from None


def article_titles(client, sleep):
    """Return {symbol: article title}, or {} when the list cannot be read."""
    try:
        body = wiki(
            client,
            sleep,
            action="parse",
            page="List of S&P 500 companies",
            prop="text",
            redirects="1",
        )
        parser = Constituents()
        parser.feed(body["parse"]["text"])
    except ValueError, KeyError, TypeError:
        return {}
    return parser.articles


def intros(client, titles, sleep):
    """Return {asked title: (first sentences, final title)} for the titles Wikipedia answered."""
    found = {}
    for start in range(0, len(titles), BATCH):
        batch = titles[start : start + BATCH]
        try:
            query = wiki(
                client,
                sleep,
                action="query",
                prop="extracts|pageprops",
                ppprop="disambiguation",
                exintro="1",
                explaintext="1",
                exsentences="3",
                exlimit=str(BATCH),
                redirects="1",
                titles="|".join(batch),
            )["query"]
            # Wikipedia renames a title twice at most: spelling, then redirect.
            renames = [
                {item["from"]: item["to"] for item in query.get(step, [])}
                for step in ("normalized", "redirects")
            ]
            pages = {page["title"]: page for page in query["pages"]}
            for asked in batch:
                final = asked
                for rename in renames:
                    final = rename.get(final, final)
                page = pages.get(final, {})
                text = page.get("extract")
                if isinstance(text, str) and text.strip() and "pageprops" not in page:
                    found[asked] = (text.strip(), final)
        except ValueError, KeyError, TypeError, AttributeError:
            continue  # This batch keeps its stored descriptions.
    return found


def profile(client, symbol, sleep):
    """Return the symbol's Finnhub profile, or None if Finnhub did not answer."""
    for attempt in range(2):
        sleep(PAUSE)
        try:
            response = client.get(PROFILE_URL, params={"symbol": symbol})
            if response.status_code in (HTTPStatus.UNAUTHORIZED, HTTPStatus.FORBIDDEN):
                message = "Finnhub refused the API key."
                raise PermissionError(message)
            if response.status_code == HTTPStatus.TOO_MANY_REQUESTS and attempt == 0:
                sleep(60)
                continue
            response.raise_for_status()
            body = response.json()
        except httpx.HTTPError, ValueError:
            continue
        return body if isinstance(body, dict) else None
    return None


def clean(value, longest):
    """Return the value as storable text, or None."""
    if not isinstance(value, str):
        return None
    # A NUL or a lone surrogate cannot be stored and would reject the whole payload.
    text = value.encode("utf-8", "ignore").decode().replace("\0", "").strip()
    return text[:longest].strip() or None


def to_row(symbol, body, intro):
    website = clean(body.get("weburl"), WEBSITE + 1)
    if website and (len(website) > WEBSITE or not website.startswith(("https://", "http://"))):
        website = None
    description = article = None
    if intro:
        text, title = intro
        link = ARTICLE + quote(title.replace(" ", "_"))
        if len(link) <= LINK and (description := clean(text, DESCRIPTION)):
            article = link
    return {
        "symbol": symbol,
        "website": website,
        "industry": clean(body.get("finnhubIndustry"), INDUSTRY),
        "description": description,
        "article": article,
    }


def collect(finnhub, wikipedia, symbols, sleep=time.sleep):
    """Return the answered symbols' rows, or a result word when nothing should be published."""
    titles = article_titles(wikipedia, sleep)
    if not titles:
        return "no_list"
    found = intros(wikipedia, sorted({titles[s] for s in symbols if s in titles}), sleep)
    rows = []
    for symbol in sorted(symbols):
        body = profile(finnhub, symbol, sleep)
        if body is not None:
            rows.append(to_row(symbol, body, found.get(titles.get(symbol))))
    described = sum(row["description"] is not None for row in rows)
    print(json.dumps({"symbols": len(symbols), "answered": len(rows), "described": described}))
    enough = len(rows) >= 0.9 * len(symbols) and described >= 0.5 * len(symbols)
    return rows if rows and enough else "too_little_data"


def client(headers):
    return httpx.Client(headers=headers, timeout=20, follow_redirects=False, trust_env=False)


def run(key, publisher):
    """Fetch and publish the snapshot tickers' company details; return a fixed result word."""
    symbols = publisher.snapshot_symbols()
    if not symbols:
        return "no_tickers"
    with client({"X-Finnhub-Token": key}) as finnhub, client({"User-Agent": AGENT}) as wikipedia:
        try:
            rows = collect(finnhub, wikipedia, symbols)
        except PermissionError:
            return "key_refused"
    return rows if isinstance(rows, str) else publisher.publish_companies(rows)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ca", help="Supabase root certificate file")
    args = parser.parse_args()
    key = secret(KEY_ENV, "stock-vision.finnhub.io", "finnhub-api")
    dsn = secret(DSN_ENV, "stock-vision.supabase", "writer-dsn")
    if not key or not dsn:
        parser.error("Save the Finnhub key and writer connection string first (see the runbook).")
    try:
        result = run(key, Publisher(connector(dsn, args.ca)))
    except OSError, ValueError:
        # Never echo exception text: it can carry the connection string.
        print("Check the certificate file and connection string.", file=sys.stderr)
        return 1
    if result in MESSAGES:
        print(MESSAGES[result], file=sys.stderr)
        return 1
    print(json.dumps({"publish": result}))
    return int(result != "published")


if __name__ == "__main__":
    raise SystemExit(main())
