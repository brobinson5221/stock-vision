import { useId } from "react";
import type { ScreenerRow } from "./browse";

const TILES = 7;
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const percent = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero",
});

/** The largest moves up or down, as tiles. The signed percent carries the direction, not the colour. */
export default function MoversBoard({ rows, note }: { rows: readonly ScreenerRow[]; note: string }) {
  const heading = useId();
  const movers = rows.filter((row) => row.change_pct != null && row.price !== null)
    .sort((a, b) => Math.abs(b.change_pct!) - Math.abs(a.change_pct!))
    .slice(0, TILES);
  if (movers.length === 0) return null;
  return (
    <section className="board" aria-labelledby={heading}>
      <h3 id={heading}>{note}</h3>
      <ul>
        {movers.map(({ symbol, price, change_pct }) => (
          <li key={symbol} className={change_pct! > 0 ? "up" : change_pct! < 0 ? "down" : undefined}
            style={{ flexGrow: Math.abs(change_pct!) + 0.8 }}>
            <b>{symbol}</b>
            <span>{percent.format(change_pct!)}%</span>
            <small>{usd.format(price!)}</small>
          </li>
        ))}
      </ul>
    </section>
  );
}
