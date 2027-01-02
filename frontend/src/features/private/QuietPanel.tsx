import { useEffect, useState } from "react";

import type { ScreenerRow } from "../screener/browse";
import { barNote } from "../screener/StockTable";
import { supabase } from "./client";
import { formatDay } from "./market.ts";
import { EARLIER, findQuiet, type RangeDay, readRanges, RECENT, SHRUNK } from "./quiet";
import { usd } from "../screener/format";

const percent = new Intl.NumberFormat("en-US", {
  style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2,
});
const share = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 0 });

/** Replaces the main table with the stocks whose daily range has shrunk the most. */
export default function QuietPanel({ rows, cutoff, now, hidden }: {
  /** The stored ranges list every stock, so hidden ones are skipped here. */
  hidden: ReadonlySet<string>;
  rows: readonly ScreenerRow[];
  cutoff: string | undefined;
  now: number;
}) {
  const [days, setDays] = useState<RangeDay[] | null>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    supabase.from("private_daily_ranges").select("session_date, cutoff, ranges").then(
      (result) => {
        if (current) setDays(result.error ? null : readRanges(result.data));
      },
      () => {
        if (current) setDays(null);
      },
    );
    return () => {
      current = false;
    };
  }, [cutoff, attempt]);

  if (days === undefined) return <p role="status">Loading stored prices…</p>;
  if (days === null) {
    return (
      <>
        <p role="status">Stored price ranges are unavailable right now.</p>
        <button type="button" onClick={() => {
          setDays(undefined);
          setAttempt(attempt + 1);
        }}>Try again</button>
      </>
    );
  }
  const found = findQuiet(days, now, hidden);
  if ("stored" in found) {
    return (
      <p role="status">
        Not enough days yet. This compares the last {RECENT} full trading days with the {EARLIER} before them,
        so it needs {RECENT + EARLIER}. Stored now: {found.stored}.
      </p>
    );
  }
  const { from, to, missed, leftOut, typical, shrunk, ranked } = found;
  const bySymbol = new Map(rows.map((row) => [row.symbol, row]));
  return (
    <>
      <p>
        A day’s range is how far a stock moved between its lowest and highest collected price, as a percent of the
        lowest. These are stocks whose middle day’s range over the last {RECENT} full days collected is {share.format(SHRUNK)} or
        less of the middle one over the {EARLIER} before, from {formatDay(from)} to {formatDay(to)}. Prices are
        collected about every half hour, so brief spikes can be missed. Shortened trading days and the current day
        are not counted.
        {missed > 0 && ` Full trading days since then or in between with no usable prices: ${missed}.`}
        {leftOut > 0 && ` Stocks without enough prices on every day are left out (${leftOut}).`}
      </p>
      <p>
        A quiet stretch does not mean a move is coming, or which way it would go.
        {typical !== null && ` The typical stock’s range is now ${share.format(typical)} of what it was, so part of
        this can be the whole market slowing down, as it often does around holidays.`}
      </p>
      {typical === null ? <p role="status">No stock has enough prices on every day to compare.</p>
      : ranked.length === 0 ? <p role="status">No stock’s daily range has shrunk that much.</p> : (
        <>
          <h3 id="quiet-title">
            {shrunk > ranked.length ? `${ranked.length} quietest of ${shrunk}` : `Gone quiet (${shrunk})`}
          </h3>
          <div className="table-scroll" tabIndex={0} role="region" aria-labelledby="quiet-title">
            <table aria-labelledby="quiet-title">
              <thead>
                <tr>
                  <th scope="col">Symbol</th>
                  <th scope="col" className="numeric">Range lately</th>
                  <th scope="col" className="numeric">Range before</th>
                  <th scope="col" className="numeric">Now, of before</th>
                  <th scope="col" className="numeric">Price</th>
                </tr>
              </thead>
              <tbody>
                {ranked.map(({ symbol, recent, earlier, ratio }) => {
                  const row = bySymbol.get(symbol);
                  return (
                    <tr key={symbol}>
                      <th scope="row">{symbol}</th>
                      <td className="numeric">{percent.format(recent)}</td>
                      <td className="numeric">{percent.format(earlier)}</td>
                      <td className="numeric">{share.format(ratio)}</td>
                      <td className="numeric">
                        {row?.price == null ? "No price" : usd.format(row.price)}
                        {row?.older_bar && <span className="bar-time older-bar">{barNote(row)}</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}
