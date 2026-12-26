import { useEffect, useState } from "react";
import { supabase } from "./client";
import { findHourMoves, readHourBaseline, type HourMoves } from "./hour";
import { formatDay, formatTime } from "./market";
import type { TodayProps } from "./TodayPanel";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const percent = new Intl.NumberFormat("en-US", {
  style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero",
});

export default function HourMoversList({ rows, snapshot }: TodayProps) {
  // Kept with the session it was worked out for, so a refresh never removes a focused table.
  const [shown, setShown] = useState<{ found: HourMoves; date: string }>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!snapshot) return;
    let current = true;
    const fail = () => {
      if (current) setFailed(true);
    };
    supabase.from("private_hour_baseline").select("latest_cutoff, cutoff, rows").maybeSingle().then((result) => {
      if (!current) return;
      const baseline = result.error ? null : readHourBaseline(result.data);
      if (!baseline) return fail();
      setFailed(false);
      // A newer sweep than the shown prices: the next reload brings both together.
      if (baseline.latest !== Date.parse(snapshot.cutoff)) return;
      setShown({ found: findHourMoves(rows, snapshot, baseline), date: snapshot.session_date });
    }, fail);
    return () => {
      current = false;
    };
  }, [rows, snapshot]);

  if (!snapshot) return <p role="status">No private snapshot has been published yet.</p>;
  if (!shown) {
    return <p role="status">{failed ? "Prices from an hour ago are unavailable right now." : "Loading collected prices…"}</p>;
  }
  const { found, date } = shown;
  if ("reason" in found) return <p role="status">{found.reason}</p>;
  const { from, to, total, left, stocks } = found;
  return (
    <>
      <p>
        Price moves from {formatTime(from)} to {formatTime(to)} on {formatDay(date)}, using collected five-minute
        prices. {left > 0 && `${left} without a price near both times ${left === 1 ? "is" : "are"} left out.`}
      </p>
      {total === 0 ? <p>No compared stock moved.</p> : (
        <div>
          <h3 id="hour-movers">Biggest moves ({stocks.length} of {total})</h3>
          <div className="table-scroll highs-scroll" tabIndex={0} role="region" aria-labelledby="hour-movers">
            <table aria-labelledby="hour-movers">
              <thead>
                <tr>
                  {["Symbol", formatTime(from), formatTime(to), "Move"].map((name, index) => (
                    <th key={index} scope="col" className={index ? "numeric" : undefined}>{name}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {stocks.map(({ symbol, before, now, move }) => (
                  <tr key={symbol}>
                    <th scope="row">{symbol}</th>
                    <td className="numeric">{usd.format(before)}</td>
                    <td className="numeric">{usd.format(now)}</td>
                    <td className={`numeric ${move > 0 ? "gain" : "loss"}`}>{percent.format(move)}</td>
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
