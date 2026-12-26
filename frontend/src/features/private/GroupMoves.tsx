import { groupLabel } from "../screener/useWatchlist";
import type { Groups } from "../screener/watchlist";
import { groupMoves } from "./groupAverage";
import { formatDay, formatTime } from "./market";
import type { SectorMoves } from "./sectors";
import "./groupMoves.css";

const percent = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero",
});

/** The sign carries the direction; colour only repeats it, and follows the shown figure. */
function Move({ value }: { value: number | undefined }) {
  if (value === undefined) return "—";
  const shown = Math.round(value * 100);
  return <span className={shown > 0 ? "gain" : shown < 0 ? "loss" : undefined}>{percent.format(value)}%</span>;
}

export default function GroupMoves({ symbols, groups, moves, cutoff }: {
  /** The watched tickers the page can show. */
  symbols: readonly string[];
  groups: Groups;
  moves: SectorMoves;
  cutoff: string;
}) {
  const found = groupMoves(symbols, groups, moves.changes);
  if (found.length === 0) return null;
  const names = found.flatMap(({ group }) => group || []);
  return (
    <section className="group-moves" aria-labelledby="group-moves-note">
      <p id="group-moves-note" className="heat-note">
        How your groups are doing since the last close, {formatDay(moves.close.session_date)}{" "}
        {formatTime(moves.close.cutoff)}, as of {formatTime(cutoff)}. A group is the average of its stocks; the S&P
        500 figure is its median stock, not the index.
      </p>
      <table aria-labelledby="group-moves-note">
        <thead>
          <tr><th scope="col">Group</th><th scope="col">Move</th><th scope="col">Stocks compared</th></tr>
        </thead>
        <tbody>
          {found.map(({ group, change, compared, total }) => (
            <tr key={group}>
              <th scope="row">{group ? groupLabel(group, names) : "No group"}</th>
              <td><Move value={change} /></td>
              <td>{compared} of {total}</td>
            </tr>
          ))}
          <tr>
            <th scope="row">S&P 500</th>
            <td><Move value={moves.market} /></td>
            <td>{moves.market === undefined ? "Too few" : moves.changes.size}</td>
          </tr>
        </tbody>
      </table>
    </section>
  );
}
