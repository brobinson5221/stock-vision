import { useState } from "react";
import type { ScreenerRow } from "../screener/browse";
import { barNote, compactUsd } from "../screener/StockTable";
import type { Baselines } from "./changes";
import type { PrivateSnapshot } from "./data";
import { HIGH_YIELD, runScreen, STARTER_SCREENS } from "./screens";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const percent = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero",
});
const ratio = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

/** Replaces the main table with one of the fixed starter screens. */
export default function StarterScreens({ rows, baselines, snapshot, hasFundamentals }: {
  rows: readonly ScreenerRow[];
  baselines: Baselines | null | undefined;
  snapshot: PrivateSnapshot | null;
  hasFundamentals: boolean;
}) {
  const [picked, setPicked] = useState(STARTER_SCREENS[0].id);
  const screen = STARTER_SCREENS.find(({ id }) => id === picked) ?? STARTER_SCREENS[0];
  const result = runScreen(screen, rows, baselines, snapshot, hasFundamentals);
  const matches = "matches" in result ? result.matches : undefined;
  const showYield = screen.sortBy === "dividend_yield";
  return (
    <>
      <div className="screen-picks" role="group" aria-label="Starter screens">
        {STARTER_SCREENS.map(({ id, label }) => (
          <button key={id} type="button" aria-pressed={id === screen.id} onClick={() => setPicked(id)}>{label}</button>
        ))}
      </div>
      <p>
        <strong>Rule:</strong> {screen.rule}
        {screen.today && " Today means since the first collected price, not the official open."}
      </p>
      <p role="status">
        {"reason" in result ? result.reason
          : matches?.length ? `${matches.length} ${matches.length === 1 ? "stock matches" : "stocks match"}.`
          : "No stocks match right now."}
      </p>
      {matches && matches.length > 0 && (
        <div className="table-scroll" tabIndex={0} role="region" aria-label={`${screen.label} results`}>
          <table aria-label={screen.label} className="screen-table">
            <thead>
              <tr>
                <th scope="col">Symbol</th>
                {screen.today && <th scope="col" className="numeric">Change today</th>}
                {showYield && <th scope="col" className="numeric">Dividend yield</th>}
                <th scope="col">Company</th>
                <th scope="col" className="numeric">Price</th>
                <th scope="col" className="numeric">Market cap</th>
                <th scope="col" className="numeric">P/E</th>
              </tr>
            </thead>
            <tbody>
              {matches.map((row) => (
                <tr key={row.symbol}>
                  <th scope="row">{row.symbol}</th>
                  {screen.today && (
                    <td className={`numeric ${(row.change_pct as number) > 0 ? "gain" : "loss"}`}>
                      {percent.format(row.change_pct as number)}%
                    </td>
                  )}
                  {showYield && (
                    <td className="numeric">
                      {ratio.format(row.dividend_yield as number)}%
                      {(row.dividend_yield as number) >= HIGH_YIELD && (
                        <span className="bar-time older-bar">High, may not last</span>
                      )}
                    </td>
                  )}
                  <td>{row.name}</td>
                  <td className="numeric">
                    {row.price === null ? "No price" : usd.format(row.price)}
                    {row.older_bar && <span className="bar-time older-bar">{barNote(row)}</span>}
                  </td>
                  <td className="numeric">{row.market_cap === null ? "–" : compactUsd.format(row.market_cap)}</td>
                  <td className="numeric">{row.pe_ratio === null ? "–" : ratio.format(row.pe_ratio)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
