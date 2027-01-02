// The stock page's "Weekday patterns" section; its rules are in weekdays.ts.
import type { Day } from "./backtest";
import { formatDay } from "./market.ts";
import { Moved } from "./Moved";
import type { Splits } from "./splits";
import { RARE, weekdayPatterns } from "./weekdays.ts";

export default function WeekdayPatterns({ symbol, days, splits, now }: {
  symbol: string;
  days: readonly Day[];
  splits: Splits | null | undefined;
  now: number;
}) {
  const result = weekdayPatterns(symbol, days, splits, now);
  return (
    <section className="stock-chart" aria-label="Weekday patterns">
      <h4>Weekday patterns</h4>
      {"reason" in result ? <p>{result.reason}</p> : <>
        <Verdict chance={result.chance} />
        <table>
          <thead>
            <tr>
              <th scope="col">Day</th><th scope="col">Days</th><th scope="col">Rose</th><th scope="col">Average</th>
            </tr>
          </thead>
          <tbody>
            {result.days.map(({ name, count, rose, average }) => (
              <tr key={name}>
                <th scope="row">{name}</th><td>{count}</td><td>{rose}</td><td><Moved percent={average} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        <p>
          {formatDay(result.from)} to {formatDay(result.to)}. Each change runs from the previous session's last
          collected price to that day's, so Monday includes the weekend. Stock splits are adjusted and dividends are
          not counted. This is what happened before, not a forecast.
        </p>
      </>}
    </section>
  );
}

function Verdict({ chance }: { chance: number }) {
  const times = Math.round(chance * 100);
  const often = times < 1 ? "less than 1 time in 100" : `about ${times} ${times === 1 ? "time" : "times"} in 100`;
  return chance < RARE ? (
    <p>
      <strong>The weekdays differ more than chance usually makes them:</strong> chance alone does this {often}. With
      hundreds of stocks to look at, many pass by luck, so it can still be chance.
    </p>
  ) : (
    <p>
      <strong>Likely just chance.</strong> Chance alone makes differences like these {often}, so don't read a pattern
      into them.
    </p>
  );
}
