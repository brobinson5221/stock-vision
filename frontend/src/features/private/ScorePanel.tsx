import "./score.css";
import type { ScreenerRow } from "../screener/browse";
import { barNote, compactUsd } from "../screener/StockTable";
import { useStored } from "../screener/useStored";
import type { Baselines } from "./changes";
import type { PrivateSnapshot } from "./data";
import { cleanChoices, FACTORS, movesSinceClose, rank, SCORE_KEY, type Factor } from "./score";

const ratio = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const percent = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero",
});
const WEIGHTS = ["Off", "A little", "Some", "A lot"];
const TEXT: Record<Factor, { name: string; higher: string; lower: string; show: (value: number) => string }> = {
  move: { name: "Price move", higher: "Bigger rise", lower: "Bigger fall", show: (value) => `${percent.format(value)}%` },
  pe: { name: "P/E", higher: "Higher P/E", lower: "Lower P/E", show: (value) => ratio.format(value) },
  size: { name: "Company size", higher: "Larger company", lower: "Smaller company", show: (value) => compactUsd.format(value) },
};

/** Replaces the main table with stocks ranked by the owner's own weights. */
export default function ScorePanel({ rows, baselines, snapshot, fundamentalsLoaded }: {
  rows: readonly ScreenerRow[];
  baselines: Baselines | null | undefined;
  snapshot: PrivateSnapshot | null;
  fundamentalsLoaded: boolean;
}) {
  const [choices, update, saveFailed] = useStored(SCORE_KEY, cleanChoices);
  const { moves, reason } = movesSinceClose(rows, baselines, snapshot);
  const used = FACTORS.filter((factor) => choices[factor].weight > 0);
  const total = used.reduce((sum, factor) => sum + choices[factor].weight, 0);
  // Ranking without a factor that was asked for would mislead, so say what is missing instead.
  const blocked = used.includes("move") && reason ? `${reason} Set Price move to Off to rank without it.`
    : (used.includes("pe") || used.includes("size")) && !fundamentalsLoaded
    ? "Market cap and P/E are not available. Set P/E and Company size to Off to rank without them."
    : "";
  const { ranked, left } = rank(rows, moves, choices);

  return (
    <>
      <p>
        Your own ranking, not advice. Each stock gets 0 to 100 points on each thing you turn on, by its place among
        the ranked stocks, and its score is the average weighted by how much each matters to you. Price move is since
        the previous session’s last collected price.
      </p>
      <div className="score-choices">
        {FACTORS.map((factor) => {
          const { weight, higher } = choices[factor];
          const text = TEXT[factor];
          return (
            <fieldset key={factor}>
              <legend>{text.name}{weight > 0 && ` (${Math.round((weight / total) * 100)}% of score)`}</legend>
              <label>
                How much it matters{" "}
                <select value={weight} onChange={(event) => update((current) => ({
                  ...current, [factor]: { ...current[factor], weight: Number(event.target.value) },
                }))}>
                  {WEIGHTS.map((label, value) => <option key={label} value={value}>{label}</option>)}
                </select>
              </label>
              <label>
                Scores higher{" "}
                <select value={String(higher)} onChange={(event) => update((current) => ({
                  ...current, [factor]: { ...current[factor], higher: event.target.value === "true" },
                }))}>
                  <option value="true">{text.higher}</option>
                  <option value="false">{text.lower}</option>
                </select>
              </label>
            </fieldset>
          );
        })}
      </div>
      {saveFailed && <p role="alert">This browser wouldn't save your score choices.</p>}
      {used.length === 0 ? <p role="status">Turn on at least one thing to rank the stocks.</p>
        : blocked ? <p role="status">{blocked}</p>
        : <>
          <p role="status">
            Ranked {ranked.length} of {rows.length} stocks.{left.length > 0 && ` ${left.length} not ranked.`}
          </p>
          {left.length > 0 && (
            <details className="score-left">
              <summary>Not ranked ({left.length})</summary>
              <p>
                A stock missing something you turned on is left out, not scored as best or worst. A negative P/E means
                a loss, so it is not counted as a low P/E. Turn P/E off to rank these too.
              </p>
              <ul>
                {left.map(({ row, why }) => <li key={row.symbol}><b>{row.symbol}</b>: {why.join(", ")}</li>)}
              </ul>
            </details>
          )}
          {ranked.length > 0 && (
            <div className="table-scroll" tabIndex={0} role="region" aria-labelledby="score-heading">
              <table aria-labelledby="score-heading" className="score-table">
                <caption id="score-heading">Stocks by your score, with points for each part</caption>
                <thead>
                  <tr>
                    <th scope="col" className="numeric">Rank</th>
                    <th scope="col">Symbol</th>
                    <th scope="col" className="numeric">Score</th>
                    {used.map((factor) => <th key={factor} scope="col" className="numeric">{TEXT[factor].name}</th>)}
                    <th scope="col">Company</th>
                  </tr>
                </thead>
                <tbody>
                  {ranked.map(({ row, score, parts }, index) => (
                    <tr key={row.symbol}>
                      <td className="numeric">{index + 1}</td>
                      <th scope="row">{row.symbol}</th>
                      <td className="numeric"><b>{Math.round(score)}</b></td>
                      {used.map((factor) => (
                        <td key={factor} className="numeric">
                          {TEXT[factor].show(parts[factor]!.value)}
                          <span className="bar-time">{Math.round(parts[factor]!.points)} points</span>
                        </td>
                      ))}
                      <td>
                        {row.name}
                        {row.older_bar && <span className="bar-time older-bar">{barNote(row)}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>}
    </>
  );
}
