import { barNote } from "../screener/StockTable";
import { findClosedGaps } from "./closedGaps";
import { formatDay, formatTime } from "./market";
import type { TodayProps } from "./TodayPanel";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const percent = new Intl.NumberFormat("en-US", {
  style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero",
});

export default function ClosedGapsList({ rows, history, baselines, snapshot }: TodayProps) {
  const found = findClosedGaps(rows, history, baselines, snapshot);
  if ("reason" in found || !snapshot) return <p role="status">{"reason" in found ? found.reason : ""}</p>;
  const { gapped, stocks } = found;
  return (
    <>
      <p>
        Stocks that opened 2% or more from the last close and have since traded back to it, on{" "}
        {formatDay(snapshot.session_date)} as of {formatTime(snapshot.cutoff)}. A stock stays listed if it moves away
        again. Uses stored five-minute prices, not the official open, close, high or low.
      </p>
      {stocks.length === 0 ? (
        <p>{gapped === 0 ? "No stocks opened 2% or more from the last close." : "No gap has closed so far."}</p>
      ) : (
        <div>
          <h3 id="closed-gaps">Gaps closed ({stocks.length} of {gapped})</h3>
          <div className="table-scroll highs-scroll" tabIndex={0} role="region" aria-labelledby="closed-gaps">
            <table aria-labelledby="closed-gaps">
              <thead>
                <tr>
                  {["Symbol", "Last close", "Opened", "Gap", "Now"].map((name, index) => (
                    <th key={name} scope="col" className={index ? "numeric" : undefined}>{name}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {stocks.map(({ symbol, lastClose, opened, gap, now, row }) => (
                  <tr key={symbol}>
                    <th scope="row">{symbol}</th>
                    <td className="numeric">{usd.format(lastClose)}</td>
                    <td className="numeric">{usd.format(opened)}</td>
                    <td className={`numeric ${gap > 0 ? "gain" : "loss"}`}>{percent.format(gap)}</td>
                    <td className="numeric">
                      {usd.format(now)}
                      {row.older_bar && <span className="bar-time older-bar">{barNote(row)}</span>}
                    </td>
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
