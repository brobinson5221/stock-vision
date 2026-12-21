import { barSpan, capPosition, median, PE_BINS, PE_TOP, peBin, pePosition } from "./compareMath";
import type { ScreenerRow } from "./browse";
import { barNote } from "./StockTable";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const big = new Intl.NumberFormat("en-US", {
  style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 1,
});
const ratio = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

export type Picks = readonly [string, string];

const percent = (share: number) => `${(share * 100).toFixed(2)}%`;
const capped = (row: ScreenerRow) => row.market_cap !== null && row.market_cap > 0;

/**
 * A circle for the first pick and an open square for the second, so colour is never the only difference
 * and both still show when the two sit on the same spot.
 */
function Mark({ second, x, y }: { second: boolean; x: string; y: string }) {
  return second
    ? <rect className="pick-b" x={x} y={y} width="17" height="17" rx="2" transform="translate(-8.5 -8.5)" />
    : <circle className="pick-a" cx={x} cy={y} r="6" />;
}

function Key({ second }: { second: boolean }) {
  return <svg width="18" height="18" aria-hidden="true"><Mark second={second} x="9" y="9" /></svg>;
}

function MarketMap({ rows, picks }: { rows: readonly ScreenerRow[]; picks: readonly ScreenerRow[] }) {
  const plotted = rows.filter((row) => capped(row) && row.pe_ratio !== null);
  const caps = plotted.map((row) => row.market_cap as number);
  const low = Math.min(...caps);
  const high = Math.max(...caps);
  const x = (row: ScreenerRow) => percent(capPosition(row.market_cap as number, low, high));
  const y = (row: ScreenerRow) => percent(1 - pePosition(row.pe_ratio as number));
  const shown = picks.map((pick) => capped(pick) && pick.pe_ratio !== null);
  const marked = [...new Set(picks.filter((_, index) => shown[index]).map((pick) => pick.symbol))];
  const middle = median(plotted.map((row) => row.pe_ratio));
  return (
    <section aria-labelledby="map-heading">
      <h3 id="map-heading">Market map</h3>
      {plotted.length === 0 ? <p>No stock here has both a market cap and a P/E ratio.</p> : <>
        <p className="chart-note">
          Across: market cap, {big.format(low)} to {big.format(high)}, each step a multiple. Up: P/E ratio, 0 to {PE_TOP};
          values outside sit on the edge. Line: middle P/E {ratio.format(middle as number)}.
        </p>
        <div className="market-map">
          <svg width="100%" height="100%" role="img"
            aria-label={`Market cap and P/E ratio of ${plotted.length} stocks, ${marked.length ? `with ${marked.join(" and ")} marked` : "with neither pick marked"}. The values are listed below.`}>
            <line x1="0" x2="100%" y1={percent(1 - pePosition(middle as number))} y2={percent(1 - pePosition(middle as number))} />
            {plotted.map((row) => <circle className="dot" key={row.symbol} cx={x(row)} cy={y(row)} r="2.5" />)}
            {picks.map((pick, index) => shown[index] && <Mark key={index} second={index === 1} x={x(pick)} y={y(pick)} />)}
          </svg>
        </div>
      </>}
      {picks.map((pick, index) => !shown[index] && (
        <p key={index}>{pick.symbol} is not on the map: it has no market cap or P/E ratio.</p>
      ))}
    </section>
  );
}

