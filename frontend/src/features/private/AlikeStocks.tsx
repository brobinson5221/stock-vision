// The stocks whose daily moves have been most like the shown one's.
import { useMemo } from "react";
import type { ScreenerRow } from "../screener/browse";
import { findAlike } from "./alike.ts";
import type { Day } from "./backtest";
import { formatDay, INTERVAL } from "./market.ts";
import { splitsAreOld, type Splits } from "./splits.ts";

export default function AlikeStocks({ symbol, rows, days, splits, now }: {
  symbol: string;
  rows: readonly ScreenerRow[];
  days: readonly Day[];
  /** Undefined while loading or with none stored, null when unreadable. */
  splits: Splits | null | undefined;
  now: number;
}) {
  const names = useMemo(() => new Map(rows.map((row) => [row.symbol, row.name])), [rows]);
  // Sessions close on these boundaries, so the list is worked out again only when one can have closed.
  const slot = Math.floor(now / INTERVAL) * INTERVAL;
  // An unadjusted split would make a false likeness, so nothing is ranked without a current list.
  const unchecked = !splits ? "isn’t available" : splitsAreOld(splits, now) ? "is out of date" : null;
  const found = useMemo(() => unchecked
    ? { reason: `The stock split list ${unchecked}, so likeness can’t be checked.` }
    : findAlike(days, symbol, splits, new Set(names.keys()), slot),
    [days, symbol, splits, names, slot, unchecked]);
  return (
    <section className="stock-chart" aria-label={`Stocks that behave like ${symbol}`}>
      <h4>Behaves most like {symbol}</h4>
      {"reason" in found ? <p>{found.reason}</p>
        : found.matches.length === 0 ? <p>No stock has moved like {symbol} over these days.</p>
        : <>
          <table className="compare-facts">
            <caption className="visually-hidden">Stocks whose daily moves were most like {symbol}&apos;s</caption>
            <thead>
              <tr><th scope="col">Stock</th><th scope="col">Likeness, up to 1</th><th scope="col">Same way</th></tr>
            </thead>
            <tbody>
              {found.matches.map((match) => (
                <tr key={match.symbol}>
                  <th scope="row">{match.symbol} <span>{names.get(match.symbol)}</span></th>
                  <td>{match.likeness.toFixed(2)}</td>
                  <td>{match.sameWay} of {match.days} days</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p>
            {found.days} daily moves, {formatDay(found.from)} to {formatDay(found.to)}, each measured against the middle
            stock that day. With this few days and this many stocks, some match by chance. It is not a forecast.
          </p>
        </>}
    </section>
  );
}
