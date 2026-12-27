import { useEffect, useState } from "react";
import { barNote } from "../screener/StockTable";
import { readDailyCloses, type Day } from "./backtest";
import { supabase } from "./client";
import { readHourBaseline, type HourBaseline } from "./hour";
import { formatDay, formatTime } from "./market";
import { readOpeningRange, type OpeningRange } from "./openingRange";
import { findSignals, type SignalInputs } from "./signals";
import type { TodayProps } from "./TodayPanel";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

interface Read {
  cutoff: string;
  range: OpeningRange | null;
  hour: HourBaseline | null;
  days: Day[] | null;
}

/** A view that can't be read is null: its list is then named as not counted. */
async function read<T>(
  query: PromiseLike<{ data: unknown; error: unknown }>, parse: (data: unknown) => T | null,
): Promise<T | null> {
  try {
    const { data, error } = await query;
    return error ? null : parse(data);
  } catch {
    return null;
  }
}

export default function SignalsList({ rows, history, baselines, snapshot, moves }: TodayProps) {
  const [loaded, setLoaded] = useState<Read>();
  useEffect(() => {
    if (!snapshot) return;
    let current = true;
    Promise.all([
      read(supabase.from("private_opening_range").select("symbol, session_date, low, high, prices"), readOpeningRange),
      read(supabase.from("private_hour_baseline").select("latest_cutoff, cutoff, rows").maybeSingle(), readHourBaseline),
      read(supabase.from("private_daily_closes").select("session_date, cutoff, closes")
        .order("session_date", { ascending: false }).limit(4), readDailyCloses),
    ]).then(([range, hour, days]) => {
      if (current) setLoaded({ cutoff: snapshot.cutoff, range, hour, days });
    });
    return () => {
      current = false;
    };
  }, [rows, snapshot]);

  // The last complete set stays up while a newer one loads, so a refresh never removes a focused table.
  const [held, setHeld] = useState<SignalInputs>();
  if (loaded && loaded.cutoff === snapshot?.cutoff && history !== undefined && baselines !== undefined &&
    moves !== undefined && (held?.range !== loaded.range || held.hour !== loaded.hour || held.days !== loaded.days ||
    held.rows !== rows || held.history !== history || held.baselines !== baselines || held.moves !== moves)) {
    setHeld({ rows, history, baselines, snapshot, moves, range: loaded.range, hour: loaded.hour, days: loaded.days });
  }

  if (!snapshot) return <p role="status">No private snapshot has been published yet.</p>;
  if (!held?.snapshot) return <p role="status">Loading collected prices…</p>;
  const found = findSignals(held);
  if ("reason" in found) return <p role="status">{found.reason}</p>;
  const { total, stocks, missing } = found;
  return (
    <>
      <p>
        Stocks on two or more of the day’s lists at once, on {formatDay(held.snapshot.session_date)} as of{" "}
        {formatTime(held.snapshot.cutoff)}: these lists, new highs and lows, opening gaps and unusual 5-minute moves.
        Most lists first. A list shows only its biggest, and being on several says nothing about where a price goes next.
      </p>
      {missing.length > 0 && <p>Not counted right now: {missing.join(", ")}.</p>}
      {total === 0 ? <p>No stock is on more than one list.</p> : (
        <div>
          <h3 id="signals">On more than one list ({stocks.length} of {total})</h3>
          <div className="table-scroll highs-scroll" tabIndex={0} role="region" aria-labelledby="signals">
            <table aria-labelledby="signals">
              <thead>
                <tr>
                  {["Symbol", "Now", "Lists", "What it’s on"].map((name, index) => (
                    <th key={name} scope="col" className={index === 1 || index === 2 ? "numeric" : undefined}>{name}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {stocks.map(({ row, signals }) => (
                  <tr key={row.symbol}>
                    <th scope="row">{row.symbol}</th>
                    <td className="numeric">
                      {row.price === null ? "—" : usd.format(row.price)}
                      {row.older_bar && <span className="bar-time older-bar">{barNote(row)}</span>}
                    </td>
                    <td className="numeric">{signals.length}</td>
                    <td>{signals.join(" · ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}
