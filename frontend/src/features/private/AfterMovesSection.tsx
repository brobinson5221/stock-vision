// The stock page's "After similar moves" section; its rules are in afterMoves.ts.
import { afterMoves, ENOUGH } from "./afterMoves.ts";
import type { Day } from "./backtest";
import { formatDay } from "./market.ts";
import { Moved } from "./Moved";
import type { Splits } from "./splits";

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

export default function AfterMovesSection({ symbol, days, splits, now, shown }: {
  symbol: string;
  days: readonly Day[];
  splits: Splits | null | undefined;
  now: number;
  shown: string | undefined;
}) {
  const result = afterMoves(symbol, days, splits, now, shown);
  return (
    <section className="stock-chart" aria-label="After similar moves">
      <h4>After similar moves</h4>
      {"reason" in result ? <p>{result.reason}</p> : <>
        <p>
          Latest daily change, {formatDay(result.day)}: <Moved percent={result.move} />. A similar day {result.move > 0
            ? "rose" : "fell"} between {result.low}% and {result.high}%. Found {plural(result.cases, "earlier case")} in{" "}
          {plural(result.looked, "earlier daily change")} since {formatDay(result.from)}.
        </p>
        {result.cases > 0 && (
          <ul className="mark-list">
            {result.after.map(({ sessions, count, rose, fell, summary }) => (
              <li key={sessions}>
                <strong>{plural(sessions, "session")} later:</strong> {plural(count, "case")}
                {summary ? <>
                  , {rose} rose, {fell} fell. Middle change <Moved percent={summary.middle} />, from{" "}
                  <Moved percent={summary.worst} /> to <Moved percent={summary.best} />.
                </> : `, too few to summarize (at least ${ENOUGH} needed).`}
              </li>
            ))}
          </ul>
        )}
        <p>
          This is what happened before, not a forecast, and a few cases say very little. Each day is compared using its
          last collected price, with stock splits adjusted.
        </p>
      </>}
    </section>
  );
}
