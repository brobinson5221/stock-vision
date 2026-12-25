import { useState } from "react";
import type { ScreenerRow } from "../screener/browse";
import { barNote } from "../screener/StockTable";
import type { PrivateSnapshot } from "./data";
import { findHighs, type Extreme } from "./highs";
import type { Histories } from "./history";
import { formatDay, formatTime } from "./market";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const percent = new Intl.NumberFormat("en-US", {
  style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero",
});

function ExtremeTable({ id, title, before, stocks }: {
  id: string;
  title: string;
  before: string;
  stocks: Extreme[];
}) {
  return (
    <div>
      <h3 id={id}>{title} ({stocks.length})</h3>
      {stocks.length === 0 ? <p>None right now.</p> : (
        <div className="table-scroll highs-scroll" tabIndex={0} role="region" aria-labelledby={id}>
          <table aria-labelledby={id}>
            <thead>
              <tr>
                {["Symbol", "Now", before, "Past it by"].map((name, index) => (
                  <th key={name} scope="col" className={index ? "numeric" : undefined}>{name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {stocks.map((stock) => (
                <tr key={stock.row.symbol}>
                  <th scope="row">{stock.row.symbol}</th>
                  <td className="numeric">
                    {usd.format(stock.now)}
                    {stock.row.older_bar && <span className="bar-time older-bar">{barNote(stock.row)}</span>}
                  </td>
                  <td className="numeric">{usd.format(stock.before)}</td>
                  <td className={`numeric ${stock.beyond > 0 ? "gain" : "loss"}`}>{percent.format(stock.beyond)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/** Replaces the main table with the stocks at a new high or low of the collected prices. */
export default function HighsPanel(props: {
  rows: readonly ScreenerRow[];
  history: (Histories & { cutoff: string }) | null | undefined;
  snapshot: PrivateSnapshot | null;
}) {
  const { rows, history, snapshot } = props;
  // The last matching pair stays up, with its own time, while newer lines load, so a refresh
  // never removes a focused table.
  const [held, setHeld] = useState<typeof props>();
  if (history && history.cutoff === snapshot?.cutoff && (held?.history !== history || held.rows !== rows)) {
    setHeld(props);
  }
  const shown = history === null ? props : held ?? props;
  const found = findHighs(shown.rows, shown.history, shown.snapshot);
  if ("reason" in found || !shown.snapshot) return <p role="status">{"reason" in found ? found.reason : ""}</p>;
  const { day, multi, sessions } = found;
  return (
    <>
      <p>
        Stocks whose price as of {formatDay(shown.snapshot.session_date)} {formatTime(shown.snapshot.cutoff)} is above or below
        the earlier collected prices. Day lists use that day's prices. These are not official highs and lows.
      </p>
      <div className="gaps">
        <ExtremeTable id="day-high" title="New day high" before="Earlier high" stocks={day.high} />
        <ExtremeTable id="day-low" title="New day low" before="Earlier low" stocks={day.low} />
      </div>
      {sessions > 1 ? (
        <>
          <p>
            Over the last {sessions} stored sessions, today included. Earlier sessions are compared at one price each
            half hour, so a brief spike between them is not counted. A stock split shows as a false high or low.
          </p>
          <div className="gaps">
            <ExtremeTable id="multi-high" title={`New ${sessions}-session high`} before="Earlier high" stocks={multi.high} />
            <ExtremeTable id="multi-low" title={`New ${sessions}-session low`} before="Earlier low" stocks={multi.low} />
          </div>
        </>
      ) : <p>No earlier session is stored, so there is no multi-session list yet.</p>}
    </>
  );
}
