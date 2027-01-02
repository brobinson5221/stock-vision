// Replaces the main table with pairs that usually move together but have not lately.
import { useMemo } from "react";
import type { ScreenerRow } from "../screener/browse";
import { percent, tone } from "../screener/format";
import { MIN_MOVES } from "./alike.ts";
import ClosesUnavailable from "./ClosesUnavailable";
import { ALIKE, findDrifted, MIN_GAP, RECENT, TIMES } from "./drift.ts";
import { formatDay, INTERVAL } from "./market.ts";
import { splitsAreOld, type Splits } from "./splits.ts";
import { useViewCloses } from "./useCloses";

export default function DriftPanel({ rows, cutoff, splits, now }: {
  rows: readonly ScreenerRow[];
  /** A new sweep fetches the closes again. */
  cutoff: string | undefined;
  /** Undefined while loading or with none stored, null when unreadable. */
  splits: Splits | null | undefined;
  now: number;
}) {
  const { days, retry } = useViewCloses(cutoff);
  const names = useMemo(() => new Map(rows.map((row) => [row.symbol, row.name])), [rows]);
  // Sessions close on these boundaries, so the list is worked out again only when one can have closed.
  const slot = Math.floor(now / INTERVAL) * INTERVAL;
  // An unadjusted split would look like a drift, so nothing is listed without a current list.
  const unchecked = !splits ? "isn’t available" : splitsAreOld(splits, now) ? "is out of date" : null;
  const found = useMemo(() => !days || unchecked ? null : findDrifted(days, splits, new Set(names.keys()), slot),
    [days, splits, names, slot, unchecked]);

  if (days === undefined) return <p role="status">Loading stored prices…</p>;
  if (days === null) return <ClosesUnavailable retry={retry} />;
  if (!found) return <p role="status">The stock split list {unchecked}, so pairs can’t be checked.</p>;
  if ("reason" in found) return <p role="status">{found.reason}</p>;
  return (
    <>
      <p>
        Pairs that usually moved together but differed over the last {RECENT} stored sessions, from the{" "}
        {formatDay(found.from)} close to the {formatDay(found.to)} close. “Usually” is the daily moves before that, at least {MIN_MOVES} of them with a likeness
        of {ALIKE} or more out of 1, each measured against the middle stock that day. The usual gap is how far the first
        stock typically led (or, below zero, trailed) the second over {RECENT} sessions, and the usual swing is how much
        that varies. A pair is listed when the two changes are {MIN_GAP * 100} points or more apart, and that gap is
        beyond the usual one by {MIN_GAP * 100} points or more and at least {TIMES} times the usual swing. Each stock
        appears once, and the ten most unusual pairs are shown. With this few days and this many stocks, some match by chance, and a gap may never close. It is
        not a forecast.
      </p>
      {found.pairs.length === 0
        ? <p role="status">No pair that usually moves together has drifted that far apart.</p>
        : <div className="table-scroll" tabIndex={0} role="region" aria-labelledby="drift-title">
          <table aria-labelledby="drift-title">
            <caption id="drift-title">Drifted pairs</caption>
            <thead>
              <tr>
                <th scope="col">Did better</th>
                <th scope="col" className="numeric">Change</th>
                <th scope="col">Did worse</th>
                <th scope="col" className="numeric">Change</th>
                <th scope="col" className="numeric">Gap (points)</th>
                <th scope="col" className="numeric">Usual gap (points)</th>
                <th scope="col" className="numeric">Usual swing (points)</th>
                <th scope="col" className="numeric">Likeness before</th>
              </tr>
            </thead>
            <tbody>
              {found.pairs.map(({ first, second, firstChange, secondChange, usualGap, swing, likeness }) => (
                <tr key={first}>
                  <th scope="row">{first} <span>{names.get(first)}</span></th>
                  <td className={`numeric ${tone(firstChange)}`}>{percent.format(firstChange)}</td>
                  <td>{second} <span>{names.get(second)}</span></td>
                  <td className={`numeric ${tone(secondChange)}`}>{percent.format(secondChange)}</td>
                  <td className="numeric">{((firstChange - secondChange) * 100).toFixed(2)}</td>
                  <td className="numeric">{(usualGap * 100).toFixed(2)}</td>
                  <td className="numeric">{(swing * 100).toFixed(2)}</td>
                  <td className="numeric">{likeness.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>}
    </>
  );
}
