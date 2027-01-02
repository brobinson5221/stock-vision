// Works out NYSE sessions and labels the private snapshot's freshness in Eastern time.
// The page never trusts the snapshot's own dates to decide which session is expected.
import calendar from "./nyse_calendar.json" with { type: "json" };

export const EASTERN = "America/New_York";
const MINUTE = 60_000;
/** Sweeps run every 5 minutes; a cutoff is its sweep's start minute. */
export const INTERVAL = 5 * MINUTE;
/** A slow sweep (up to 5 min), the publish wait (15 s) and the 60 s reload. */
export const GRACE = 12 * MINUTE;
/** The last sweep may publish just after the close. */
const CLOSE_SETTLE = 2 * MINUTE;
/** A bar ending this long before the cutoff is shown as an older bar. */
export const OLDER_BAR = 5 * MINUTE;
/** Leads every warning about prices that are older than the calendar expects. */
const STALE = "Data is stale. ";

export interface MarketCalendar {
  holidays: Record<string, string[]>;
  early_closes: Record<string, string[]>;
}

export interface Session {
  date: string;
  open: number;
  close: number;
}

export interface Snapshot {
  session_date: string;
  cutoff: string;
  published_at: string;
}

export interface CollectorDay {
  session_date: string;
  status: "collecting" | "start_window_missed" | "universe_invalid";
}

export interface Freshness {
  stale: boolean;
  message: string;
  previousSession: boolean;
}

const partsFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: EASTERN, hourCycle: "h23",
  year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
});
const timeFormat = new Intl.DateTimeFormat("en-US", { timeZone: EASTERN, hour: "numeric", minute: "2-digit" });
const dayFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC", weekday: "short", month: "short", day: "numeric", year: "numeric",
});

function easternParts(instant: number) {
  const parts = Object.fromEntries(partsFormat.formatToParts(instant).map(({ type, value }) => [type, Number(value)]));
  return parts as Record<"year" | "month" | "day" | "hour" | "minute" | "second", number>;
}

/** The Eastern calendar date of an instant, as YYYY-MM-DD. */
export function easternDate(instant: number): string {
  const { year, month, day } = easternParts(instant);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** The instant of an Eastern wall-clock time, with the offset looked up for that date (DST-safe). */
export function easternInstant(date: string, hour: number, minute: number): number {
  const [year, month, day] = date.split("-").map(Number);
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  let instant = wall;
  for (let pass = 0; pass < 2; pass += 1) {
    const seen = easternParts(instant);
    const seenWall = Date.UTC(seen.year, seen.month - 1, seen.day, seen.hour, seen.minute, seen.second);
    instant += wall - seenWall;
  }
  return instant;
}

export function addDays(date: string, days: number): string {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

/** The session on a date, null on a weekend or holiday, "unavailable" past the calendar's years. */
export function sessionOn(date: string, source: MarketCalendar = calendar): Session | null | "unavailable" {
  const [year, month, day] = date.split("-");
  const holidays = source.holidays[year];
  if (!holidays) return "unavailable";
  const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
  if (weekday === 0 || weekday === 6 || holidays.includes(`${month}${day}`)) return null;
  const closeHour = source.early_closes[year]?.includes(`${month}${day}`) ? 13 : 16;
  return { date, open: easternInstant(date, 9, 30), close: easternInstant(date, closeHour, 0) };
}

/** The session before a date, undefined past the calendar's years. */
export function previousSession(date: string, source: MarketCalendar = calendar): Session | undefined {
  for (let step = 0; step < 15; step += 1) {
    date = addDays(date, -1);
    const session = sessionOn(date, source);
    if (session === "unavailable") return undefined;
    if (session) return session;
  }
  return undefined;
}

/** The most recent session that ended (with the settle time) before now. */
export function lastCompletedSession(now: number, source: MarketCalendar = calendar): Session | "unavailable" {
  let date = easternDate(now);
  for (let step = 0; step < 15; step += 1, date = addDays(date, -1)) {
    const session = sessionOn(date, source);
    if (session === "unavailable") return session;
    if (session && session.close + CLOSE_SETTLE <= now) return session;
  }
  return "unavailable";
}

export function formatDay(date: string): string {
  return dayFormat.format(new Date(`${date}T12:00:00Z`));
}

export function formatTime(instant: number | string): string {
  return `${timeFormat.format(new Date(instant))} ET`;
}

/** A wall time in the viewer's own zone; a test passes one. */
function localTime(instant: number, timeZone?: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone, weekday: "short", hour: "numeric", minute: "2-digit", timeZoneName: "short",
  }).format(instant);
}

