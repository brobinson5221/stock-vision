# ruff: noqa: INP001, S101 -- Offline page fixtures with synthetic companies.
import json
import sys
from datetime import date
from io import BytesIO
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
import check_sp500_notice as check

FRIDAY, MONDAY = date(2027, 3, 5), date(2027, 3, 8)


def release(day, slug, title):
    return (
        f'<li class="wd_item"><div class="wd_date">{day}</div>\n'
        f'<div class="wd_title"><a href="https://press.spglobal.com/{slug}">{title}</a></div></li>'
    )


def serve(page):
    def open_url(_request, **_kwargs: object):
        if page is None:
            raise OSError
        return BytesIO(page.encode())

    return open_url


def fake_gh(*bodies):
    runs = []

    def gh(*args):
        if args[0] == "issue":
            return json.dumps([{"body": body} for body in bodies])
        runs.append(args)
        return ""

    return gh, runs


def test_keeps_only_recent_sp500_changes():
    page = "".join(
        [
            release("Mar 5, 2027", "join", "Aaa to Join S&amp;P 500; Bbb to Join S&P MidCap 400"),
            release("Mar 4, 2027", "out", "Ccc to be Removed from S&P 500"),
            release("Mar 3, 2027", "added", "Ddd Added to the S&amp;P 500"),
            release("Mar 3, 2027", "mid", "Eee Set to Join S&P MidCap 400 and S&P SmallCap 600"),
            release("Mar 3, 2027", "hundred", "Fff Set to Join S&P 100"),
            release("Mar 3, 2027", "level", "S&P 500 Earnings Report"),
            release("Mar 2, 2027", "old", "Ggg Set to Join S&P 500"),
        ],
    )

    found = check.notices(page, date(2027, 3, 3))

    assert [link.rsplit("/", 1)[1] for link, _ in found] == ["join", "out", "added"]
    assert found[0][1] == "Aaa to Join S&P 500; Bbb to Join S&P MidCap 400"


def test_dispatches_only_links_without_an_issue():
    page = release("Mar 4, 2027", "filed", "Aaa Set to Join S&P 500") + release(
        "Mar 5, 2027",
        "new",
        "Bbb Set to Join S&P 500",
    )
    gh, runs = fake_gh("S&P announced: https://press.spglobal.com/filed\n", None)

    assert check.file_issues(FRIDAY, serve(page), gh) == 0
    assert [run[-1] for run in runs] == ["link=https://press.spglobal.com/new"]


@pytest.mark.parametrize(("day", "dispatched"), [(FRIDAY, 0), (MONDAY, 1)])
@pytest.mark.parametrize("page", [None, "<html>blocked</html>"])
def test_an_unreadable_page_fails_and_reports_on_mondays(page, day, dispatched):
    gh, runs = fake_gh()

    assert check.file_issues(day, serve(page), gh) == 1
    assert len(runs) == dispatched
    assert all("link=" not in part for run in runs for part in run)
