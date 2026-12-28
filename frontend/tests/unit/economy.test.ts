import assert from "node:assert/strict";
import test from "node:test";
import {
  datesWarning, EVENTS, FIRST_DAY, LAST_DAY, monthWeeks, startMonth, stepMonth, upcoming,
} from "../../src/features/private/economy.ts";
import { easternDate } from "../../src/features/private/market.ts";

const of = (kind: string) => EVENTS.filter((event) => event.kind === kind).map((event) => event.date);

test("saves a full year of each report, and the seven meetings with a decision", () => {
  assert.equal(of("fed").length, 7);
  for (const kind of ["cpi", "jobs"]) {
    assert.deepEqual(of(kind).map((date) => date.slice(5, 7)),
      ["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12"], kind);
  }
});

test("saves only real weekdays inside the saved days, in order", () => {
  for (const { date } of EVENTS) {
    const instant = new Date(`${date}T12:00:00Z`);
    assert.equal(instant.toISOString().slice(0, 10), date);
    assert.ok([1, 2, 3, 4, 5].includes(instant.getUTCDay()), date);
    assert.ok(date >= FIRST_DAY && date <= LAST_DAY, date);
  }
  assert.deepEqual(EVENTS.map((event) => event.date), EVENTS.map((event) => event.date).sort());
});

test("puts every saved event in its month's grid, each day once", () => {
  let month: string | null = startMonth(FIRST_DAY);
  const shown: string[] = [];
  for (; month; month = stepMonth(month, 1)) {
    const weeks = monthWeeks(month);
    for (const week of weeks) {
      assert.equal(week.length, 5);
      assert.ok(week.some(Boolean), month);
      week.forEach((date, column) => date && assert.equal(new Date(`${date}T12:00:00Z`).getUTCDay(), column + 1, date));
    }
    const days = weeks.flat().filter((date): date is string => date !== null);
    assert.ok(days.every((date) => date.startsWith(month!)));
    shown.push(...days);
  }
  // 2027 has 261 weekdays.
  assert.equal(shown.length, 261);
  assert.equal(new Set(shown).size, 261);
  assert.ok(EVENTS.every(({ date }) => shown.includes(date)));
});

test("starts a month that opens on a weekend with its first weekday", () => {
  // May 1, 2027 is a Saturday, so no empty row leads the month.
  assert.deepEqual(monthWeeks("2027-05")[0], ["2027-05-03", "2027-05-04", "2027-05-05", "2027-05-06", "2027-05-07"]);
  assert.deepEqual(monthWeeks("2027-09")[0], [null, null, "2027-09-01", "2027-09-02", "2027-09-03"]);
});

test("stays inside the saved months", () => {
  assert.equal(startMonth("2026-12-28"), "2027-01");
  assert.equal(startMonth("2027-06-15"), "2027-06");
  assert.equal(startMonth("2029-03-01"), "2027-12");
  assert.equal(stepMonth("2027-01", -1), null);
  assert.equal(stepMonth("2027-12", 1), null);
  assert.equal(stepMonth("2027-01", 1), "2027-02");
});

test("lists what is next, today's included", () => {
  assert.deepEqual(upcoming("2027-01-08", 2), [{ date: "2027-01-08", kind: "jobs" }, { date: "2027-01-13", kind: "cpi" }]);
  assert.equal(upcoming("2027-01-09", 1)[0].date, "2027-01-13");
  assert.equal(upcoming("2026-12-28").length, 4);
  assert.equal(upcoming("2027-12-06").length, 1);
  assert.deepEqual(upcoming("2027-12-11"), []);
});

test("warns before the saved dates end, and after", () => {
  assert.equal(datesWarning("2026-12-28"), null);
  assert.equal(datesWarning("2027-11-15"), null);
  assert.match(datesWarning("2027-11-16")!, /dates end Fri, Dec 31, 2027/);
  assert.match(datesWarning("2027-12-31")!, /dates end/);
  assert.match(datesWarning("2028-01-01")!, /ran out after/);
  assert.match(datesWarning("2031-05-05")!, /ran out after/);
});

test("turns the year over at midnight Eastern, not UTC", () => {
  assert.match(datesWarning(easternDate(Date.parse("2028-01-01T04:59:00Z")))!, /dates end/);
  assert.match(datesWarning(easternDate(Date.parse("2028-01-01T05:00:00Z")))!, /ran out/);
});
