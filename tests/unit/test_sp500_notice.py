# ruff: noqa: INP001, S101 -- Offline page fixtures with synthetic companies.
import sys
from datetime import date
from email.message import Message
from http.client import IncompleteRead
from io import BytesIO
from pathlib import Path
from urllib.error import HTTPError

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
import check_sp500_notice as check

FRIDAY, MONDAY = date(2027, 3, 5), date(2027, 3, 8)


def release(day, slug, title):
    return (
        f'<li class="wd_item"><div class="wd_date">{day}</div>\n'
        f'<div class="wd_title"><a href="https://press.spglobal.com/{slug}">{title}</a></div></li>'
    )


def serve(*pages):
    queue = list(pages)

    def open_url(_request, **_kwargs: object):
        page = queue.pop(0)
        if isinstance(page, int):
            raise HTTPError(check.ARCHIVE_URL, page, "blocked", Message(), None)
        return BytesIO(page.encode())

    return open_url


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


def test_email_key_changes_when_a_new_notice_appears():
    first = release("Mar 5, 2027", "one", "Aaa Set to Join S&P 500")
    both = first + release("Mar 5, 2027", "two", "Bbb Set to Join S&P 500")
    open_url = serve(first, first, both)

    keys = [check.message_for(FRIDAY, open_url)[1][0] for _ in range(3)]

    assert keys[0] == keys[1] != keys[2]


def test_nothing_new_sends_nothing():
    page = release("Mar 1, 2027", "old", "Aaa Set to Join S&P 500")

    assert check.message_for(FRIDAY, serve(page)) == ({"sp500_notice": "none"}, None)


@pytest.mark.parametrize(("page", "extra"), [(403, {"status": 403}), ("<html></html>", {})])
def test_an_unreadable_page_emails_only_on_mondays(page, extra):
    result = {"sp500_notice": "unreadable", **extra}

    assert check.message_for(FRIDAY, serve(page)) == (result, None)
    status, email = check.message_for(MONDAY, serve(page))
    assert status == result
    assert email[0] == "sp500-broken-2027-03-08"


def test_a_cut_off_page_counts_as_unreadable():
    def open_url(_request, **_kwargs: object):
        partial = b""
        raise IncompleteRead(partial)

    status, email = check.message_for(MONDAY, open_url)

    assert status == {"sp500_notice": "unreadable"}
    assert email is not None
