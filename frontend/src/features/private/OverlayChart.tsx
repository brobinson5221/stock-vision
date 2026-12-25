import { useEffect, useState } from "react";
import type { ScreenerRow } from "../screener/browse";
import { readDailyCloses, type Day } from "./backtest";
import { supabase } from "./client";
import { formatDay } from "./market";
import { overlay, type Overlay } from "./overlay";
import "./overlay.css";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const percent = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: "exceptZero",
});

// Each line has its own dash pattern and marker shape, so colour is never the only difference.
const STYLES = [
  { dash: "none", shape: "M-4 0a4 4 0 1 0 8 0a4 4 0 1 0-8 0" },
  { dash: "9 4", shape: "M-4-4h8v8h-8z" },
  { dash: "2 3", shape: "M0-5L5 4H-5z" },
  { dash: "9 3 2 3", shape: "M0-5L5 0L0 5L-5 0z" },
  { dash: "16 5", shape: "M-4-4L4 4M4-4L-4 4" },
];

function Key({ index }: { index: number }) {
  return (
    <svg width="34" height="12" aria-hidden="true" className={`series-${index}`}>
      <line x1="0" x2="34" y1="6" y2="6" strokeDasharray={STYLES[index].dash} />
      <path d={STYLES[index].shape} transform="translate(17 6)" />
    </svg>
  );
}

function Chart({ sessions, lines }: Overlay) {
  const values = [0, ...lines.flatMap((line) => line.changes.filter((value) => value !== null))];
  const low = Math.min(...values);
  const high = Math.max(...values);
  const x = (at: number) => (at / (sessions.length - 1)) * 100;
  const y = (value: number) => (high === low ? 50 : ((high - value) / (high - low)) * 100);
  // Markers every few sessions, offset per line so that lines on top of each other still show each shape.
  const step = Math.max(1, Math.ceil(sessions.length / 6));
  return (
    <div className="overlay-chart">
      <div aria-hidden="true" className="overlay-up">
        <span>{percent.format(high)}%</span><span>{percent.format(low)}%</span>
      </div>
      <svg width="100%" height="100%" role="img"
        aria-label={`Price change of ${lines.map((line) => line.symbol).join(", ")} over ${sessions.length} stored sessions. The changes are listed below.`}>
        <line className="zero" x1="0" x2="100%" y1={`${y(0)}%`} y2={`${y(0)}%`} />
        {lines.map((line, index) => (
          <g key={line.symbol} className={`series-${index}`}>
            <svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
              <polyline strokeDasharray={STYLES[index].dash} vectorEffect="non-scaling-stroke"
                points={line.changes.flatMap((value, at) => (value === null ? [] : [`${x(at)},${y(value)}`])).join(" ")} />
            </svg>
            {line.changes.map((value, at) => value !== null &&
              (at === sessions.length - 1 || (at > 0 && at % step === index % step)) && (
                <svg key={at} x={`${x(at)}%`} y={`${y(value)}%`}><path d={STYLES[index].shape} /></svg>
              ))}
          </g>
        ))}
      </svg>
      <div aria-hidden="true" className="overlay-across">
        <span>{formatDay(sessions[0])}</span><span>{formatDay(sessions[sessions.length - 1])}</span>
      </div>
    </div>
  );
}

/** The two compared stocks, and up to three more, from the same starting session. */
export default function OverlayChart({ rows, first, extras, onExtras, cutoff }: {
  rows: readonly ScreenerRow[];
  /** The compare view's two picks. */
  first: readonly string[];
  extras: readonly string[];
  onExtras: (extras: string[]) => void;
  cutoff: string | undefined;
}) {
  const [days, setDays] = useState<Day[] | null>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    supabase.from("private_daily_closes").select("session_date, cutoff, closes").then(
      (result) => {
        if (current) setDays(result.error ? null : readDailyCloses(result.data));
      },
      () => {
        if (current) setDays(null);
      },
    );
    return () => {
      current = false;
    };
  }, [cutoff, attempt]);

  const sorted = [...rows].map((row) => row.symbol).sort();
  const more = [0, 1, 2].map((index) => (sorted.includes(extras[index]) ? extras[index] : ""));
  const found = days ? overlay(days, [...first, ...more.filter(Boolean)]) : undefined;
  return (
    <section aria-labelledby="overlay-heading">
      <h3 id="overlay-heading">Price change from the same start</h3>
      <div className="compare-picks">
        {["Third stock", "Fourth stock", "Fifth stock"].map((label, index) => (
          <div key={label}>
            <label htmlFor={`overlay-${index}`}>{label}</label>
            <select id={`overlay-${index}`} value={more[index]}
              onChange={(event) => onExtras(more.map((symbol, at) => (at === index ? event.target.value : symbol)))}>
              <option value="">None</option>
              {sorted.map((symbol) => <option key={symbol}>{symbol}</option>)}
            </select>
          </div>
        ))}
      </div>
      {days === undefined && <p role="status">Loading stored prices…</p>}
      {days === null && <>
        <p role="status">Stored daily prices are unavailable right now.</p>
        <button type="button" onClick={() => {
          setDays(undefined);
          setAttempt(attempt + 1);
        }}>Try again</button>
      </>}
      {found && ("reason" in found ? <p role="status">{found.reason}</p> : <>
        <p className="chart-note">
          One price a session, the last one collected, not the official close. Every line starts at 0% on{" "}
          {formatDay(found.sessions[0])}. A stock split shows as a false jump.
        </p>
        <Chart {...found} />
        <table className="compare-facts">
          <caption className="visually-hidden">Change of each stock on the chart</caption>
          <thead>
            <tr><th scope="col">Stock</th><th scope="col">Change</th><th scope="col">From</th><th scope="col">To</th></tr>
          </thead>
          <tbody>
            {found.lines.map((line, index) => {
              const at = line.changes.reduce<number>((last, value, here) => (value === null ? last : here), 0);
              return (
                <tr key={line.symbol}>
                  <th scope="row"><Key index={index} /> {line.symbol}</th>
                  <td>{percent.format(line.changes[at]!)}%</td>
                  <td>{usd.format(line.start)}</td>
                  {/* A price from before the last session says which session it is from. */}
                  <td>{usd.format(line.latest)}{at < found.sessions.length - 1 && ` on ${formatDay(found.sessions[at])}`}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {found.missing.map((symbol) => <p key={symbol}>{symbol} is not on the chart: it has no stored price.</p>)}
      </>)}
    </section>
  );
}
