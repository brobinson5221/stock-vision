import type { ScreenerRow } from "../screener/browse";
import { barNote } from "../screener/StockTable";
import type { Histories } from "./history";
import { findWeekMovers, type WeekMover } from "./week";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const percent = new Intl.NumberFormat("en-US", {
  style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero",
});

export function WeekTable({ id, title, empty, movers }: { id: string; title: string; empty: string; movers: WeekMover[] }) {
  return (
    <div>
      <h3 id={id}>{title}</h3>
      {movers.length === 0 ? <p>{empty}</p> : (
        <div className="table-scroll" tabIndex={0} role="region" aria-labelledby={id}>
          <table aria-labelledby={id}>
            <thead>
              <tr>
                {["Symbol", "Start", "Now", "Move"].map((name, index) => (
                  <th key={name} scope="col" className={index ? "numeric" : undefined}>{name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {movers.map((mover) => (
                <tr key={mover.symbol}>
                  <th scope="row">{mover.symbol}</th>
                  <td className="numeric">{usd.format(mover.from)}</td>
                  <td className="numeric">
                    {usd.format(mover.now)}
                    {mover.row.older_bar && <span className="bar-time older-bar">{barNote(mover.row)}</span>}
                  </td>
                  <td className={`numeric ${mover.move > 0 ? "gain" : "loss"}`}>{percent.format(mover.move)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/** Replaces the main table with the biggest moves over the stored sessions. */
export default function WeekPanel({ rows, history, sessionDate }: {
  rows: readonly ScreenerRow[];
  history: Histories | null | undefined;
  sessionDate: string | undefined;
}) {
  const found = findWeekMovers(rows, history, sessionDate);
  if ("reason" in found) return <p role="status">{found.reason}</p>;
  const { sessions, up, down, leftOut } = found;
  return (
    <>
      <p>
        The biggest moves over the last {sessions} stored sessions, from the first half-hour price of the oldest one
        (normally about 10:00 AM ET) to now. It does not include the move into that session. A stock split shows as a large move.
        {leftOut > 0 && ` ${leftOut} ${leftOut === 1 ? "stock is" : "stocks are"} left out for missing prices.`}
      </p>
      {/* The gap list's two-column layout fits here too. */}
      <div className="gaps">
        <WeekTable id="week-up" title="Biggest gains" empty="No stock is up over these sessions." movers={up} />
        <WeekTable id="week-down" title="Biggest falls" empty="No stock is down over these sessions." movers={down} />
      </div>
    </>
  );
}
