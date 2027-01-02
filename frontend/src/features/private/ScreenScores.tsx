import type { ScreenerRow } from "../screener/browse";
import type { SavedFilter } from "../screener/filters";
import { percent, tone } from "../screener/format";
import type { Day } from "./backtest";
import { formatDay, formatTime } from "./market";
import { screenScores } from "./scoreScreens";
import type { Splits } from "./splits";

const when = (day: Day) => `${formatDay(day.session_date)} ${formatTime(day.cutoff)}`;

/** Every saved filter's past month in one table, above the backtest of one screen. */
export default function ScreenScores({ filters, rows, days, splits, now }: {
  filters: readonly SavedFilter[];
  rows: readonly ScreenerRow[];
  days: readonly Day[];
  splits: Splits | null | undefined;
  now: number;
}) {
  const result = filters.length ? screenScores(filters, rows, days, splits, now) : undefined;
  return (
    <section className="screen-scores" aria-labelledby="screen-scores-heading">
      <h3 id="screen-scores-heading">
        Your saved filters{result && !("reason" in result) &&
          (result.month ? ", past month" : ` since ${formatDay(result.from.session_date)}`)}
      </h3>
      {!result ? <p>No saved filters yet. Save one under “Saved filters” to see here how its stocks did.</p>
        : "reason" in result ? <p role="status">{result.reason}</p> : <>
          <p>
            What each matched on {when(result.from)}, and how those stocks did up to {when(result.to)},{" "}
            {result.sessions} session{result.sessions === 1 ? "" : "s"}.
            {!result.month && " No session from a month ago is stored, so this covers less."}
            {result.market !== null && <>
              {" "}All stocks changed <span className={tone(result.market)}>{percent.format(result.market)}</span>.
            </>}
            {" "}Uses each session’s last collected price, today’s stock list and sectors, and no fees or dividends.
          </p>
          <div className="table-scroll" tabIndex={0} role="region" aria-label="Saved filter scores">
            <table aria-label="Saved filter scores">
              <thead>
                <tr>
                  <th scope="col">Filter</th>
                  {["Stocks", "Average change", "Rose"].map((name) => (
                    <th key={name} scope="col" className="numeric">{name}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {result.scores.map((score) => (
                  <tr key={score.name}>
                    <th scope="row">{score.name}</th>
                    {"reason" in score ? <td colSpan={3}>{score.reason}</td> : <>
                      <td className="numeric">
                        {score.picks}{score.missing > 0 && ` (${score.missing} more had no latest price)`}
                      </td>
                      <td className={`numeric ${tone(score.average)}`}>{percent.format(score.average)}</td>
                      <td className="numeric">{score.rose}</td>
                    </>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>}
    </section>
  );
}
