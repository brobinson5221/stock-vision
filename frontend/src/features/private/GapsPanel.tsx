import type { ScreenerRow } from "../screener/browse";
import { barNote } from "../screener/StockTable";
import type { Baselines } from "./changes";
import type { PrivateSnapshot } from "./data";
import { findGaps, type Gap } from "./gaps";
import { formatDay, formatTime } from "./market";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const percent = new Intl.NumberFormat("en-US", {
  style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero",
});

const tone = (value: number) => (value > 0 ? "gain" : value < 0 ? "loss" : "");

function GapTable({ id, title, empty, gaps }: { id: string; title: string; empty: string; gaps: Gap[] }) {
  return (
    <div>
      <h3 id={id}>{title} ({gaps.length})</h3>
      {gaps.length === 0 ? <p>{empty}</p> : (
        <div className="table-scroll" tabIndex={0} role="region" aria-labelledby={id}>
          <table aria-labelledby={id}>
            <thead>
              <tr>
                {["Symbol", "Last close", "Opened", "Gap", "Now", "Since open"].map((name, index) => (
                  <th key={name} scope="col" className={index ? "numeric" : undefined}>{name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {gaps.map((row) => (
                <tr key={row.symbol}>
                  <th scope="row">{row.symbol}</th>
                  <td className="numeric">{usd.format(row.lastClose)}</td>
                  <td className="numeric">{usd.format(row.opened)}</td>
                  <td className={`numeric ${tone(row.gap)}`}>{percent.format(row.gap)}</td>
                  <td className="numeric">
                    {usd.format(row.now)}
                    {row.row.older_bar && <span className="bar-time older-bar">{barNote(row.row)}</span>}
                  </td>
                  <td className="numeric">
                    <span className={tone(row.sinceOpen)}>{percent.format(row.sinceOpen)}</span>
                    {row.filled && " · gap filled"}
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

/** Replaces the main table with the day's opening gaps. */
export default function GapsPanel({ rows, baselines, snapshot }: {
  rows: readonly ScreenerRow[];
  baselines: Baselines | null | undefined;
  snapshot: PrivateSnapshot | null;
}) {
  const found = findGaps(rows, baselines, snapshot);
  if ("reason" in found) return <p role="status">{found.reason}</p>;
  const { open, close, up, down } = found;
  return (
    <>
      <p>
        Stocks that opened 2% or more from the last close. Uses the first and last collected prices, not the official
        open and close: last close is {formatDay(close.session_date)} {formatTime(close.cutoff)}, opened is{" "}
        {formatDay(open.session_date)} {formatTime(open.cutoff)}.
      </p>
      <div className="gaps">
        <GapTable id="gap-up" title="Gap up" empty="No stocks opened 2% or more above the last close." gaps={up} />
        <GapTable id="gap-down" title="Gap down" empty="No stocks opened 2% or more below the last close." gaps={down} />
      </div>
    </>
  );
}
