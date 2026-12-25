import { useEffect, useState } from "react";
import { barNote } from "../screener/StockTable";
import { readDailyCloses, type Day } from "./backtest";
import { supabase } from "./client";
import { findDayAfter, type DayAfter } from "./dayAfter";
import { formatDay } from "./market";
import type { TodayProps } from "./TodayPanel";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const percent = new Intl.NumberFormat("en-US", {
  style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero",
});

const tone = (value: number) => (value > 0 ? "gain" : value < 0 ? "loss" : "");

function MoveTable({ id, title, empty, stocks }: { id: string; title: string; empty: string; stocks: DayAfter[] }) {
  return (
    <div>
      <h3 id={id}>{title} ({stocks.length})</h3>
      {stocks.length === 0 ? <p>{empty}</p> : (
        <div className="table-scroll highs-scroll" tabIndex={0} role="region" aria-labelledby={id}>
          <table aria-labelledby={id}>
            <thead>
              <tr>
                {["Symbol", "Move that day", "Ended at", "Now", "Since then"].map((name, index) => (
                  <th key={name} scope="col" className={index ? "numeric" : undefined}>{name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {stocks.map(({ row, move, then, now, since }) => (
                <tr key={row.symbol}>
                  <th scope="row">{row.symbol}</th>
                  <td className={`numeric ${tone(move)}`}>{percent.format(move)}</td>
                  <td className="numeric">{usd.format(then)}</td>
                  <td className="numeric">
                    {usd.format(now)}
                    {row.older_bar && <span className="bar-time older-bar">{barNote(row)}</span>}
                  </td>
                  <td className={`numeric ${tone(since)}`}>{percent.format(since)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default function DayAfterList({ rows, snapshot }: TodayProps) {
  const session = snapshot?.session_date;
  // Kept with the session it was read for, so a new session never shows the old one's days.
  const [loaded, setLoaded] = useState<{ session: string; days: Day[] | null }>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!session) return;
    let current = true;
    const done = (days: Day[] | null) => {
      if (current) setLoaded({ session, days });
    };
    // The newest four sessions hold the two before the shown one, even once a newer one is stored.
    supabase.from("private_daily_closes").select("session_date, cutoff, closes")
      .order("session_date", { ascending: false }).limit(4)
      .then((result) => done(result.error ? null : readDailyCloses(result.data)), () => done(null));
    return () => {
      current = false;
    };
  }, [session, attempt]);

  if (!session) return <p role="status">No private snapshot has been published yet.</p>;
  if (loaded?.session !== session) return <p role="status">Loading stored prices…</p>;
  if (loaded.days === null) {
    return (
      <>
        <p role="status">Stored daily prices are unavailable right now.</p>
        <button type="button" onClick={() => {
          setLoaded(undefined);
          setAttempt(attempt + 1);
        }}>Try again</button>
      </>
    );
  }
  const found = findDayAfter(rows, loaded.days, session);
  if ("reason" in found) return <p role="status">{found.reason}</p>;
  const { from, to, up, down } = found;
  const day = formatDay(to.session_date);
  return (
    <>
      <p>
        The biggest moves on {day}, from the last collected price of {formatDay(from.session_date)} to that of {day}, and
        what those stocks have done since, on {formatDay(session)}. These are not official closes, and a stock split
        shows as a false move.
      </p>
      <div className="gaps">
        <MoveTable id="day-after-up" title={`Jumped on ${day}`} empty="No stock rose that day." stocks={up} />
        <MoveTable id="day-after-down" title={`Dropped on ${day}`} empty="No stock fell that day." stocks={down} />
      </div>
    </>
  );
}
