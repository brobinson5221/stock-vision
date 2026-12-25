import type { ScreenerRow } from "../screener/browse";
import type { Baselines } from "./changes";
import type { PrivateSnapshot } from "./data";
import { formatDay, formatTime } from "./market";
import { sectorMoves } from "./sectors";

const percent = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero",
});

/** So eleven blocks fit on one row. */
const SHORT: Record<string, string> = {
  "Information Technology": "Info Tech",
  "Consumer Staples": "Cons. Staples",
  "Consumer Discretionary": "Cons. Discr.",
  "Communication Services": "Comm. Services",
};

// An automatic reload can drop the focused block, which would leave keyboard focus nowhere.
// React runs this cleanup just before the button leaves the page.
function keepFocus(button: HTMLButtonElement) {
  return () => {
    if (button !== document.activeElement) return;
    queueMicrotask(() => {
      if (button.isConnected) return;
      (document.querySelector<HTMLElement>(".heat button")
        ?? document.querySelector<HTMLElement>(".filters-panel summary"))?.focus();
    });
  };
}

export default function SectorStrip({ rows, baselines, snapshot, sector: picked, onSector }: {
  rows: readonly ScreenerRow[];
  baselines: Baselines | null | undefined;
  snapshot: PrivateSnapshot | null;
  sector: string;
  onSector: (sector: string) => void;
}) {
  const moves = sectorMoves(rows, baselines, snapshot);
  if (!moves) return null;
  const { close, sectors } = moves;
  return (
    <section aria-labelledby="heat-note">
      <p id="heat-note" className="heat-note">
        S&P 500 sectors since the last close, {formatDay(close.session_date)} {formatTime(close.cutoff)} (median
        of the stocks with a current price and a last close). Press one to show only that sector.
      </p>
      <ul className="heat">
        {sectors.map(({ sector, change }) => (
          <li key={sector} className={change > 0 ? "up" : change < 0 ? "down" : undefined}>
            <button ref={keepFocus} type="button" aria-pressed={picked === sector} onClick={() => onSector(picked === sector ? "" : sector)}>
              <span>{SHORT[sector] ?? sector}</span>
              <b>{change > 0 ? "▲ " : change < 0 ? "▼ " : ""}{percent.format(change)}%</b>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
