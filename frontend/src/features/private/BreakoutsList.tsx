import { useEffect, useState } from "react";
import { supabase } from "./client";
import { formatDay, formatTime } from "./market";
import { findBreakouts, readOpeningRange, type Side } from "./openingRange";
import type { TodayProps } from "./TodayPanel";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const percent = new Intl.NumberFormat("en-US", {
  style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero",
});

function BreakoutTable({ id, title, empty, level, side }: {
  id: string; title: string; empty: string; level: string; side: Side;
}) {
  const { total, stocks } = side;
  return (
    <div>
      <h3 id={id}>{title} ({stocks.length} of {total})</h3>
      {total === 0 ? <p>{empty}</p> : (
        <div className="table-scroll highs-scroll" tabIndex={0} role="region" aria-labelledby={id}>
          <table aria-labelledby={id}>
            <thead>
              <tr>
                {["Symbol", level, "Now", "Past it by"].map((name, index) => (
                  <th key={name} scope="col" className={index ? "numeric" : undefined}>{name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {stocks.map(({ row, now, level: edge, past }) => (
                <tr key={row.symbol}>
                  <th scope="row">{row.symbol}</th>
                  <td className="numeric">{usd.format(edge)}</td>
                  <td className="numeric">{usd.format(now)}</td>
                  <td className={`numeric ${past > 0 ? "gain" : "loss"}`}>{percent.format(past)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default function BreakoutsList({ rows, snapshot }: TodayProps) {
  // Kept with the session it was worked out for, so a refresh never removes a focused table.
  const [shown, setShown] = useState<{ found: ReturnType<typeof findBreakouts>; date: string; cutoff: string }>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!snapshot) return;
    let current = true;
    const fail = () => {
      if (current) setFailed(true);
    };
    supabase.from("private_opening_range").select("symbol, session_date, low, high, prices").then((result) => {
      if (!current) return;
      const range = result.error ? null : readOpeningRange(result.data);
      if (!range) return fail();
      setFailed(false);
      setShown({ found: findBreakouts(rows, snapshot, range), date: snapshot.session_date, cutoff: snapshot.cutoff });
    }, fail);
    return () => {
      current = false;
    };
  }, [rows, snapshot]);

  if (!snapshot) return <p role="status">No private snapshot has been published yet.</p>;
  if (!shown) {
    return <p role="status">{failed ? "First half-hour prices are unavailable right now." : "Loading collected prices…"}</p>;
  }
  const { found, date, cutoff } = shown;
  if ("reason" in found) return <p role="status">{found.reason}</p>;
  const { left, above, below } = found;
  return (
    <>
      <p>
        Stocks above or below every price collected from 9:35 to 10:00 AM ET on {formatDay(date)}, as of{" "}
        {formatTime(cutoff)}. These are five-minute prices, not the exchange’s official high and low.
        {left > 0 && ` ${left} without enough prices to compare ${left === 1 ? "is" : "are"} left out.`}
      </p>
      <BreakoutTable id="broke-above" title="Above the first half hour" empty="No stock is above its range."
        level="Range high" side={above} />
      <BreakoutTable id="broke-below" title="Below the first half hour" empty="No stock is below its range."
        level="Range low" side={below} />
    </>
  );
}
