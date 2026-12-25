import type { ScreenerRow } from "../screener/browse";
import { barNote } from "../screener/StockTable";
import type { PrivateSnapshot } from "./data";
import type { Histories } from "./history";
import type { CollectorDay } from "./market";
import { findStreaks, MIN_STREAK, type Streak } from "./streaks";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const percent = new Intl.NumberFormat("en-US", {
  style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero",
});

function StreakTable({ id, title, tone, empty, streaks }: {
  id: string; title: string; tone: "gain" | "loss"; empty: string; streaks: Streak[];
}) {
  return (
    <div>
      <h3 id={id}>{title} ({streaks.length})</h3>
      {streaks.length === 0 ? <p>{empty}</p> : (
        <div className="table-scroll" tabIndex={0} role="region" aria-labelledby={id}>
          <table aria-labelledby={id}>
            <thead>
              <tr>
                {["Symbol", "Days in a row", "Change", "Now"].map((name, index) => (
                  <th key={name} scope="col" className={index ? "numeric" : undefined}>{name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {streaks.map((streak) => (
                <tr key={streak.symbol}>
                  <th scope="row">{streak.symbol}</th>
                  <td className="numeric">{streak.days}{streak.orMore ? "+" : ""}</td>
                  <td className={`numeric ${tone}`}>{percent.format(streak.change)}</td>
                  <td className="numeric">
                    {usd.format(streak.row.price!)}
                    {streak.row.older_bar && <span className="bar-time older-bar">{barNote(streak.row)}</span>}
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

/** Replaces the main table with the stocks up or down several sessions in a row. */
export default function StreaksPanel({ rows, history, snapshot, days }: {
  rows: readonly ScreenerRow[];
  history: Histories | null | undefined;
  snapshot: PrivateSnapshot | null;
  days: readonly CollectorDay[];
}) {
  const found = findStreaks(rows, history, snapshot, days);
  if ("reason" in found) return <p role="status">{found.reason}</p>;
  const { sessions, up, down } = found;
  return (
    <>
      <p>
        Stocks up or down {MIN_STREAK} or more sessions in a row. Each session counts its last collected price, not the
        official close; the newest session counts its latest price. Only {sessions} sessions are compared, so a streak marked
        “+” may be longer.
      </p>
      <div className="gaps">
        <StreakTable id="streak-up" title="Up in a row" tone="gain" streaks={up}
          empty={`No stock is up ${MIN_STREAK} sessions in a row.`} />
        <StreakTable id="streak-down" title="Down in a row" tone="loss" streaks={down}
          empty={`No stock is down ${MIN_STREAK} sessions in a row.`} />
      </div>
    </>
  );
}
