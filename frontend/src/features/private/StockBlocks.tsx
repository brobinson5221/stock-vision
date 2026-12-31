import { useState } from "react";
import type { ScreenerRow } from "../screener/browse";
import type { Baselines } from "./changes";
import type { PrivateSnapshot } from "./data";
import type { Histories } from "./history";
import { MEASURES, measureValues, third, type Measure } from "./blockValues";

const signed = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero",
});
const plain = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
const money = new Intl.NumberFormat("en-US", {
  style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 1,
});

/** One block per stock, grouped by sector. The number is always shown, so colour is never the only signal. */
export default function StockBlocks({ rows, baselines, history, snapshot, sector, startOpen = false }: {
  rows: readonly ScreenerRow[];
  baselines: Baselines | null | undefined;
  history: Histories | null | undefined;
  snapshot: PrivateSnapshot | null;
  /** The pressed sector block, or "" for every sector. */
  sector: string;
  /** Picked for "My page", so shown without a press. */
  startOpen?: boolean;
}) {
  const [open, setOpen] = useState(startOpen);
  const [measure, setMeasure] = useState<Measure>("close");
  const { move } = MEASURES.find(({ id }) => id === measure)!;
  const values = open ? measureValues(measure, rows, baselines, history, snapshot) : new Map<string, number>();
  const shown = open ? rows.filter((row) => !sector || row.sector === sector) : [];
  const known = shown.flatMap(({ symbol }) => values.get(symbol) ?? []);
  const bySector: Record<string, ScreenerRow[]> = {};
  for (const row of shown) (bySector[row.sector] ??= []).push(row);
  const groups = Object.entries(bySector).sort(([a], [b]) => a.localeCompare(b));

  const text = (value: number) => measure === "cap" ? money.format(value)
    : measure === "pe" ? plain.format(value)
    : `${value > 0 ? "▲ " : value < 0 ? "▼ " : ""}${signed.format(value)}${measure === "market" ? " pts" : "%"}`;
  const tone = (value: number | undefined) => value === undefined ? "none"
    : !move ? `third-${third(value, known)}`
    : value > 0 ? "up" : value < 0 ? "down" : undefined;

  return (
    <details className="stock-blocks" open={startOpen || undefined} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Stock blocks</summary>
      {open && <>
        <label>
          Colour by{" "}
          <select value={measure} onChange={(event) => setMeasure(event.target.value as Measure)}>
            {MEASURES.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
        <p className="heat-note" role="status">
          {known.length === 0 ? "There is nothing to colour these blocks by right now."
            : `${move ? "Green is up and red is down." : "A brighter edge and fill mean a higher third of the shown stocks."} ${
              known.length} of ${shown.length} stocks have a value; “—” has none.`}
        </p>
        {groups.map(([name, stocks]) => (
          <section key={name} aria-label={name}>
            <h4>{name}</h4>
            <ul>
              {stocks
                .sort((a, b) => (values.get(b.symbol) ?? -Infinity) - (values.get(a.symbol) ?? -Infinity)
                  || a.symbol.localeCompare(b.symbol))
                .map(({ symbol }) => {
                  const value = values.get(symbol);
                  return (
                    <li key={symbol} className={tone(value)}>
                      <b>{symbol}</b>
                      <span>{value === undefined ? "—" : text(value)}</span>
                    </li>
                  );
                })}
            </ul>
          </section>
        ))}
      </>}
    </details>
  );
}
