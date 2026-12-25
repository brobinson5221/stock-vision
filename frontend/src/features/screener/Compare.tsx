import type { ReactNode } from "react";
import { barSpan, capPosition, median, PE_BINS, PE_TOP, peBin, pePosition, percentBelow, rank, usablePe } from "./compareMath";
import type { ScreenerRow } from "./browse";
import { barNote, compactUsd as big } from "./StockTable";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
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
            {picks.map((pick, index) => {
              if (!shown[index]) return null;
              // Written toward the middle so it stays inside; the second sits below in case both share a spot.
              const right = capPosition(pick.market_cap as number, low, high) > 0.5;
              return (
                <text key={index} className="pick-name" x={x(pick)} y={y(pick)} dx={right ? -12 : 12}
                  dy={index ? 16 : -8} textAnchor={right ? "end" : "start"}>
                  {pick.symbol}
                </text>
              );
            })}
          </svg>
          <div aria-hidden="true" className="map-up">
            {[PE_TOP, PE_TOP / 2, 0].map((tick) => <span key={tick}>{tick}</span>)}
          </div>
          <div aria-hidden="true" className="map-across">
            <span>{big.format(low)}</span><span>{big.format(Math.sqrt(low * high))}</span><span>{big.format(high)}</span>
          </div>
        </div>
      </>}
      {picks.map((pick, index) => !shown[index] && (
        <p key={index}>{pick.symbol} is not on the map: it has no market cap or P/E ratio.</p>
      ))}
    </section>
  );
}

const times = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });

/** The size and P/E gaps between the two picks in words. Facts only: it never says which is better. */
function gaps([a, b]: readonly ScreenerRow[]): string[] {
  if (a.symbol === b.symbol) return [];
  const lines: string[] = [];
  if (capped(a) && capped(b)) {
    const [large, small] = (a.market_cap as number) >= (b.market_cap as number) ? [a, b] : [b, a];
    const by = (large.market_cap as number) / (small.market_cap as number);
    lines.push(by < 1.05 ? `${a.symbol} and ${b.symbol} are about the same size by market cap.`
      : `${large.symbol} is ${times.format(by)} times the size of ${small.symbol} by market cap.`);
  }
  if (a.pe_ratio !== null && b.pe_ratio !== null) {
    const [high, low] = a.pe_ratio >= b.pe_ratio ? [a, b] : [b, a];
    lines.push(a.pe_ratio === b.pe_ratio ? "Both have the same P/E ratio."
      : `${high.symbol} has the higher P/E ratio: ${ratio.format(high.pe_ratio as number)} against ${ratio.format(low.pe_ratio as number)}.`);
  }
  return lines;
}

function Facts({ rows, picks }: { rows: readonly ScreenerRow[]; picks: readonly ScreenerRow[] }) {
  const size = (pick: ScreenerRow, among: readonly ScreenerRow[]) => {
    if (pick.market_cap === null) return "Unavailable";
    const { place, of } = rank(pick.market_cap, among.map((row) => row.market_cap));
    return `#${place} of ${of}`;
  };
  const above = (pick: ScreenerRow, among: readonly ScreenerRow[]) => {
    if (pick.pe_ratio === null) return "Unavailable";
    const values = among.map((row) => row.pe_ratio);
    const { of } = rank(pick.pe_ratio, values);
    return of < 2 ? "No others to compare" : `${percentBelow(pick.pe_ratio, values)}% of ${of}`;
  };
  const peers = (pick: ScreenerRow) => rows.filter((row) => row.sector === pick.sector);
  const facts: [string, (pick: ScreenerRow) => string][] = [
    ["Company", (pick) => pick.name],
    ["Sector", (pick) => pick.sector],
    ["Price", (pick) => (pick.price === null ? "No price" : usd.format(pick.price) + barNote(pick))],
    ["Market cap", (pick) => (pick.market_cap === null ? "Unavailable" : big.format(pick.market_cap))],
    ["Size rank, all stocks", (pick) => size(pick, rows)],
    ["Size rank, its sector", (pick) => size(pick, peers(pick))],
    ["P/E ratio", (pick) => (pick.pe_ratio === null ? "Unavailable" : ratio.format(pick.pe_ratio))],
    ["P/E higher than, all stocks", (pick) => above(pick, rows)],
    ["P/E higher than, its sector", (pick) => above(pick, peers(pick))],
  ];
  return (
    <>
      {gaps(picks).map((line) => <p key={line} className="compare-gap">{line}</p>)}
      <table className="compare-facts">
        <caption className="visually-hidden">The two picks side by side</caption>
        <thead>
          <tr>
            <td />
            {picks.map((pick, index) => <th key={index} scope="col"><Key second={index === 1} /> {pick.symbol}</th>)}
          </tr>
        </thead>
        <tbody>
          {facts.map(([label, value]) => (
            <tr key={label}>
              <th scope="row">{label}</th>
              {picks.map((pick, index) => <td key={index}>{value(pick)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </>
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
              <span aria-hidden="true" className="histogram-count">{count > 0 && count}</span>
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

/** Two picked stocks, with an optional chart under them, against the whole list and their sectors. */
export default function Compare({ rows, picks, onPick, chart }: {
  rows: readonly ScreenerRow[];
  picks: Picks;
  onPick: (picks: Picks) => void;
  chart?: (symbols: string[]) => ReactNode;
}) {
  if (rows.length === 0) return <p role="status">No stocks to compare yet.</p>;
  const compared = rows.map((row) => ({ ...row, pe_ratio: usablePe(row.pe_ratio) }));
  const sorted = [...compared].sort((a, b) => (a.symbol < b.symbol ? -1 : 1));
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
      <Facts rows={compared} picks={chosen} />
      {chart?.(chosen.map((pick) => pick.symbol))}
      <MarketMap rows={compared} picks={chosen} />
      <Histogram rows={compared} picks={chosen} />
      <section aria-labelledby="sector-heading">
        <h3 id="sector-heading">Against their sectors</h3>
        <div className="sector-cards">
          {chosen.map((pick, index) => <SectorCard key={index} rows={compared} pick={pick} second={index === 1} />)}
        </div>
      </section>
    </div>
  );
}
