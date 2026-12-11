# ruff: noqa: INP001, S101 -- Pytest tests outside the installed package.
"""The private page labels sessions from the same NYSE calendar the collector uses."""

import json
from pathlib import Path
from runpy import run_path

ROOT = Path(__file__).parents[2]
COLLECTOR = run_path(str(ROOT / "scripts" / "public_session.py"))
PAGE = json.loads((ROOT / "frontend/src/features/private/nyse_calendar.json").read_text())


def test_private_page_calendar_matches_the_collector():
    assert PAGE["holidays"] == {
        str(year): sorted(days) for year, days in COLLECTOR["NYSE_HOLIDAYS"].items()
    }
    assert PAGE["early_closes"] == {
        str(year): sorted(days) for year, days in COLLECTOR["NYSE_EARLY_CLOSES"].items()
    }
