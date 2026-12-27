import type { ScreenerRow } from "../screener/browse";
import type { Baselines } from "./changes";
import type { PrivateSnapshot } from "./data";
import type { Histories } from "./history";
import { formatDay, formatTime } from "./market";
import { marketPulse } from "./pulse";
import "./pulse.css";

const WIDTH = 600;
const HEIGHT = 60;

export default function MarketPulse({ rows, baselines, snapshot, history }: {
  rows: readonly ScreenerRow[];
  baselines: Baselines | null | undefined;
  snapshot: PrivateSnapshot | null;
  history: Histories | null | undefined;
}) {
  const pulse = marketPulse(rows, baselines, snapshot, history);
  if (!pulse || !snapshot) return null;
  const { close, up, down, flat, sizes, missing, day } = pulse;
  const most = Math.max(...sizes.map(({ count }) => count));
  const points = (values: number[]) => values.map((value, at) =>
    `${2 + ((WIDTH - 4) * at) / (values.length - 1)},${2 + (HEIGHT - 4) * (1 - value / day!.stocks)}`).join(" ");
  return (
    <section className="pulse" aria-labelledby="pulse-note">
      <p id="pulse-note" className="heat-note">
        S&P 500 since the last close, {formatDay(close.session_date)} {formatTime(close.cutoff)}, as of{" "}
        {formatTime(snapshot.cutoff)}.
      </p>
      <p className="pulse-counts">
        <b className="gain">▲ {up} up</b> <b className="loss">▼ {down} down</b>{" "}
        <span>{flat} unchanged</span>{missing > 0 && <span> {missing} not compared</span>}
      </p>
      <details className="panel pulse-sizes">
        <summary>{day ? "Today’s chart and size of moves" : "Size of moves"}</summary>
        <ul>
          {sizes.map(({ label, side, count }) => <li key={label}>
            <span>{label}</span>
            <span aria-hidden="true"><span className={side ?? undefined} style={{ width: `${(100 * count) / most}%` }} /></span>
            <span>{count}</span>
          </li>)}
        </ul>
        {day && <>
          <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" role="img"
            aria-label={`Through the day, stocks up went from ${day.up[0]} to ${day.up.at(-1)} and stocks down from ${day.down[0]} to ${day.down.at(-1)}`}>
            <line x1="0" x2={WIDTH} y1={HEIGHT / 2} y2={HEIGHT / 2} />
            <polyline className="gain" points={points(day.up)} />
            <polyline className="loss" points={points(day.down)} />
          </svg>
          <p className="chart-note">
            Today so far: solid line is stocks up, dashed line is stocks down, middle rule is half. Counts the{" "}
            {day.stocks} stocks priced at every collection.
          </p>
        </>}
      </details>
    </section>
  );
}
