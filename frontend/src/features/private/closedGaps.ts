// Stocks that opened with a gap and have since traded back to the last close.
import type { ScreenerRow } from "../screener/browse";
import type { Baselines } from "./changes";
import type { PrivateSnapshot } from "./data";
import { findGaps, type Gap } from "./gaps.ts";
import { historyProblem, type TodayHistory } from "./today.ts";

export function findClosedGaps(
  rows: readonly ScreenerRow[], history: TodayHistory,
  baselines: Baselines | null | undefined, snapshot: PrivateSnapshot | null,
): { reason: string } | { gapped: number; stocks: Gap[] } {
  const reason = historyProblem(history, snapshot);
  if (reason) return { reason };
  const gaps = findGaps(rows, baselines, snapshot);
  if ("reason" in gaps) return gaps;
  let compared = 0;
  const stocks: Gap[] = [];
  for (const item of [...gaps.up, ...gaps.down]) {
    const today = history!.bySymbol.get(item.symbol)?.today;
    // The last collected price must be the shown one, as in the other "Today" lists.
    if (!today || today[today.length - 1] !== item.now) continue;
    compared += 1;
    const back = item.gap > 0 ? Math.min(...today) <= item.lastClose : Math.max(...today) >= item.lastClose;
    if (back) stocks.push(item);
  }
  const gapped = gaps.up.length + gaps.down.length;
  // An empty list must mean no gap closed, never that none could be checked.
  if (gapped > 0 && compared === 0) return { reason: "There are no collected prices to check the gaps against yet." };
  stocks.sort((a, b) => Math.abs(b.gap) - Math.abs(a.gap) || a.symbol.localeCompare(b.symbol));
  return { gapped: compared, stocks };
}
