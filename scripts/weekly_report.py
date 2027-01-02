# ruff: noqa: INP001 -- Standalone weekly report for the collector.
"""The owner's emails: the week's stored sweep counts and the morning briefing."""

import json
from datetime import date, datetime, timedelta
from functools import partial
from http import HTTPStatus
from os import getenv
from urllib.error import HTTPError
from urllib.request import Request
from zoneinfo import ZoneInfo

KEY_ENV = "STOCK_VISION_REPORT_RESEND_KEY"
EMAIL_ENV = "STOCK_VISION_REPORT_EMAIL"
RESEND_URL = "https://api.resend.com/emails"
# Without a verified domain this sender reaches only the Resend account's own address.
SENDER = "Stock Vision <onboarding@resend.dev>"
RETRY = timedelta(minutes=10)
REGULAR_CLOSE_HOUR = 16
SEND_TIMEOUT_SECONDS = 10
# Resend's 409 names that mean "not finished yet", unlike a reused key.
BUSY = ("concurrent_idempotent_requests", "resource_locked")
# A copy of the page's frontend/src/features/private/economy.ts (the image ships no frontend);
# a test keeps the two equal.
ECONOMIC_LAST_DAY = date(2027, 12, 31)
ECONOMIC_KINDS = {
    "fed": "Fed rate decision (2:00 PM ET)",
    "cpi": "Inflation report (CPI) (8:30 AM ET)",
    "jobs": "Jobs report (8:30 AM ET)",
}
ECONOMIC_DATES = {
    "fed": "01-27 03-17 04-28 06-09 07-28 09-15 11-17",
    "cpi": "01-13 02-11 03-10 04-13 05-12 06-10 07-14 08-11 09-14 10-14 11-10 12-10",
    "jobs": "01-08 02-05 03-05 04-02 05-07 06-04 07-02 08-06 09-03 10-08 11-05 12-03",
}


def load_settings():
    """Return the private key and address, or None unless both are set."""
    key = (getenv(KEY_ENV) or "").strip()
    email = (getenv(EMAIL_ENV) or "").strip()
    return (key, email) if key and email else None


def build_message(sessions, counts):
    """Return the subject and text for ``[(day, expected sweeps)]``."""
    lines = []
    total = expected_total = 0
    for day, expected in sessions:
        record = counts.get(day.isoformat(), {})
        stored = record.get("stored", 0)
        status = record.get("status")
        note = ""
        if status is None and not stored:
            note = " (no collector record)"
        elif status not in (None, "collecting"):
            note = f" ({status.replace('_', ' ')})"
        lines.append(f"{day:%a %b} {day.day}: {stored} of {expected} stored{note}")
        total += stored
        expected_total += expected
    week = sessions[0][0] - timedelta(days=sessions[0][0].weekday())
    subject = f"Stock Vision week of {week:%b} {week.day}: {total} of {expected_total} stored"
    lines.append("")
    lines.append("A sweep that is not stored failed, never ran, or could not be saved.")
    return subject, "\n".join(lines)


def move_line(move):
    return f"{move['symbol']} {move['change']:+.2f}% to ${move['close']:,.2f}"


def economic_lines(day):
    """Return the morning email's lines for the big reports due that day."""
    if day > ECONOMIC_LAST_DAY:
        end = ECONOMIC_LAST_DAY
        saved = "The saved Fed, inflation and jobs dates"
        return [f"{saved} ran out after {end:%b} {end.day}, {end.year}."]
    return [
        f"Due today: {ECONOMIC_KINDS[kind]}."
        for kind, days in ECONOMIC_DATES.items()
        if day.year == ECONOMIC_LAST_DAY.year and f"{day:%m-%d}" in days.split()
    ]


def build_brief(sessions, data):
    """Return the subject and text for ``[(day, (opened, closed))]`` and the stored moves."""
    day, (opened, closed) = sessions[0]
    eastern = ZoneInfo("America/New_York")
    early = " (early close)" if closed.hour < REGULAR_CLOSE_HOUR else ""
    subject = f"Stock Vision brief for {day:%a %b} {day.day}"
    lines = [f"Today: {opened:%I:%M %p} to {closed:%I:%M %p} ET{early}.".replace(" 0", " ")]
    lines += [*economic_lines(day), ""]
    if data["prior_date"] is None:
        lines.append("Not enough stored sessions to compare yet.")
        return subject, "\n".join(lines)
    latest, prior = (date.fromisoformat(data[key]) for key in ("session_date", "prior_date"))
    at = datetime.fromisoformat(data["cutoff"]).astimezone(eastern)
    subject += f": {data['up']} up, {data['down']} down"
    lines.append(
        f"{latest:%a %b} {latest.day} against {prior:%a %b} {prior.day}, "
        f"last stored prices ({at.hour % 12 or 12}:{at:%M %p} ET):",
    )
    counted = f"{data['up']} up, {data['down']} down, {data['unchanged']} unchanged."
    # Absent until the watchlist migration is applied, and empty while the owner has it off.
    if watch := data.get("watch"):
        lines += ["", "Your watchlist:"]
        lines += [move_line(move) for move in watch if move["change"] is not None]
        if missing := [move["symbol"] for move in watch if move["change"] is None]:
            lines.append(f"Not compared (no stored price): {', '.join(missing)}.")
        lines.append("")
        counted = f"Market: {counted}"
    lines.append(counted)
    for title, key in (("Top gainers", "gainers"), ("Top losers", "losers")):
        lines += ["", f"{title}:"]
        lines += [move_line(move) for move in data[key]] or ["None."]
    return subject, "\n".join(lines)


