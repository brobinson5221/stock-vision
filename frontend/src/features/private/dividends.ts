// Validates the stored dividends and words a stock's next one.
import { easternDate, formatDay, previousSession } from "./market.ts";

export interface Dividend {
  symbol: string;
  ex_date: string;
  payable_date: string | null;
  rate: number;
  special: boolean;
}

export interface Dividends {
  fetched_at: string;
  rows: Dividend[];
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 4 });
// The daily fetch covers weekends; older than this means it has stopped.
const OLD_MS = 4 * 86_400_000;

const isDate = (value: unknown): value is string =>
  typeof value === "string" && DATE.test(value) && Number.isFinite(Date.parse(`${value}T12:00:00Z`));

/** Null for no stored row, undefined for anything unexpected. */
export function readDividends(value: unknown): Dividends | null | undefined {
  if (value === null) return null;
  const record = (item: unknown) => (typeof item === "object" && item !== null ? item : {}) as Record<string, unknown>;
  const { rows, fetched_at } = record(value);
  if (typeof fetched_at !== "string" || !Number.isFinite(Date.parse(fetched_at)) || !Array.isArray(rows)) return undefined;
  const valid = rows.every((item: unknown) => {
    const row = record(item);
    return typeof row.symbol === "string" && isDate(row.ex_date) && (row.payable_date === null || isDate(row.payable_date)) &&
      typeof row.rate === "number" && Number.isFinite(row.rate) && row.rate > 0 && typeof row.special === "boolean";
  });
  return valid ? { fetched_at, rows: rows as Dividend[] } : undefined;
}

/**
 * The next dividend a purchase can still get: it must be made before the ex-date, so by
 * the close of the session before it. `buyBy` is undefined past the calendar's years.
 */
export function nextDividend(dividends: Dividends, symbol: string, now: number) {
  const today = easternDate(now);
  for (const row of dividends.rows.filter((item) => item.symbol === symbol).sort((a, b) => a.ex_date.localeCompare(b.ex_date))) {
    const session = previousSession(row.ex_date);
    if (session ? session.close > now : row.ex_date > today) {
      // A special dividend can share its date with the regular one.
      const same = dividends.rows.filter((item) => item.symbol === symbol && item.ex_date === row.ex_date);
      return { buyBy: session?.date, exDate: row.ex_date, payments: same };
    }
  }
  return undefined;
}

export function dividendText(dividends: Dividends, symbol: string, now: number): string {
  const old = now - Date.parse(dividends.fetched_at) > OLD_MS ? " This list is old; the daily fetch may have stopped." : "";
  const next = nextDividend(dividends, symbol, now);
  if (!next) return `None announced.${old}`;
  const amounts = next.payments.map((item) => `${usd.format(item.rate)}${item.special ? " special" : ""}`).join(" and ");
  const paid = next.payments[0].payable_date;
  const when = next.buyBy ? `Buy by ${formatDay(next.buyBy)}` : `Buy before ${formatDay(next.exDate)}`;
  return `${when} to get ${amounts} a share${paid ? `, paid ${formatDay(paid)}` : ""}.${old}`;
}
