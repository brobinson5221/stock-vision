// Fed rate decisions, inflation (CPI) reports and jobs reports, typed in from the official schedules.
// Both sources are US government work in the public domain:
//   https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm
//   https://www.bls.gov/schedule/2027/home.htm
// To add a year, add its dates and move FIRST_DAY or LAST_DAY. Never extend LAST_DAY past the dates.
import { addDays, formatDay } from "./market.ts";

export const SAVED_ON = "2026-12-28";
export const FIRST_DAY = "2027-01-01";
export const LAST_DAY = "2027-12-31";
/** From here on, every view says the dates are about to end. */
const ENDING_SOON = addDays(LAST_DAY, -45);

export const KINDS = {
  fed: { short: "Fed", name: "Fed rate decision", time: "2:00 PM ET" },
  cpi: { short: "CPI", name: "Inflation report (CPI)", time: "8:30 AM ET" },
  jobs: { short: "Jobs", name: "Jobs report", time: "8:30 AM ET" },
} as const;

const DATES: Record<keyof typeof KINDS, readonly string[]> = {
  // The second day of each meeting. October 26-27 is a strategy meeting with no rate decision.
  fed: ["01-27", "03-17", "04-28", "06-09", "07-28", "09-15", "11-17"],
  cpi: ["01-13", "02-11", "03-10", "04-13", "05-12", "06-10", "07-14", "08-11", "09-14", "10-14", "11-10", "12-10"],
  jobs: ["01-08", "02-05", "03-05", "04-02", "05-07", "06-04", "07-02", "08-06", "09-03", "10-08", "11-05", "12-03"],
};

export interface EconomicEvent {
  date: string;
  kind: keyof typeof KINDS;
}

export const EVENTS: readonly EconomicEvent[] = (Object.keys(KINDS) as (keyof typeof KINDS)[])
  .flatMap((kind) => DATES[kind].map((day) => ({ date: `2027-${day}`, kind })))
  .sort((a, b) => a.date.localeCompare(b.date));

/** A warning once the saved dates are about to run out, or have. */
export function datesWarning(today: string): string | null {
  if (today > LAST_DAY) {
    return `The saved Fed, inflation and jobs dates ran out after ${formatDay(LAST_DAY)}. ` +
      "A newer big day will not be shown until its dates are added.";
  }
  return today >= ENDING_SOON
    ? `The saved Fed, inflation and jobs dates end ${formatDay(LAST_DAY)}. Add the next year's.`
    : null;
}

/** The month to open on: today's, held inside the saved months. */
export function startMonth(today: string): string {
  const day = today < FIRST_DAY ? FIRST_DAY : today > LAST_DAY ? LAST_DAY : today;
  return day.slice(0, 7);
}

/** The month `step` months on, or null when nothing is saved for it. */
export function stepMonth(month: string, step: number): string | null {
  const [year, number] = month.split("-").map(Number);
  const next = new Date(Date.UTC(year, number - 1 + step, 1)).toISOString().slice(0, 7);
  return next >= FIRST_DAY.slice(0, 7) && next <= LAST_DAY.slice(0, 7) ? next : null;
}

/** Monday-to-Friday rows covering a month; null is a day of another month. Nothing here falls on a weekend. */
export function monthWeeks(month: string): (string | null)[][] {
  const first = `${month}-01`;
  const weekday = new Date(`${first}T12:00:00Z`).getUTCDay();
  const weeks: (string | null)[][] = [];
  for (let monday = addDays(first, 1 - weekday); monday.slice(0, 7) <= month; monday = addDays(monday, 7)) {
    const week = [0, 1, 2, 3, 4].map((offset) => {
      const date = addDays(monday, offset);
      return date.startsWith(month) ? date : null;
    });
    if (week.some(Boolean)) weeks.push(week);
  }
  return weeks;
}

/** The next events from today on, today's included. */
export function upcoming(today: string, count = 4): EconomicEvent[] {
  return EVENTS.filter((event) => event.date >= today).slice(0, count);
}
