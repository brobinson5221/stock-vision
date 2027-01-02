// The stored sessions of one stock, with marks for the owner's notes.
import type { ScreenerRow } from "../screener/browse";
import type { JournalEntry } from "../screener/journal";
import { useStored } from "../screener/useStored";
import { cleanNoteDays, cleanNotes, NOTE_DAYS_KEY, NOTES_KEY } from "../screener/watchlist";
import { usd } from "../screener/format";
import AfterMovesSection from "./AfterMovesSection";
import AlikeStocks from "./AlikeStocks";
import { marksFor, sessionAt } from "./chartMarks.ts";
import { change, line } from "./history.ts";
import { formatDay } from "./market.ts";
import { Moved } from "./Moved";
import type { Splits } from "./splits";
import { useCloses } from "./useCloses";
import WeekdayPatterns from "./WeekdayPatterns";

const WIDTH = 600;
const HEIGHT = 160;
const SIGN = "●";

export default function StockHistory({ symbol, cutoff, journal, rows, splits, now }: {
  symbol: string;
  rows: readonly ScreenerRow[];
  /** Null or undefined when the split list could not be read or was never loaded. */
  splits: Splits | null | undefined;
  now: number;
  /** The sweep of the prices on screen; a new one reads the closes again. */
  cutoff: string | undefined;
  journal: readonly JournalEntry[];
}) {
  const days = useCloses(cutoff);
  const [notes] = useStored(NOTES_KEY, cleanNotes);
  const [noteDays] = useStored(NOTE_DAYS_KEY, cleanNoteDays);
  const points = (days ?? []).flatMap((day) => {
    const close = day.closes.get(symbol);
    return close === undefined ? [] : [{ session: day.session_date, close }];
  });
  const sessions = points.map((point) => point.session);
  const values = points.map((point) => point.close);
  const drawn = values.length > 1 ? line(values, [], WIDTH, HEIGHT) : undefined;
  const moved = change(values) ?? 0;
  const marks = marksFor({ symbol, journal, notes, noteDays });
  const at = drawn?.points.split(" ").map((point) => point.split(",").map(Number)) ?? [];
  // One sign per charted session, however many notes share it.
  const signs = new Set((drawn ? marks : []).map(({ day }) => sessionAt(sessions, day)).filter((index) => index >= 0));
  return (<>
    <section className="stock-chart" aria-label="Daily history">
      <h4>Daily history{drawn && <> <Moved percent={moved} /></>}</h4>
      {days === undefined ? <p role="status">Loading daily prices…</p>
        : days === null ? <p>Daily prices are unavailable right now.</p>
        : drawn ? <>
          <div className="mark-plot">
            <svg className={moved > 0 ? "gain" : moved < 0 ? "loss" : ""} viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
              preserveAspectRatio="none" role="img"
              aria-label={`${symbol} price over ${sessions.length} stored sessions. Any notes are listed below.`}>
              <line className="first" x1="0" x2={WIDTH} y1={drawn.first} y2={drawn.first} />
              <polyline points={drawn.points} />
            </svg>
            {[...signs].map((index) => (
              <span key={index} className="mark" aria-hidden="true"
                style={{ left: `${(at[index][0] / WIDTH) * 100}%`, top: `${(at[index][1] / HEIGHT) * 100}%` }}>
                {SIGN}
              </span>
            ))}
          </div>
          <p>
            {sessions.length} sessions, {formatDay(sessions[0])} to {formatDay(sessions[sessions.length - 1])}. Each
            point is that session's last collected price. Low {usd.format(Math.min(...values))} · High{" "}
            {usd.format(Math.max(...values))}
          </p>
        </> : <p>Not enough daily prices to draw a line yet.</p>}
      {marks.length === 0 ? <p>No dated notes for this stock yet.</p> : (
        <ul className="mark-list" aria-label={`Notes for ${symbol}`}>
          {marks.map(({ day, text }, index) => (
            <li key={index}>
              <span aria-hidden="true">{SIGN} </span>
              {formatDay(day)}: {text}
              {drawn && sessionAt(sessions, day) < 0 && " (before the chart starts)"}
            </li>
          ))}
        </ul>
      )}
    </section>
    {days && <AfterMovesSection symbol={symbol} days={days} splits={splits} now={now} />}
    {days && <WeekdayPatterns symbol={symbol} days={days} splits={splits} now={now} />}
    {days && <AlikeStocks symbol={symbol} rows={rows} days={days} splits={splits} now={now} />}
  </>);
}