function timeLeft(milliseconds: number): string {
  const minutes = Math.ceil(milliseconds / MINUTE);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor(minutes / 60) % 24;
  if (days) return `${days} d ${hours} h`;
  return hours ? `${hours} h ${minutes % 60} min` : `${minutes} min`;
}

/** Whether the market is open, and how long until that changes; null past the calendar's years. */
export function describeMarket(now: number, timeZone?: string, source: MarketCalendar = calendar): string | null {
  let date = easternDate(now);
  for (let step = 0; step < 15; step += 1, date = addDays(date, 1)) {
    const session = sessionOn(date, source);
    if (session === "unavailable") return null;
    if (!session || session.close <= now) continue;
    const early = session.close < easternInstant(date, 16, 0);
    if (now >= session.open) {
      return `Market open${early ? ", closing early" : ""}. Closes in ${timeLeft(session.close - now)} ` +
        `(${localTime(session.close, timeZone)}).`;
    }
    return `Market closed. Opens in ${timeLeft(session.open - now)} (${localTime(session.open, timeZone)}).` +
      (early ? ` It closes early (${localTime(session.close, timeZone)}).` : "");
  }
  return null;
}

function collectorNote(days: readonly CollectorDay[], date: string): string {
  switch (days.find((day) => day.session_date === date)?.status) {
    case "start_window_missed": return " Collection didn't start (the worker started too late).";
    case "universe_invalid": return " Collection didn't start (the stock list failed its check).";
    case "collecting": return " The collector started but hasn't published a passing sweep.";
    default: return " The collector left no record for that day.";
  }
}

/** Labels the latest snapshot against the session the calendar expects now. */
export function describeFreshness(
  now: number,
  snapshot: Snapshot | null,
  days: readonly CollectorDay[],
  source: MarketCalendar = calendar,
): Freshness {
  const today = easternDate(now);
  const session = sessionOn(today, source);
  if (session === "unavailable") {
    return { stale: true, previousSession: false, message: "Market calendar unavailable, so freshness can't be checked." };
  }
  if (!snapshot) {
    return { stale: true, previousSession: false, message: "No private snapshot has been published yet." };
  }
  const cutoff = Date.parse(snapshot.cutoff);
  if (session && now >= session.open && now < session.close + CLOSE_SETTLE) {
    if (snapshot.session_date !== today) {
      const late = now >= session.open + GRACE;
      return {
        stale: late,
        previousSession: true,
        message: (late ? STALE : "") + `Previous session prices from ${formatDay(snapshot.session_date)}.` +
          (late ? ` Nothing has been published today.${collectorNote(days, today)}` : " Today's first snapshot is due shortly."),
      };
    }
    const age = Math.floor((now - cutoff) / MINUTE);
    if (now - cutoff > GRACE) {
      return { stale: true, previousSession: false, message: `${STALE}Latest snapshot is ${age} minutes old.` };
    }
    return { stale: false, previousSession: false, message: "Live session: snapshots every 5 minutes." };
  }
  const expected = lastCompletedSession(now, source);
  if (expected === "unavailable") {
    return { stale: true, previousSession: false, message: "Market calendar unavailable, so freshness can't be checked." };
  }
  if (snapshot.session_date === expected.date) {
    if (cutoff >= expected.close - INTERVAL) {
      return {
        stale: false, previousSession: false,
        message: `Last intraday snapshot, ${formatDay(expected.date)} ${formatTime(cutoff)} (market closed).`,
      };
    }
    return {
      stale: true, previousSession: false,
      message: `${STALE}Collection stopped early at ${formatTime(cutoff)} on ${formatDay(expected.date)}.`,
    };
  }
  return {
    stale: true, previousSession: false,
    message: `${STALE}Latest data is from ${formatDay(snapshot.session_date)}, not ${formatDay(expected.date)}.` +
      collectorNote(days, expected.date),
  };
}
