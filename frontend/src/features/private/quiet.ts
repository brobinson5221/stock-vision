// Stocks whose daily range has been getting smaller, from the stored half-hour prices.
import { addDays, easternDate, GRACE, INTERVAL, previousSession, sessionOn } from "./market.ts";

export const RECENT = 5;
export const EARLIER = 10;
const NEEDED = RECENT + EARLIER;
/** A full session has 13 half-hour prices; with fewer than this, a stock's range may be cut short. */
const FEWEST = 11;
/** "Shrunk" means the recent typical range is at most this share of the earlier one. */
export const SHRUNK = 0.75;
const SHOWN = 20;
const FULL_DAY = 6.5 * 60 * 60_000;

export interface RangeDay {
  session_date: string;
  /** The session's last stored sweep. */
  cutoff: string;
  /** Lowest price, highest price and how many prices, by symbol. */
  ranges: Record<string, [number, number, number]>;
}

/** Null on anything unexpected. */
export function readRanges(value: unknown): RangeDay[] | null {
  if (!Array.isArray(value)) return null;
  const found: RangeDay[] = [];
  for (const item of value as Record<string, unknown>[]) {
    const { session_date, cutoff, ranges } = item ?? {};
    if (typeof session_date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(session_date) ||
      typeof cutoff !== "string" || !Number.isFinite(Date.parse(cutoff)) ||
      typeof ranges !== "object" || ranges === null || Array.isArray(ranges)) return null;
    const valid = Object.values(ranges).every((range) => Array.isArray(range) && range.length === 3 &&
      range.every((part) => typeof part === "number" && part > 0) && range[0] <= range[1]);
    if (!valid) return null;
    found.push({ session_date, cutoff, ranges: ranges as RangeDay["ranges"] });
  }
  return found;
}

export interface Quiet {
  symbol: string;
  /** The middle day's (high - low) / low, as a fraction, for the latest and the earlier sessions. */
  recent: number;
  earlier: number;
  ratio: number;
}

export type Quietness = { stored: number } | {
  from: string;
  to: string;
  /** Full market days since `from`, the newest ones too, with no usable prices. */
  missed: number;
  /** Stocks without enough prices in every compared session. */
  leftOut: number;
  /** The middle stock's recent range as a share of its earlier one; null with none to compare. */
  typical: number | null;
  shrunk: number;
  /** Shrunk the most first. */
  ranked: Quiet[];
};

function middle(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const half = sorted.length >> 1;
  return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
}

/** A full trading day, collected to its close. An early close has a shorter day, so a smaller range. */
function fullDay({ session_date, cutoff, ranges }: RangeDay, now: number): boolean {
  const session = sessionOn(session_date);
  return session !== null && session !== "unavailable" && session.close - session.open === FULL_DAY &&
    // The 3:55 sweep is near enough to the close, but the day must be over.
    now >= session.close && Date.parse(cutoff) >= session.close - INTERVAL &&
    Object.values(ranges).some(([, , prices]) => prices >= FEWEST);
}

export function findQuiet(days: readonly RangeDay[], now: number, hidden: ReadonlySet<string> = new Set()): Quietness {
  const full = days.filter((day) => fullDay(day, now)).sort((a, b) => b.session_date.localeCompare(a.session_date));
  if (full.length < NEEDED) return { stored: full.length };
  const used = full.slice(0, NEEDED);
  const to = used[0].session_date;
  const from = used[NEEDED - 1].session_date;
  const dates = new Set(used.map((day) => day.session_date));
  let missed = 0;
  // From today back, so an outage after the newest usable day is said too.
  for (let session = previousSession(addDays(easternDate(now), 1)); session && session.date > from;
    session = previousSession(session.date)) {
    // The last sweep takes a few minutes to arrive.
    if (now >= session.close + GRACE && session.close - session.open === FULL_DAY && !dates.has(session.date)) missed += 1;
  }
  const symbols = new Set(used.flatMap((day) => Object.keys(day.ranges)).filter((symbol) => !hidden.has(symbol)));
  const compared: Quiet[] = [];
  for (const symbol of symbols) {
    // A percent of the same day's low, so a split between two days changes nothing.
    const swings = used.flatMap((day) => {
      const range = day.ranges[symbol];
      return range && range[2] >= FEWEST ? [(range[1] - range[0]) / range[0]] : [];
    });
    if (swings.length < NEEDED) continue;
    // The middle day, so one big earnings day in the earlier stretch can't make a stock look quiet.
    const recent = middle(swings.slice(0, RECENT));
    const earlier = middle(swings.slice(RECENT));
    if (earlier > 0) compared.push({ symbol, recent, earlier, ratio: recent / earlier });
  }
  // The extra hair keeps division rounding from dropping an exact three quarters.
  const shrunk = compared.filter((stock) => stock.ratio <= SHRUNK + 1e-9)
    .sort((a, b) => a.ratio - b.ratio || a.symbol.localeCompare(b.symbol));
  return {
    from, to, missed,
    leftOut: symbols.size - compared.length,
    typical: compared.length ? middle(compared.map((stock) => stock.ratio)) : null,
    shrunk: shrunk.length,
    ranked: shrunk.slice(0, SHOWN),
  };
}
