import assert from "node:assert/strict";
import test from "node:test";
import { easternInstant } from "../../src/features/private/market.ts";
import { dueEmails, expectedSweeps, readEmails, recentSessions } from "../../src/features/private/status.ts";

test("counts sweeps for full and early-close sessions, newest first", () => {
  const sessions = recentSessions(easternInstant("2026-12-25", 12, 0));
  assert.equal(sessions.length, 10);
  assert.deepEqual(sessions.slice(0, 2).map((item) => [item.date, expectedSweeps(item)]),
    [["2026-12-24", 41], ["2026-12-23", 77]]);
});

test("lists due emails from the first record on, with the week's and month's last ones", () => {
  const recorded = (report: string, session_date: string) =>
    ({ report, session_date, sent: true, recorded_at: `${session_date}T13:30:00Z` });
  const records = readEmails([recorded("morning_brief", "2026-12-30")])!;
  const due = dueEmails(easternInstant("2027-01-04", 10, 0), records);
  assert.deepEqual(due.map((item) => `${item.date} ${item.report} ${item.record ? "yes" : "no"}`), [
    "2027-01-04 morning_brief no",
    "2026-12-31 weekly_report no",
    "2026-12-31 weekend_recap no",
    "2026-12-31 monthly_recap no",
    "2026-12-31 morning_brief no",
    "2026-12-30 morning_brief yes",
  ]);
  assert.deepEqual(dueEmails(easternInstant("2027-01-04", 10, 0), []), []);
  assert.equal(readEmails([{ report: "other" }]), null);
});
