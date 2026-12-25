# ruff: noqa: INP001, S101 -- Offline page fixtures with synthetic companies.
import json
import sys
from datetime import date
from email.message import Message
from io import BytesIO
from pathlib import Path
from urllib.error import HTTPError

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
import check_sp500_notice as check

FRIDAY = date(2027, 3, 5)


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


def fake_gh(*issues, files=True):
    listed = [{"title": title, "body": body} for title, body in issues]
    runs = []

    def gh(*args):
        if args[0] == "issue":
            return json.dumps(listed)
        runs.append(args)
        if files and args[-1].startswith("link="):
            body = "See " + args[-1].removeprefix("link=")
            listed.append({"title": check.ALERT_PREFIX + "new", "body": body})
        return ""

    return gh, runs


def no_wait(_seconds):
    pass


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


def test_dispatches_only_links_without_an_alert_issue():
    page = release("Mar 4, 2027", "filed", "Aaa Set to Join S&P 500") + release(
        "Mar 5, 2027",
        "new",
        "Bbb Set to Join S&P 500",
    )
    gh, runs = fake_gh(
        (check.ALERT_PREFIX + "Aaa", "See https://press.spglobal.com/filed\n"),
        ("A note", "Background https://press.spglobal.com/new"),
    )

    assert check.file_issues(FRIDAY, serve(page), gh, no_wait) == 0
    assert [run[-1] for run in runs] == ["link=https://press.spglobal.com/new"]


def test_fails_when_the_workflow_files_nothing():
    gh, _ = fake_gh(files=False)
    page = release("Mar 5, 2027", "new", "Bbb Set to Join S&P 500")

    assert check.file_issues(FRIDAY, serve(page), gh, no_wait) == 1


@pytest.mark.parametrize("page", [None, "<html>blocked</html>"])
def test_an_unreadable_page_fails_and_reports(page):
    gh, runs = fake_gh()

    assert check.file_issues(FRIDAY, serve(page), gh, no_wait) == 1
    assert [run[-1] for run in runs] == [f"title={check.BROKEN_TITLE}"]


def test_waits_for_the_network_after_the_pc_wakes():
    page = release("Mar 5, 2027", "new", "Bbb Set to Join S&P 500")
    gh, runs = fake_gh()
    calls, waits = [], []

    def open_url(request, **kwargs: object):
        calls.append(request)
        return serve(page if waits[1:] else None)(request, **kwargs)

    assert check.file_issues(FRIDAY, open_url, gh, waits.append) == 0
    assert waits[:2] == [check.OFFLINE_SECONDS] * 2
    assert [run[-1] for run in runs] == ["link=https://press.spglobal.com/new"]


def test_a_blocked_page_is_reported_without_waiting():
    gh, runs = fake_gh()
    waits = []

    def open_url(request, **_kwargs: object):
        raise HTTPError(request.full_url, 403, "Forbidden", Message(), None)

    assert check.file_issues(FRIDAY, open_url, gh, waits.append) == 1
    assert waits == []
    assert [run[-1] for run in runs] == [f"title={check.BROKEN_TITLE}"]
