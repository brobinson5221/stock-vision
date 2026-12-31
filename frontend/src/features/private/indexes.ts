// The index, rate, oil and gold funds stored by scripts/publish_indexes.py, and when they are too old.
import { addDays, easternDate, sessionOn } from "./market.ts";

/** In the page's order; the names are what each fund tracks. */
export const FUNDS = [["SPY", "S&P 500"], ["QQQ", "Nasdaq-100"], ["DIA", "Dow"]] as const;
/** Funds standing in for long interest rates, oil and gold; each name says it is a fund. */
export const OUTSIDE_FUNDS = [["TLT", "Treasury bond fund"], ["USO", "Oil fund"], ["GLD", "Gold fund"]] as const;
/** The feed's 15 minutes, a 5-minute sweep, its fetch and the page's reload, with room to spare. */
const LAG = 35 * 60_000;

export interface Fund {
  symbol: string;
  name: string;
  price: number;
  change: number;
}

export interface Indexes {
  funds: Fund[];
  /** Whichever outside funds could be read; empty before their migration. */
  outside: Fund[];
  /** The oldest of the shown prices' times, never later than its session's close. */
  asOf: number;
  atClose: boolean;
}

const positive = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value > 0;

/** null when the stored row cannot be read. */
export function readIndexes(row: unknown): Indexes | null {
  const rows = (row as { rows?: unknown } | null)?.rows;
  if (!Array.isArray(rows)) return null;
  const funds: Fund[] = [];
  const outside: Fund[] = [];
  let asOf = Infinity;
  let atClose = false;
  for (const [symbol, name] of [...FUNDS, ...OUTSIDE_FUNDS]) {
    const required = FUNDS.some(([index]) => index === symbol);
    const found = (rows as Record<string, unknown>[]).find((item) => item?.symbol === symbol);
    if (!found) {
      if (required) return null;
      continue;
    }
    const { price, previous, day, as_of: stamp } = found;
    const traded = typeof stamp === "string" ? Date.parse(stamp) : NaN;
    if (!positive(price) || !positive(previous) || typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day)
      || Number.isNaN(traded)) {
      if (required) return null;
      continue;
    }
    // Trades after the close leave the day's price as it was.
    const session = sessionOn(day);
    const close = session && session !== "unavailable" ? session.close : Infinity;
    const at = Math.min(traded, close);
    if (at < asOf) {
      asOf = at;
      atClose = at === close;
    }
    (required ? funds : outside).push({ symbol, name, price, change: (price / previous - 1) * 100 });
  }
  return { funds, outside, asOf, atClose };
}

/** Whether the market has traded long enough past these prices that newer ones are due. */
export function indexesAreOld(asOf: number, now: number): boolean {
  const due = now - LAG;
  let date = easternDate(due);
  for (let step = 0; step < 15; step += 1, date = addDays(date, -1)) {
    const session = sessionOn(date);
    if (session === "unavailable") return false;
    if (session && session.open <= due) return asOf < Math.min(due, session.close);
  }
  return false;
}
