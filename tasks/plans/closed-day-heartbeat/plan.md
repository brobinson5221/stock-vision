# Closed-day heartbeat

The Healthchecks schedule is `*/5 10-15 * * 1-5` America/New_York, 15 minute grace. The collector
pings only after a passing sweep, so weekday NYSE holidays and 1:00 PM closes raise false alerts.
`scripts/public_session.py` already holds the NYSE calendar (checked against the NYSE Group notice for
2026-2028: all dates match), so no new calendar is needed.

## Steps

1. Add `cover_closed_hours(start, eastern)` to `scripts/public_session.py`: when the heartbeat is set,
   wait for each 5-minute slot from 10:00 to 15:55 Eastern at or after `start`, and ping it with the
   existing non-blocking `start_ping`.
2. `run_market_days` calls it, inline, for:
   - a weekday NYSE holiday, from the current time;
   - a session this process ran that passed, from the session close (no slot on a 4:00 PM close).
3. It does not call it for a weekend, `calendar_unavailable`, `universe_invalid`, a failed session, or any
   missed start window, including a restart after an early close (a new process has no record that the
   session passed): those are real problems and must still alert.
4. Tests in `tests/unit/test_public_session.py` with a fake clock and fixed dates. Update the runbook,
   the collector rules and README; drop the manual pause.

## Edge cases

- Inline pinging on an early close delays the weekly report and the fundamentals fetch until about
  4:00 PM ET on those days (5 days in 2026-2028). Both still finish well before the next session.
- The 1:00 PM close: the last sweep's ping lands just before or after 1:00; slots from 13:00 follow.

## Acceptance

- 2026-12-24: pings continue 13:00-15:55. 2026-12-25: pings 10:00-15:55.
- A normal day and a weekend add no ping. A failed early-close session adds no ping.
