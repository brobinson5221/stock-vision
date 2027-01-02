// "Week ahead": the coming week's earnings, dividend days and economic days in one list.
import { useEffect, useState } from "react";
import type { ScreenerRow } from "../screener/browse";
import { weekAhead, weekAheadDates } from "./ahead";
import { supabase } from "./client";
import { readDividends, type Dividends } from "./dividends";
import { readEarnings, type Earnings } from "./earnings";
import { easternDate, formatDay } from "./market";

const OLD_MS = 4 * 86_400_000;

/** Undefined while loading, false when unreadable, null when nothing is stored. */
function useStoredRow<T>(
  view: string, columns: string, read: (value: unknown) => T | null | undefined, reloaded: object | undefined,
  kept: Map<string, unknown>,
) {
  const [value, setValue] = useState(() => kept.get(view) as T | false | null | undefined);
  useEffect(() => {
    let current = true;
    const done = (next: T | null | undefined) => {
      // A failed reload keeps what is already shown.
      if (current) setValue((shown) => {
        const now = next === undefined ? shown || false : next;
        kept.set(view, now);
        return now;
      });
    };
    supabase.from(view).select(columns).maybeSingle().then(
      (result) => done(result.error ? undefined : read(result.data)),
      () => done(undefined),
    );
    return () => {
      current = false;
    };
  }, [view, columns, read, reloaded, kept]);
  return value;
}

export default function WeekAheadPanel({ symbols, rows, kept, now, reloaded, onOpen }: {
  /** The watched tickers. */
  symbols: readonly string[];
  /** Held by the screen, so "Back" finds the list already there. */
  kept: Map<string, unknown>;
  rows: readonly ScreenerRow[];
  now: number;
  reloaded: object | undefined;
  onOpen: (symbol: string, within: string) => void;
}) {
  const earnings = useStoredRow<Earnings>("private_earnings", "from_date, to_date, rows, fetched_at", readEarnings, reloaded, kept);
  const dividends = useStoredRow<Dividends>("private_dividends", "rows, fetched_at", readDividends, reloaded, kept);
  if (earnings === undefined || dividends === undefined) return <p role="status">Loading the week ahead…</p>;

  const { first, last } = weekAheadDates(now);
  const list = weekAhead(now, new Set(symbols), earnings || null, dividends || null);
  const names = new Map(rows.map((row) => [row.symbol, row.name]));
  const old = (fetched: string) => now - Date.parse(fetched) > OLD_MS;
  const fetchedNote = (what: string, fetched: string) => (
    <p className={old(fetched) ? "freshness warning" : undefined}>
      {what} fetched {formatDay(easternDate(Date.parse(fetched)))}.
      {old(fetched) ? " This is old; the daily fetch may have stopped." : ""}
    </p>
  );
  return (
    <section className="week-ahead" aria-labelledby="week-ahead-heading">
      <h3 id="week-ahead-heading">Your week ahead, {formatDay(first)} to {formatDay(last)}</h3>
      <p>
        Earnings and dividends of your watchlist, and the Fed, inflation and jobs days. Earnings dates from Finnhub are
        estimates; dividend dates from Alpaca can change.
      </p>
      {symbols.length === 0 && <p>Your watchlist is empty, so only the economic days are listed.</p>}
      {earnings === false ? <p className="freshness warning">Earnings dates are unavailable right now.</p>
        : earnings === null ? <p>Earnings dates have not been loaded yet.</p>
        : <>
          {(first < earnings.from || last > earnings.to) &&
            <p className="freshness warning">The stored earnings dates do not cover this whole week.</p>}
          {fetchedNote("Earnings dates", earnings.fetched_at)}
        </>}
      {dividends === false ? <p className="freshness warning">Dividend dates are unavailable right now.</p>
        : dividends === null ? <p>Dividend dates have not been loaded yet.</p>
        : fetchedNote("Dividend dates", dividends.fetched_at)}
      {list.length === 0 ? <p role="status">Nothing listed for this week.</p> : (
        <ul>
          {list.map((item, at) => (
            <li key={`${item.date} ${item.symbol ?? ""} ${at}`}>
              <strong>{formatDay(item.date)}{item.date === first ? " (today)" : ""}</strong>{" "}
              {item.symbol && <>
                {names.has(item.symbol)
                  ? <button type="button" className="symbol-link" data-symbol={item.symbol}
                    onClick={() => onOpen(item.symbol!, ".week-ahead")}>{item.symbol}</button>
                  : item.symbol}{" "}
                {names.get(item.symbol)}{": "}
              </>}
              {item.what}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
