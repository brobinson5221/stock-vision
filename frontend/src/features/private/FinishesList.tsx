import { useEffect, useState } from "react";
import { barNote } from "../screener/StockTable";
import { dayState, findFinishes, type FinishList } from "./finishes";
import { formatDay, formatTime } from "./market";
import type { TodayProps } from "./TodayPanel";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const percent = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 0 });

function Table({ id, title, empty, list }: { id: string; title: string; empty: string; list: FinishList }) {
  if (list.total === 0) return <div><h3>{title}</h3><p>{empty}</p></div>;
  return (
    <div>
      <h3 id={id}>{title} ({list.stocks.length} of {list.total})</h3>
      <div className="table-scroll highs-scroll" tabIndex={0} role="region" aria-labelledby={id}>
        <table aria-labelledby={id}>
          <thead>
            <tr>
              {["Symbol", "Low", "High", "Now", "Place in range"].map((name, index) => (
                <th key={name} scope="col" className={index ? "numeric" : undefined}>{name}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {list.stocks.map(({ row, now, low, high, place }) => (
              <tr key={row.symbol}>
                <th scope="row">{row.symbol}</th>
                <td className="numeric">{usd.format(low)}</td>
                <td className="numeric">{usd.format(high)}</td>
                <td className="numeric">
                  {usd.format(now)}
                  {row.older_bar && <span className="bar-time older-bar">{barNote(row)}</span>}
                </td>
                <td className="numeric">{percent.format(place)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function FinishesList({ rows, history, snapshot }: TodayProps) {
  // The close can pass while the list is up, so the clock is re-read each minute.
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  const found = findFinishes(rows, history, snapshot);
  if ("reason" in found || !snapshot) return <p role="status">{"reason" in found ? found.reason : ""}</p>;
  const state = dayState(now, snapshot);
  return (
    <>
      {state !== "finished" && (
        <p>
          <strong>The day isn’t finished.</strong>{" "}
          {state === "open" ? "These are places so far, not finishes."
            : "Collection stopped before the close, so these are not finishes."}
        </p>
      )}
      <p>
        Stocks within a tenth of their range from the high or the low on {formatDay(snapshot.session_date)}, as of{" "}
        {formatTime(snapshot.cutoff)}. 100% is the high and 0% is the low. The high and low are the highest and
        lowest stored five-minute prices, not the exchange’s official figures.
      </p>
      <Table id="near-high" title="Near the high" empty="No stock is near its high." list={found.strong} />
      <Table id="near-low" title="Near the low" empty="No stock is near its low." list={found.weak} />
    </>
  );
}
