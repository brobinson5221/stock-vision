# ruff: noqa: INP001, S101 -- Offline page fixtures with synthetic companies.
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
import check_sp500_notice as check


def release(day, slug, title):
    return (
        f'<li class="wd_item"><div class="wd_date">{day}</div>\n'
        f'\t<div class="wd_title"><a href="https://press.spglobal.com/{slug}">{title}</a></div></li>'
    )


def test_keeps_only_new_sp500_changes():
    page = "".join(
        [
            release(
                "Mar 5, 2027",
                "join",
                "Aaa to Join S&amp;P 500; Bbb to Join S&P MidCap 400",
            ),
            release("Mar 4, 2027", "today", "Ccc Added to the S&P 500, Ddd Set to Join S&P 500"),
            release("Mar 3, 2027", "out", "Eee to be Removed from S&P 500"),
            release("Mar 2, 2027", "added", "Iii Added to the S&amp;P 500"),
            release("Mar 2, 2027", "mid", "Fff Set to Join S&P MidCap 400 and S&P SmallCap 600"),
            release("Mar 1, 2027", "hundred", "Ggg Set to Join S&P 100"),
            release("Feb 28, 2027", "level", "S&P 500 Earnings Report"),
            release("Dec 4, 2026", "old", "Hhh Set to Join S&P 500"),
        ],
    )

    assert [link.rsplit("/", 1)[1] for link, _ in check.notices(page)] == [
        "join",
        "today",
        "out",
        "added",
    ]
    assert check.notices(page)[0][1] == "Aaa to Join S&P 500; Bbb to Join S&P MidCap 400"


def test_a_page_without_releases_is_an_error():
    with pytest.raises(ValueError, match="No releases"):
        check.notices("<html>blocked</html>")
