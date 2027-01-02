import type { ScreenerRow } from "../screener/browse";
import { barNote } from "../screener/StockTable";
import { DAYS, findCrosses, type Cross } from "./crosses";
import type { PrivateSnapshot } from "./data";
import { usd, percent } from "../screener/format";
import ClosesUnavailable from "./ClosesUnavailable";
import { useViewCloses } from "./useCloses";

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
  const { days, retry } = useViewCloses(snapshot?.cutoff);

  if (days === undefined) return <p role="status">Loading stored prices…</p>;
  if (days === null) return <ClosesUnavailable retry={retry} />;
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
