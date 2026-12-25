import { barNote } from "../screener/StockTable";
import { formatDay, formatTime } from "./market";
import { findClimbers } from "./steady";
import type { TodayProps } from "./TodayPanel";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const percent = new Intl.NumberFormat("en-US", {
  style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero",
});

const share = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 0 });

export default function SteadyList({ rows, history, snapshot }: TodayProps) {
  const found = findClimbers(rows, history, snapshot);
  if ("reason" in found || !snapshot) return <p role="status">{"reason" in found ? found.reason : ""}</p>;
  const { total, stocks } = found;
  return (
    <>
      <p>
        Stocks up 1% or more since their first stored price on {formatDay(snapshot.session_date)}, as of{" "}
        {formatTime(snapshot.cutoff)}, that got there bit by bit: no single step was more than a quarter of the rise,
        they never fell back more than a third of it, and both halves of the day added to it. Uses stored five-minute
        prices, not the official open.
      </p>
      {total === 0 ? <p>No stock has climbed steadily so far.</p> : (
        <div>
          <h3 id="steady">Steady climbers ({stocks.length} of {total})</h3>
          <div className="table-scroll highs-scroll" tabIndex={0} role="region" aria-labelledby="steady">
            <table aria-labelledby="steady">
              <thead>
                <tr>
                  {["Symbol", "First", "Now", "Up", "Biggest step"].map((name, index) => (
                    <th key={name} scope="col" className={index ? "numeric" : undefined}>{name}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {stocks.map(({ row, now, first, rise, step }) => (
                  <tr key={row.symbol}>
                    <th scope="row">{row.symbol}</th>
                    <td className="numeric">{usd.format(first)}</td>
                    <td className="numeric">
                      {usd.format(now)}
                      {row.older_bar && <span className="bar-time older-bar">{barNote(row)}</span>}
                    </td>
                    <td className="numeric gain">{percent.format(rise)}</td>
                    <td className="numeric">{share.format(step)} of the rise</td>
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