def post_email(settings, key_suffix, subject, text, open_url, *, report="weekly_report"):  # noqa: PLR0913 -- Injected opener.
    """Send once; the result never carries the key, address, or response text."""
    key, email = settings
    period = "week" if report == "weekly_report" else "brief"
    body = {"from": SENDER, "to": [email], "subject": subject, "text": text}
    request = Request(
        RESEND_URL,
        data=json.dumps(body).encode(),
        method="POST",
        headers={
            "Authorization": f"Bearer {key}",
            "Content-Type": "application/json",
            # Resend rejects requests without one.
            "User-Agent": "stock-vision-collector",
            "Idempotency-Key": f"stock-vision-{period}-{key_suffix}",
        },
    )
    try:
        with open_url(request, timeout=SEND_TIMEOUT_SECONDS):
            return {report: "sent"}
    except HTTPError as error:
        retry = (
            error.code == HTTPStatus.TOO_MANY_REQUESTS
            or error.code >= HTTPStatus.INTERNAL_SERVER_ERROR
        )
        if error.code == HTTPStatus.CONFLICT:
            try:
                name = json.loads(error.read()).get("name")
            except AttributeError, OSError, ValueError:
                name = None
            if name == "invalid_idempotent_request":
                # An earlier process already used this key, so that email went out.
                return {report: "already_sent"}
            retry = name in BUSY
        return {report: "failed", "status": error.code, "retry": retry}
    except OSError:
        return {report: "failed"}


def deliver(  # noqa: PLR0913 -- Injected for tests.
    sessions,
    fetch,
    post,
    deadline,
    *,
    bounded,
    emit,
    clock,
    wait,
    build=build_message,
    name="weekly_report",
):
    """Try every ten minutes until sent, a hopeless answer, or the deadline.

    ``bounded(call, failed)`` runs a call with a time limit, so nothing here can
    delay the next session. The message is built once, so retries match it.
    """
    message = None
    while True:
        if message is None:
            counted = bounded(lambda: {"counts": fetch(sessions[0][0], sessions[-1][0])}, {})
            if counted.get("counts") is not None:
                message = build(sessions, counted["counts"])
        result = {name: "failed"}
        if message is not None:
            result = bounded(partial(post, *message), result)
        retry = result.pop("retry", True) and result[name] == "failed"
        emit(result)
        if not retry or clock() + RETRY >= deadline:
            return
        wait(RETRY.total_seconds())


def build_recap(sessions, data):
    """Return the subject and text for the week's sessions and stored moves."""
    week = sessions[0][0] - timedelta(days=sessions[0][0].weekday())
    subject = f"Stock Vision recap, week of {week:%b} {week.day}"
    if data["session_date"] is None or data["prior_date"] is None:
        return subject, "Not enough stored sessions to compare this week."
    latest, prior = (date.fromisoformat(data[key]) for key in ("session_date", "prior_date"))
    subject += f": {data['up']} up, {data['down']} down"
    lines = [
        f"Last stored prices, {latest:%a %b} {latest.day} against {prior:%a %b} {prior.day}:",
        f"{data['up']} up, {data['down']} down, {data['unchanged']} unchanged.",
    ]
    for title, key in (("Top gainers", "gainers"), ("Top losers", "losers")):
        lines += ["", f"{title}:"]
        lines += [
            f"{move['symbol']} {move['change']:+.2f}% to ${move['close']:,.2f}"
            for move in data[key]
        ] or ["None."]
    return subject, "\n".join(lines)


def build_month(previous, sessions, data):
    """Return the month's subject and text; ``previous`` is last month's final trading day."""
    month = f"{sessions[0][0]:%B %Y}"
    if data["start_date"] is None or data["end_date"] is None:
        return f"Stock Vision recap, {month}", "Not enough stored sessions to compare this month."
    start, end = (date.fromisoformat(data[key]) for key in ("start_date", "end_date"))
    days = f"{start:%b} {start.day} to {end:%b} {end.day}"
    full = (start, end, data["stored_days"]) == (previous, sessions[-1][0], len(sessions))
    subject = f"Stock Vision recap, {month}" if full else f"Stock Vision recap, {days}"
    subject += f": {data['up']} up, {data['down']} down"
    covered = f"{data['stored_days']} of {len(sessions)} trading days of {month} stored"
    lines = [
        f"{'Full' if full else 'Partial'} month: {covered}.",
        f"Changes are between the last stored prices of {days}.",
        f"{data['up']} up, {data['down']} down, {data['unchanged']} unchanged.",
        "",
        "Best sectors (median stock):",
    ]
    lines += [f"{item['sector']} {item['change']:+.2f}%" for item in data["sectors"]] or ["None."]
    for title, key in (("Top gainers", "gainers"), ("Top losers", "losers")):
        lines += ["", f"{title}:"]
        lines += [
            f"{move['symbol']} {move['change']:+.2f}% to ${move['close']:,.2f}"
            for move in data[key]
        ] or ["None."]
    return subject, "\n".join(lines)
