// One dot per stock, with a choice of what goes on each axis, shown in place of the table.
import "./scatter.css";
import type { ScreenerRow } from "../screener/browse";
import { compactUsd } from "../screener/StockTable";
import type { Baselines } from "./changes";
import type { PrivateSnapshot } from "./data";
import { scatter, type Axis } from "./scatter";
import { sectorMoves } from "./sectors";
import { formatVolume } from "./volume";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const ratio = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const signed = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2, signDisplay: "exceptZero" });

const MEASURES = [
  { id: "pe", label: "P/E ratio", log: false, format: (value: number) => ratio.format(value) },
  { id: "change", label: "Change since last close", log: false, format: (value: number) => `${signed.format(value)}%` },
  { id: "price", label: "Price", log: true, format: (value: number) => usd.format(value) },
  { id: "cap", label: "Market cap", log: true, format: (value: number) => compactUsd.format(value) },
  { id: "volume", label: "Volume today", log: true, format: formatVolume },
] as const;
type Measure = (typeof MEASURES)[number];

export interface ScatterChoice {
  x: Measure["id"];
  y: Measure["id"];
  /** The stock in the "Open a stock" list, kept so "Back" returns to it. */
  picked: string;
}

export const FIRST_CHOICE: ScatterChoice = { x: "pe", y: "change", picked: "" };

const percent = (at: number) => `${at * 100}%`;

function Ticks({ axis, measure, className }: { axis: Axis; measure: Measure; className: string }) {
  return (
    <div className={className} aria-hidden="true">
      {[0, 0.5, 1].map((at) => <span key={at}>{measure.format(axis.value(at))}</span>)}
    </div>
  );
}

export default function ScatterPanel({ rows, baselines, snapshot, volumes, fundamentals, choice, onChoice, onOpen }: {
  rows: readonly ScreenerRow[];
  /** Undefined while loading, null when unreadable; `volumes` and `fundamentals` are the same. */
  baselines: Baselines | null | undefined;
  snapshot: PrivateSnapshot | null;
  volumes: ReadonlyMap<string, number> | null | undefined;
  fundamentals: boolean | undefined;
  choice: ScatterChoice;
  onChoice: (choice: ScatterChoice) => void;
  onOpen: (symbol: string) => void;
}) {
  const bySymbol = new Map(rows.map((row) => [row.symbol, row]));
  const moves = sectorMoves(rows, baselines, snapshot)?.changes;
  const values: Record<Measure["id"], (symbol: string) => number | undefined> = {
    pe: (symbol) => bySymbol.get(symbol)?.pe_ratio ?? undefined,
    change: (symbol) => moves?.get(symbol),
    price: (symbol) => bySymbol.get(symbol)?.price ?? undefined,
    cap: (symbol) => bySymbol.get(symbol)?.market_cap ?? undefined,
    volume: (symbol) => volumes?.get(symbol),
  };
  const x = MEASURES.find((measure) => measure.id === choice.x)!;
  const y = MEASURES.find((measure) => measure.id === choice.y)!;

  // Why an axis has nothing at all, rather than every stock counted as left out.
  const waiting = (measure: Measure) => {
    const source = measure.id === "change" ? baselines : measure.id === "volume" ? volumes
      : measure.id === "price" ? true : fundamentals;
    if (source === undefined) return `Loading ${measure.label}…`;
    if (source === null || source === false || (measure.id === "change" && !moves)) {
      return `${measure.label} is unavailable right now.`;
    }
    return undefined;
  };
  const note = waiting(x) ?? waiting(y);
  const plot = scatter(rows.map((row) => row.symbol), values[x.id], x.log, values[y.id], y.log);
  const symbols = [...bySymbol.keys()].sort();
  const picked = bySymbol.has(choice.picked) ? choice.picked : symbols[0] ?? "";
  const open = (symbol: string) => {
    onChoice({ ...choice, picked: symbol });
    onOpen(symbol);
  };
  const picker = (label: string, key: "x" | "y") => (
    <label>
      {label}{" "}
      <select value={choice[key]} onChange={(event) => onChoice({ ...choice, [key]: event.target.value })}>
        {MEASURES.map((measure) => <option key={measure.id} value={measure.id}>{measure.label}</option>)}
      </select>
    </label>
  );

  return (
    <section aria-labelledby="scatter-title" className="scatter">
      <h3 id="scatter-title">{y.label} against {x.label}</h3>
      <div className="scatter-controls">
        {picker("Across", "x")}
        {picker("Up", "y")}
      </div>
      {note ? <p role="status">{note}</p> : <>
        <p role="status">
          {plot.dots.length} of {rows.length} stocks plotted. {plot.missing} left out for a missing number.
          {plot.beyond > 0 && ` ${plot.beyond} far outside the rest, drawn as rings on the edge.`}
        </p>
        {plot.dots.length > 0 && <div className="scatter-plot">
          <Ticks axis={plot.along} measure={y} className="scatter-y" />
          {/* Mouse targets only; the list below opens the same pages from the keyboard. */}
          <svg role="img" aria-label={`Dot plot of ${y.label} against ${x.label}`}>
            {x.id === "change" && <Zero at={plot.across.at(0)} upright />}
            {y.id === "change" && <Zero at={plot.along.at(0)} />}
            {plot.dots.map((dot) => (
              <circle key={dot.symbol} className={dot.beyond ? "beyond" : undefined} r="4"
                cx={percent(dot.left)} cy={percent(1 - dot.up)} onClick={() => open(dot.symbol)}>
                <title>{`${dot.symbol}: ${x.label} ${x.format(dot.x)}, ${y.label} ${y.format(dot.y)}`}</title>
              </circle>
            ))}
          </svg>
          <Ticks axis={plot.across} measure={x} className="scatter-x" />
        </div>}
        <p className="heat-note">
          {x.label} runs across and {y.label} runs up.
          {(x.log || y.log) && " Price, market cap and volume use a log scale, where each step multiplies."}
          {moves && [x.id, y.id].includes("change") && " A dashed line marks no change."}
        </p>
      </>}
      {picked && <form onSubmit={(event) => {
        event.preventDefault();
        open(picked);
      }}>
        <label>
          Open a stock{" "}
          <select value={picked} onChange={(event) => onChoice({ ...choice, picked: event.target.value })}>
            {symbols.map((symbol) => <option key={symbol}>{symbol}</option>)}
          </select>
        </label>{" "}
        <button type="submit" data-symbol={picked}>Open</button>
      </form>}
    </section>
  );
}

function Zero({ at, upright }: { at: number; upright?: boolean }) {
  if (at < 0 || at > 1) return null;
  const here = percent(upright ? at : 1 - at);
  return upright
    ? <line className="zero" x1={here} x2={here} y1="0" y2="100%" />
    : <line className="zero" x1="0" x2="100%" y1={here} y2={here} />;
}
