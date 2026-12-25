import { barNote } from "../screener/StockTable";
import { formatDay, formatTime } from "./market";
import { findRecoveries } from "./today";
import type { TodayProps } from "./TodayPanel";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const percent = new Intl.NumberFormat("en-US", {
  style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero",
});

export default function RecoveriesList({ rows, history, snapshot }: TodayProps) {
  const found = findRecoveries(rows, history, snapshot);
  if ("reason" in found || !snapshot) return <p role="status">{"reason" in found ? found.reason : ""}</p>;
  const { total, stocks } = found;
  return (
    <>
      <p>
        How far each stock has climbed from its low on {formatDay(snapshot.session_date)}, as of{" "}
        {formatTime(snapshot.cutoff)}. The low is the lowest stored five-minute price, not the exchange’s official low.
      </p>
      {total === 0 ? <p>No stock is above its lowest stored price.</p> : (
        <div>
          <h3 id="recoveries">Biggest recoveries ({stocks.length} of {total})</h3>
          <div className="table-scroll highs-scroll" tabIndex={0} role="region" aria-labelledby="recoveries">
            <table aria-labelledby="recoveries">
              <thead>
                <tr>
                  {["Symbol", "Low", "Now", "Up from low"].map((name, index) => (
                    <th key={name} scope="col" className={index ? "numeric" : undefined}>{name}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {stocks.map(({ row, now, low, climb }) => (
                  <tr key={row.symbol}>
                    <th scope="row">{row.symbol}</th>
                    <td className="numeric">{usd.format(low)}</td>
                    <td className="numeric">
                      {usd.format(now)}
                      {row.older_bar && <span className="bar-time older-bar">{barNote(row)}</span>}
                    </td>
                    <td className="numeric gain">{percent.format(climb)}</td>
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
