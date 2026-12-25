import { useEffect, useState } from "react";
import type { ScreenerRow } from "../screener/browse";
import { barNote } from "../screener/StockTable";
import { readDailyCloses, type Day } from "./backtest";
import { supabase } from "./client";
import { DAYS, findCrosses, type Cross } from "./crosses";
import type { PrivateSnapshot } from "./data";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const percent = new Intl.NumberFormat("en-US", {
  style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero",
});

function CrossTable({ id, title, tone, empty, crosses }: {
  id: string; title: string; tone: "gain" | "loss"; empty: string; crosses: Cross[];
}) {
  return (
    <div>
      <h3 id={id}>{title} ({crosses.length})</h3>
      {crosses.length === 0 ? <p>{empty}</p> : (
        <div className="table-scroll" tabIndex={0} role="region" aria-labelledby={id}>
          <table aria-labelledby={id}>
            <thead>
              <tr>
                {["Symbol", "From average", "Average", "Now"].map((name, index) => (
                  <th key={name} scope="col" className={index ? "numeric" : undefined}>{name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {crosses.map((cross) => (
                <tr key={cross.symbol}>
                  <th scope="row">{cross.symbol}</th>
                  <td className={`numeric ${tone}`}>{percent.format(cross.distance)}</td>
                  <td className="numeric">{usd.format(cross.average)}</td>
                  <td className="numeric">
                    {usd.format(cross.row.price!)}
                    {cross.row.older_bar && <span className="bar-time older-bar">{barNote(cross.row)}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/** Replaces the main table with the stocks that just crossed their 20-day average. */
export default function CrossesPanel({ rows, snapshot }: {
  rows: readonly ScreenerRow[];
  snapshot: PrivateSnapshot | null;
}) {
  const [days, setDays] = useState<Day[] | null>();
  const [attempt, setAttempt] = useState(0);
  const cutoff = snapshot?.cutoff;

  useEffect(() => {
    let current = true;
    supabase.from("private_daily_closes").select("session_date, cutoff, closes").then(
      (result) => {
        if (current) setDays(result.error ? null : readDailyCloses(result.data));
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
        <p role="status">Stored daily prices are unavailable right now.</p>
        <button type="button" onClick={() => {
          setDays(undefined);
          setAttempt(attempt + 1);
        }}>Try again</button>
      </>
    );
  }
  const found = findCrosses(rows, days, snapshot);
  if ("reason" in found) return <p role="status">{found.reason}</p>;
  const { up, down, skipped } = found;
  return (
    <>
      <p>
        Stocks whose latest price is on the other side of their {DAYS}-day average from where they ended the previous
        session. The average covers the {DAYS} sessions before the shown one, using each session’s last collected price,
        not the official close. A stock split shows as a false crossing.
        {skipped > 0 && ` Not checked for lack of prices: ${skipped}.`}
      </p>
      <div className="gaps">
        <CrossTable id="cross-up" title="Crossed above" tone="gain" crosses={up}
          empty={`No stock crossed above its ${DAYS}-day average.`} />
        <CrossTable id="cross-down" title="Crossed below" tone="loss" crosses={down}
          empty={`No stock crossed below its ${DAYS}-day average.`} />
      </div>
    </>
  );
}
