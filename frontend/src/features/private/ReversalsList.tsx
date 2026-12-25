import { barNote } from "../screener/StockTable";
import { formatDay, formatTime } from "./market";
import { findReversals, type Side } from "./reversals";
import type { TodayProps } from "./TodayPanel";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const percent = new Intl.NumberFormat("en-US", {
  style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero",
});

const tone = (value: number) => (value > 0 ? "gain" : "loss");

function ReversalTable({ id, title, empty, side }: { id: string; title: string; empty: string; side: Side }) {
  const { total, stocks } = side;
  return (
    <div>
      <h3 id={id}>{title} ({stocks.length} of {total})</h3>
      {total === 0 ? <p>{empty}</p> : (
        <div className="table-scroll highs-scroll" tabIndex={0} role="region" aria-labelledby={id}>
          <table aria-labelledby={id}>
            <thead>
              <tr>
                {["Symbol", "This morning", "Now", "Now vs last close"].map((name, index) => (
                  <th key={name} scope="col" className={index ? "numeric" : undefined}>{name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {stocks.map(({ row, now, morning, since }) => (
                <tr key={row.symbol}>
                  <th scope="row">{row.symbol}</th>
                  <td className={`numeric ${tone(morning)}`}>{percent.format(morning)}</td>
                  <td className="numeric">
                    {usd.format(now)}
                    {row.older_bar && <span className="bar-time older-bar">{barNote(row)}</span>}
                  </td>
                  <td className={`numeric ${tone(since)}`}>{percent.format(since)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default function ReversalsList({ rows, baselines, snapshot }: TodayProps) {
  const found = findReversals(rows, baselines, snapshot);
  if ("reason" in found) return <p role="status">{found.reason}</p>;
  const { open, close, up, down } = found;
  return (
    <>
      <p>
        Stocks that were 1% or more on one side of the last close this morning and are 1% or more on the other side now.
        “This morning” is the day’s first collected price, {formatDay(open.session_date)} {formatTime(open.cutoff)},
        not the official open. Last close is the last collected price, {formatDay(close.session_date)}{" "}
        {formatTime(close.cutoff)}.
      </p>
      <ReversalTable id="turned-up" title="Down this morning, up now" empty="No stock has swung from down to up." side={up} />
      <ReversalTable id="turned-down" title="Up this morning, down now" empty="No stock has swung from up to down." side={down} />
    </>
  );
}
