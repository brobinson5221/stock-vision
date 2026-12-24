import { useState } from "react";
import type { ScreenerRow } from "../screener/browse";
import { barNote } from "../screener/StockTable";
import type { Baselines } from "./changes";
import { UNCLASSIFIED, type PrivateSnapshot } from "./data";
import { formatDay, formatTime } from "./market";
import { rankSector } from "./sectorRanking";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const signed = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero",
});

/** The sign carries the direction; colour only repeats it, and a rounded zero has none. */
function Signed({ value, unit }: { value: number | undefined; unit: string }) {
  if (value === undefined) return "—";
  const shown = Math.round(value * 100);
  return <span className={shown > 0 ? "gain" : shown < 0 ? "loss" : undefined}>{signed.format(value)}{unit}</span>;
}

/** Replaces the main table with every stock of one sector. */
export default function SectorPage({ rows, baselines, snapshot }: {
  rows: readonly ScreenerRow[];
  baselines: Baselines | null | undefined;
  snapshot: PrivateSnapshot | null;
}) {
  const sectors = [...new Set(rows.map((row) => row.sector))].filter((name) => name !== UNCLASSIFIED).sort();
  const [picked, setPicked] = useState("");
  const sector = sectors.includes(picked) ? picked : sectors[0];
  if (sector === undefined) return <p role="status">No sectors to show yet.</p>;
  const { close, median, stocks } = rankSector(rows, sector, baselines, snapshot);
  const compared = stocks.filter((stock) => stock.change !== undefined);
  // Counted from the shown figures, so a move printed as 0.00% is not called up or down.
  const up = compared.filter((stock) => Math.round(stock.change! * 100) > 0).length;
  const down = compared.filter((stock) => Math.round(stock.change! * 100) < 0).length;

  return (
    <section aria-labelledby="sector-title" className="sector-page">
      <h3 id="sector-title">{sector} ({stocks.length})</h3>
      <label>
        Sector{" "}
        <select value={sector} onChange={(event) => setPicked(event.target.value)}>
          {sectors.map((name) => <option key={name}>{name}</option>)}
        </select>
      </label>
      <p role="status">
        {baselines === undefined ? "Loading comparison prices…"
          : !close ? "Moves since the last close are unavailable for this sector right now."
          : <>
            {median === undefined ? "Too few current prices for a typical move. "
              : <>Typical (median) move: <b><Signed value={median} unit="%" /></b>. </>}
            {up} up, {down} down, {compared.length} of {stocks.length} compared.
          </>}
      </p>
      {close && (
        <p className="heat-note">
          Since the last close, {formatDay(close.session_date)} {formatTime(close.cutoff)}. “vs sector” is the stock’s
          move minus the typical one, in percentage points.
        </p>
      )}
      <div className="table-scroll" tabIndex={0} role="region" aria-labelledby="sector-title">
        <table aria-labelledby="sector-title">
          <thead>
            <tr>
              {["Symbol", "Since last close", "vs sector", "Price", "Company"].map((name, index) => (
                <th key={name} scope="col" className={index && index < 4 ? "numeric" : undefined}>{name}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {stocks.map(({ row, change, gap }) => (
              <tr key={row.symbol}>
                <th scope="row">{row.symbol}</th>
                <td className="numeric"><Signed value={change} unit="%" /></td>
                <td className="numeric"><Signed value={gap} unit=" pts" /></td>
                <td className="numeric">
                  {row.price === null ? "—" : usd.format(row.price)}
                  {row.older_bar && <span className="bar-time older-bar">{barNote(row)}</span>}
                </td>
                <td>{row.name}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
