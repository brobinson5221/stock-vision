import type { ScreenerRow } from "../screener/browse";
import { findSwings, type Swing } from "./calm";
import type { PrivateSnapshot } from "./data";
import type { Histories } from "./history";

const SHOWN = 10;
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const percent = new Intl.NumberFormat("en-US", {
  style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2,
});

function SwingTable({ id, title, swings, rows }: {
  id: string; title: string; swings: Swing[]; rows: Map<string, ScreenerRow>;
}) {
  return (
    <div>
      <h3 id={id}>{title}</h3>
      <div className="table-scroll" tabIndex={0} role="region" aria-labelledby={id}>
        <table aria-labelledby={id}>
          <thead>
            <tr>
              <th scope="col">Symbol</th>
              <th scope="col">Sector</th>
              <th scope="col" className="numeric">Daily swing</th>
              <th scope="col" className="numeric">Price</th>
            </tr>
          </thead>
          <tbody>
            {swings.map(({ symbol, swing }) => {
              const row = rows.get(symbol);
              return (
                <tr key={symbol}>
                  <th scope="row">{symbol}</th>
                  <td>{row?.sector}</td>
                  <td className="numeric">{percent.format(swing)}</td>
                  <td className="numeric">{row?.price == null ? "No price" : usd.format(row.price)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Replaces the main table with the stocks that swing the most and the least. */
export default function CalmPanel({ rows, history, snapshot }: {
  rows: readonly ScreenerRow[];
  history: Histories | null | undefined;
  snapshot: PrivateSnapshot | null;
}) {
  if (history === undefined) return <p role="status">Loading price history…</p>;
  if (history === null) return <p role="status">Price history is unavailable right now.</p>;
  const { sessions, todayLeftOut, leftOut, ranked } = findSwings(history, snapshot);
  if (ranked.length === 0) return <p role="status">There is not a full session of prices to compare yet.</p>;
  const bySymbol = new Map(rows.map((row) => [row.symbol, row]));
  const shown = Math.min(SHOWN, Math.max(1, Math.floor(ranked.length / 2)));
  return (
    <>
      <p>
        Daily swing is how far a stock moved between its lowest and highest price in one day, as a percent of the
        lowest, averaged over {sessions === 1 ? "1 session" : `${sessions} sessions`}. It counts up and down moves
        alike and uses prices collected about every half hour, so brief spikes can be missed.
        {todayLeftOut && " The current session is left out until it closes."}
        {leftOut > 0 && ` Stocks without prices for every session are left out (${leftOut}).`}
      </p>
      <div className="gaps">
        <SwingTable id="jumpiest" title="Jumpiest" swings={ranked.slice(0, shown)} rows={bySymbol} />
        <SwingTable id="calmest" title="Calmest" swings={ranked.slice(-shown).reverse()} rows={bySymbol} />
      </div>
    </>
  );
}