function Histogram({ rows, picks }: { rows: readonly ScreenerRow[]; picks: readonly ScreenerRow[] }) {
  const counts = Array.from({ length: PE_BINS }, () => 0);
  for (const row of rows) if (row.pe_ratio !== null) counts[peBin(row.pe_ratio)] += 1;
  const most = Math.max(1, ...counts);
  const width = PE_TOP / PE_BINS;
  return (
    <section aria-labelledby="spread-heading">
      <h3 id="spread-heading">P/E ratio across {counts.reduce((sum, count) => sum + count, 0)} stocks</h3>
      <ol className="histogram">
        {counts.map((count, bin) => {
          const here = picks.filter((pick) => pick.pe_ratio !== null && peBin(pick.pe_ratio) === bin);
          const range = bin === 0 ? `under ${width}` : bin === PE_BINS - 1 ? `${bin * width} up` : `${bin * width} to ${(bin + 1) * width}`;
          const second = here.length > 0 && here[0] === picks[1] && picks[0] !== picks[1];
          return (
            <li key={bin}>
              <span className="visually-hidden">
                P/E {range}: {count} stocks{here.length > 0 && `, including ${[...new Set(here.map((pick) => pick.symbol))].join(" and ")}`}
              </span>
              <span aria-hidden="true" className="histogram-marks">
                {here.includes(picks[0]) && <Key second={false} />}
                {here.includes(picks[1]) && picks[0] !== picks[1] && <Key second />}
              </span>
              <span aria-hidden="true" className={`bar${here.length ? (second ? " bar-b" : " bar-a") : ""}`}
                style={{ blockSize: `${(count / most) * 6}rem` }} />
              <span aria-hidden="true" className="histogram-label">{bin === 0 ? `<${width}` : bin * width}{bin === PE_BINS - 1 && "+"}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function Bar({ label, value, scale, text, kind }: {
  label: string; value: number | null; scale: readonly (number | null)[]; text: string; kind: string;
}) {
  const { start, width } = barSpan(value, scale);
  return (
    <div className="sector-bar">
      <dt>{label}</dt>
      <dd>
        <span aria-hidden="true" className="bar-track">
          <span className={`bar ${kind}`} style={{ marginInlineStart: percent(start), inlineSize: percent(width) }} />
        </span>
        <span>{value === null ? "Unavailable" : text}</span>
      </dd>
    </div>
  );
}

function SectorCard({ rows, pick, second }: { rows: readonly ScreenerRow[]; pick: ScreenerRow; second: boolean }) {
  const peers = rows.filter((row) => row.sector === pick.sector);
  const metrics = [
    { title: "P/E ratio", key: "pe_ratio", format: ratio },
    { title: "Market cap", key: "market_cap", format: big },
  ] as const;
  return (
    <div className="sector-card">
      <h4><Key second={second} /> {pick.symbol} against {pick.sector} ({peers.length} {peers.length === 1 ? "stock" : "stocks"})</h4>
      {metrics.map(({ title, key, format }) => {
        const value = pick[key];
        const middle = median(peers.map((row) => row[key]));
        const scale = [value, middle];
        return (
          <div key={key}>
          <p className="metric">{title}</p>
          <dl>
            <Bar label={pick.symbol} value={value} scale={scale} text={value === null ? "" : format.format(value)}
              kind={second ? "bar-b" : "bar-a"} />
            <Bar label="Sector middle" value={middle} scale={scale} text={middle === null ? "" : format.format(middle)} kind="" />
          </dl>
          </div>
        );
      })}
    </div>
  );
}

/** Two picked stocks against the whole list and their sectors. */
export default function Compare({ rows, picks, onPick }: {
  rows: readonly ScreenerRow[];
  picks: Picks;
  onPick: (picks: Picks) => void;
}) {
  if (rows.length === 0) return <p role="status">No stocks to compare yet.</p>;
  const sorted = [...rows].sort((a, b) => (a.symbol < b.symbol ? -1 : 1));
  // A pick that is empty or has left the list falls back to the top of the list.
  const chosen = picks.map((symbol, index) =>
    sorted.find((row) => row.symbol === symbol) ?? sorted[Math.min(index, sorted.length - 1)]);
  return (
    <div className="compare">
      <div className="compare-picks">
        {chosen.map((pick, index) => (
          <div key={index}>
            <label htmlFor={`compare-${index}`}>{index ? "Second stock" : "First stock"}</label>
            <select id={`compare-${index}`} value={pick.symbol}
              onChange={(event) => onPick(index
                ? [chosen[0].symbol, event.target.value]
                : [event.target.value, chosen[1].symbol])}>
              {sorted.map((row) => <option key={row.symbol} value={row.symbol}>{row.symbol} {row.name}</option>)}
            </select>
          </div>
        ))}
      </div>
      <ul className="compare-legend">
        {chosen.map((pick, index) => (
          <li key={index}>
            <Key second={index === 1} /> <b>{pick.symbol}</b> {pick.price === null ? "No price" : usd.format(pick.price)}{barNote(pick)},
            {" "}market cap {pick.market_cap === null ? "unavailable" : big.format(pick.market_cap)},
            {" "}P/E {pick.pe_ratio === null ? "unavailable" : ratio.format(pick.pe_ratio)}
          </li>
        ))}
      </ul>
      <MarketMap rows={rows} picks={chosen} />
      <Histogram rows={rows} picks={chosen} />
      <section aria-labelledby="sector-heading">
        <h3 id="sector-heading">Against their sectors</h3>
        <div className="sector-cards">
          {chosen.map((pick, index) => <SectorCard key={index} rows={rows} pick={pick} second={index === 1} />)}
        </div>
      </section>
    </div>
  );
}
