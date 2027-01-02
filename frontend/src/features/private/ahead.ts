// Earnings, dividend days and big economic days of the coming week, as one dated list.
import type { Dividends } from "./dividends.ts";
import { EVENTS, KINDS } from "./economy.ts";
import { WHEN, type Earnings } from "./earnings.ts";
import { addDays, easternDate, previousSession } from "./market.ts";

export interface Ahead {
  date: string;
  /** Absent for an economic day, which concerns every stock. */
  symbol?: string;
  what: string;
}

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 4 });

/** Today and the six days after it, Eastern. */
export function weekAheadDates(now: number): { first: string; last: string } {
  const first = easternDate(now);
  return { first, last: addDays(first, 6) };
}

/** A source that has not loaded adds nothing here; the view says so itself. */
export function weekAhead(
  now: number, symbols: ReadonlySet<string>, earnings: Earnings | null | undefined,
  dividends: Dividends | null | undefined,
): Ahead[] {
  const { first, last } = weekAheadDates(now);
  const within = (date: string) => date >= first && date <= last;
  const list: Ahead[] = [];
  for (const { symbol, date, hour } of earnings?.rows ?? []) {
    if (symbols.has(symbol) && within(date)) {
      list.push({ date, symbol, what: `Earnings report expected. ${WHEN[hour]}.` });
    }
  }
  for (const { symbol, ex_date, payable_date, rate, special } of dividends?.rows ?? []) {
    if (!symbols.has(symbol)) continue;
    const amount = `${usd.format(rate)}${special ? " special" : ""} dividend`;
    // A purchase must be made before the ex-date, so by the close of the session before it.
    const session = previousSession(ex_date);
    if (session && session.close > now && within(session.date)) {
      list.push({ date: session.date, symbol, what: `Last day to buy for the ${amount}.` });
    }
    if (within(ex_date)) list.push({ date: ex_date, symbol, what: `Ex-dividend day for the ${amount}.` });
    if (payable_date && within(payable_date)) list.push({ date: payable_date, symbol, what: `The ${amount} is paid.` });
  }
  for (const { date, kind } of EVENTS) {
    if (within(date)) list.push({ date, what: `${KINDS[kind].name}, ${KINDS[kind].time}.` });
  }
  // Economic days first, then by ticker.
  return list.sort((a, b) => a.date.localeCompare(b.date) || (a.symbol ?? "").localeCompare(b.symbol ?? ""));
}
