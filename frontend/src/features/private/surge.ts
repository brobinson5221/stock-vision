// Stocks trading far more shares than they usually have by this time of day.
import type { ScreenerRow } from "../screener/browse";
import { easternInstant, sessionOn } from "./market.ts";

const TIMES = 2;
/** Fewer earlier days say too little about what is usual. */
export const MIN_DAYS = 5;
const MAX_DAYS = 20;
const SHOWN = 30;

export interface VolumeMark {
  session_date: string;
  cutoff: string;
  volumes: Record<string, number>;
}

export interface Surge {
  row: ScreenerRow;
  shares: number;
  usual: number;
  days: number;
  times: number;
}

export type Surges =
  | { reason: string }
  | { cutoff: string; days: number; early: boolean; surges: Surge[]; total: number; unranked: number };

/** Null on anything unexpected, so the page says the list is unavailable. */
export function readVolumeMarks(values: unknown): VolumeMark[] | null {
  if (!Array.isArray(values)) return null;
  const good = values.every((value) => {
    const { session_date, cutoff, volumes } = (value ?? {}) as Record<string, unknown>;
    return typeof session_date === "string" && typeof cutoff === "string" && Number.isFinite(Date.parse(cutoff)) &&
      typeof volumes === "object" && volumes !== null &&
      Object.values(volumes).every((shares) => typeof shares === "number" && shares >= 0);
  });
  return good ? (values as VolumeMark[]) : null;
}

/** True or false for a trading day; undefined for a day the calendar does not call one. */
function closesEarly(date: string): boolean | undefined {
  const session = sessionOn(date);
  return !session || session === "unavailable" ? undefined : session.close < easternInstant(date, 16, 0);
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const half = sorted.length >> 1;
  return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
}

/** `marks` are every stored session's totals at one time of day. */
export function findSurges(rows: readonly ScreenerRow[], marks: readonly VolumeMark[], sessionDate: string): Surges {
  const today = marks.find((mark) => mark.session_date === sessionDate);
  if (!today) {
    return { reason: "No half-hour volume total is stored for this day yet. The first is taken at 10:00 AM Eastern." };
  }
  const earlier = marks
    .filter((mark) => mark.session_date < sessionDate && closesEarly(mark.session_date) === false)
    .sort((a, b) => b.session_date.localeCompare(a.session_date))
    .slice(0, MAX_DAYS);
  if (earlier.length < MIN_DAYS) {
    return {
      reason: `Not enough days yet: ${earlier.length} of the ${MIN_DAYS} earlier full trading days needed ` +
        "have a volume total for this time of day.",
    };
  }
  const found: Surge[] = [];
  let unranked = 0;
  for (const row of rows) {
    const shares = today.volumes[row.symbol];
    const past = earlier.flatMap((mark) => mark.volumes[row.symbol] ?? []);
    const usual = past.length < MIN_DAYS ? 0 : median(past);
    if (shares === undefined || usual <= 0) unranked += 1;
    else if (shares >= TIMES * usual) found.push({ row, shares, usual, days: past.length, times: shares / usual });
  }
  found.sort((a, b) => b.times - a.times || a.row.symbol.localeCompare(b.row.symbol));
  return {
    cutoff: today.cutoff, days: earlier.length, early: closesEarly(sessionDate) === true,
    surges: found.slice(0, SHOWN), total: found.length, unranked,
  };
}
