# ruff: noqa: INP001 -- Standalone weekly report for the collector.
"""Email the owner how many sweeps of the week were stored, as counts only."""

import json
from datetime import timedelta
from functools import partial
from http import HTTPStatus
from os import getenv
from urllib.error import HTTPError
from urllib.request import Request

KEY_ENV = "STOCK_VISION_REPORT_RESEND_KEY"
EMAIL_ENV = "STOCK_VISION_REPORT_EMAIL"
RESEND_URL = "https://api.resend.com/emails"
# Without a verified domain this sender reaches only the Resend account's own address.
SENDER = "Stock Vision <onboarding@resend.dev>"
RETRY = timedelta(minutes=10)
SEND_TIMEOUT_SECONDS = 10
# Resend's 409 names that mean "not finished yet", unlike a reused key.
BUSY = ("concurrent_idempotent_requests", "resource_locked")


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


def post_email(settings, week, subject, text, open_url):
    """Send once; the result never carries the key, address, or response text."""
    key, email = settings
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
            "Idempotency-Key": f"stock-vision-week-{week}",
        },
    )
    try:
        with open_url(request, timeout=SEND_TIMEOUT_SECONDS):
            return {"weekly_report": "sent"}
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
                # An earlier process already used this week's key, so that email went out.
                return {"weekly_report": "already_sent"}
            retry = name in BUSY
        return {"weekly_report": "failed", "status": error.code, "retry": retry}
    except OSError:
        return {"weekly_report": "failed"}


def deliver(sessions, fetch, post, deadline, *, bounded, emit, clock, wait):  # noqa: PLR0913 -- Injected for tests.
    """Try every ten minutes until sent, a hopeless answer, or the deadline.

    ``bounded(call, failed)`` runs a call with a time limit, so nothing here can
    delay the next session. The message is built once, so retries match it.
    """
    message = None
    while True:
        if message is None:
            counted = bounded(lambda: {"counts": fetch(sessions[0][0], sessions[-1][0])}, {})
            if counted.get("counts") is not None:
                message = build_message(sessions, counted["counts"])
        result = {"weekly_report": "failed"}
        if message is not None:
            result = bounded(partial(post, *message), result)
        retry = result.pop("retry", True) and result["weekly_report"] == "failed"
        emit(result)
        if not retry or clock() + RETRY >= deadline:
            return
        wait(RETRY.total_seconds())
