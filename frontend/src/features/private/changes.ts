// Change since a stored comparison sweep, for the two private change views.
import type { ScreenerRow } from "../screener/browse";
import type { PrivateSnapshot } from "./data";
import { formatDay, formatTime } from "./market.ts";

export const CHANGE_SCREENS = [
  { id: "movers", label: "Today’s movers", baselineLabel: "First price today (USD)" },
  { id: "close", label: "Since last close", baselineLabel: "Previous session’s last price (USD)" },
] as const;

export type ChangeScreen = (typeof CHANGE_SCREENS)[number]["id"];

export interface Baseline {
  session_date: string;
  cutoff: string;
  prices: Map<string, number>;
  /** When each price's bar ended, for the rows that say. */
  barEnds: Map<string, number>;
}

export type Baselines = Partial<Record<ChangeScreen, Baseline>>;

/** Null on anything unexpected: the change views then say so, and prices still show. */
export function readBaselines(values: unknown): Baselines | null {
  if (!Array.isArray(values)) return null;
  const baselines: Baselines = {};
  for (const value of values as Record<string, unknown>[]) {
    const screen = CHANGE_SCREENS.find(({ id }) => id === value?.screen)?.id;
    if (!screen || typeof value.session_date !== "string" || typeof value.cutoff !== "string" ||
      !Number.isFinite(Date.parse(value.cutoff)) || !Array.isArray(value.rows)) return null;
    const prices = new Map<string, number>();
    const barEnds = new Map<string, number>();
    for (const row of value.rows as Record<string, unknown>[]) {
      if (typeof row?.symbol === "string" && typeof row.close === "number" && row.close > 0) {
        prices.set(row.symbol, row.close);
        const end = typeof row.bar_end === "string" ? Date.parse(row.bar_end) : Number.NaN;
        if (Number.isFinite(end)) barEnds.set(row.symbol, end);
      }
    }
    baselines[screen] = { session_date: value.session_date, cutoff: value.cutoff, prices, barEnds };
  }
  return baselines;
}

/**
 * The baseline that belongs to the shown snapshot. The two load separately, so around a new
 * session one can be a day ahead of the other.
 */
export function baselineFor(
  baselines: Baselines | null | undefined, screen: ChangeScreen, snapshot: PrivateSnapshot | null,
): Baseline | undefined {
  const baseline = baselines?.[screen];
  if (!baseline || !snapshot) return undefined;
  const fits = screen === "movers"
    ? baseline.session_date === snapshot.session_date
    : baseline.session_date < snapshot.session_date;
  return fits ? baseline : undefined;
}

const round = (value: number) => Math.round(value * 100) / 100;

export function withChange(rows: readonly ScreenerRow[], baseline: Baseline | undefined): ScreenerRow[] {
  return rows.map((row) => {
    const before = baseline?.prices.get(row.symbol);
    if (row.price === null || before === undefined) return { ...row, baseline_price: null, change_pct: null };
    return { ...row, baseline_price: before, change_pct: round(((row.price - before) / before) * 100) };
  });
}

export function changeNote(screen: ChangeScreen, baseline: Baseline): string {
  const when = `${formatDay(baseline.session_date)} ${formatTime(baseline.cutoff)}`;
  return screen === "movers"
    ? `Change from the first collected price (${when}), not the official open.`
    : `Change from the previous session’s last collected price (${when}), not the official close.`;
}
