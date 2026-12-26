// What the status page expects: recent sessions, their sweeps, and the emails due after them.
import {
  addDays, easternDate, INTERVAL, sessionOn, type MarketCalendar, type Session,
} from "./market.ts";
import calendar from "./nyse_calendar.json" with { type: "json" };

/** About two weeks, so the weekly emails show up twice. */
const SESSIONS = 10;
/** The after-close emails follow the close; the morning one gives up at the open. */
const AFTER_CLOSE = 30 * 60_000;

export const EMAILS = {
  morning_brief: "Morning briefing",
  weekly_report: "Weekly report",
  weekend_recap: "Weekend recap",
  monthly_recap: "Monthly recap",
} as const;

export interface EmailRecord {
  report: keyof typeof EMAILS;
  session_date: string;
  sent: boolean;
  recorded_at: string;
}

export interface SweepDay {
  session_date: string;
  stored: number;
}

export interface DueEmail {
  report: keyof typeof EMAILS;
  date: string;
  record: EmailRecord | undefined;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Null on anything unexpected. */
export function readEmails(values: unknown): EmailRecord[] | null {
  if (!Array.isArray(values)) return null;
  const valid = (values as Partial<EmailRecord>[]).every((value) =>
    typeof value?.report === "string" && Object.hasOwn(EMAILS, value.report) &&
    typeof value.session_date === "string" && DATE.test(value.session_date) &&
    typeof value.sent === "boolean" && typeof value.recorded_at === "string" &&
    Number.isFinite(Date.parse(value.recorded_at)));
  return valid ? (values as EmailRecord[]) : null;
}

/** Null on anything unexpected. */
export function readSweepDays(values: unknown): SweepDay[] | null {
  if (!Array.isArray(values)) return null;
  const valid = (values as Partial<SweepDay>[]).every((value) =>
    typeof value?.session_date === "string" && DATE.test(value.session_date) &&
    typeof value.stored === "number" && Number.isSafeInteger(value.stored) && value.stored >= 0);
  return valid ? (values as SweepDay[]) : null;
}

/** Sessions that have opened, newest first. */
export function recentSessions(now: number, source: MarketCalendar = calendar): Session[] {
  const found: Session[] = [];
  let date = easternDate(now);
  for (let step = 0; step < 40 && found.length < SESSIONS; step += 1, date = addDays(date, -1)) {
    const session = sessionOn(date, source);
    if (session === "unavailable") break;
    if (session && session.open <= now) found.push(session);
  }
  return found;
}

/** The collector sweeps every five minutes, from 9:35 to five minutes before the close. */
export function expectedSweeps({ open, close }: Session): number {
  return (close - open) / INTERVAL - 1;
}

function nextSessionDate(date: string, source: MarketCalendar): string | undefined {
  for (let step = 0; step < 15; step += 1) {
    date = addDays(date, 1);
    const session = sessionOn(date, source);
    if (session === "unavailable") return undefined;
    if (session) return session.date;
  }
  return undefined;
}

function monday(date: string): string {
  return addDays(date, -((new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7));
}

/** Emails due so far, newest first. Days before the first record are not counted as missing. */
export function dueEmails(
  now: number, records: readonly EmailRecord[], source: MarketCalendar = calendar,
): DueEmail[] {
  if (records.length === 0) return [];
  const first = records.reduce((low, { session_date }) => (session_date < low ? session_date : low), "9999");
  return recentSessions(now, source).filter(({ date }) => date >= first).flatMap(({ date, close }) => {
    const reports: (keyof typeof EMAILS)[] = [];
    const next = nextSessionDate(date, source);
    if (now >= close + AFTER_CLOSE && next) {
      if (monday(next) !== monday(date)) reports.push("weekly_report", "weekend_recap");
      if (next.slice(0, 7) !== date.slice(0, 7)) reports.push("monthly_recap");
    }
    reports.push("morning_brief");
    return reports.map((report) => ({
      report, date, record: records.find((item) => item.report === report && item.session_date === date),
    }));
  });
}
