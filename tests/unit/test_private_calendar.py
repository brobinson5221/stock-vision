# ruff: noqa: INP001, S101 -- Pytest tests outside the installed package.
"""The private page labels sessions from the same NYSE calendar the collector uses."""

import json
import re
from datetime import date
from pathlib import Path
from runpy import run_path

ROOT = Path(__file__).parents[2]
COLLECTOR = run_path(str(ROOT / "scripts" / "public_session.py"))
REPORT = run_path(str(ROOT / "scripts" / "weekly_report.py"))
PAGE = json.loads((ROOT / "frontend/src/features/private/nyse_calendar.json").read_text())


def test_private_page_calendar_matches_the_collector():
    assert PAGE["holidays"] == {
        str(year): sorted(days) for year, days in COLLECTOR["NYSE_HOLIDAYS"].items()
    }
    assert PAGE["early_closes"] == {
        str(year): sorted(days) for year, days in COLLECTOR["NYSE_EARLY_CLOSES"].items()
    }


def economy_page():
    """Return the page's typed-in dates, read from its TypeScript."""
    text = (ROOT / "frontend/src/features/private/economy.ts").read_text(encoding="utf-8")
    block = text[text.index("const DATES") : text.index("export interface")]
    dates = {
        kind: re.findall(r'"(\d\d-\d\d)"', days)
        for kind, days in re.findall(r"^  (\w+): \[(.*?)\],$", block, re.MULTILINE)
    }
    kinds = {
        kind: f"{name} ({when})"
        for kind, name, when in re.findall(
            r'(\w+): \{ short: "\w+", name: "(.+?)", time: "(.+?)" \}',
            text,
        )
    }
    last = date.fromisoformat(re.search(r'LAST_DAY = "(.+?)"', text).group(1))
    year = re.search(r"date: `(\d{4})-\$\{day\}`", text).group(1)
    return dates, kinds, last, int(year)


def test_email_and_page_hold_the_same_economic_dates():
    dates, kinds, last, year = economy_page()
    assert set(dates) == set(kinds) == {"fed", "cpi", "jobs"}
    assert dates == {kind: days.split() for kind, days in REPORT["ECONOMIC_DATES"].items()}
    assert kinds == REPORT["ECONOMIC_KINDS"]
    assert last == REPORT["ECONOMIC_LAST_DAY"]
    assert year == last.year
