// Made-up comparison prices for the movers and last-close mockups. Public sample build only:
// the private page needs stored sweeps for these, so it must never import this file.
import type { ScreenerRow } from "./browse";

export type ChangeScreen = "movers" | "close";

export const CHANGE_SCREENS = [
  {
    id: "movers",
    label: "Today’s movers",
    baselineLabel: "First price today (USD)",
    note: "Change from the first collected price today to the latest one. The first prices are made-up sample values.",
  },
  {
    id: "close",
    label: "Since last close",
    baselineLabel: "Previous session’s last price (USD)",
    note: "Change from the last collected price of the previous session, which is not the official close. " +
      "The previous prices are made-up sample values.",
  },
] as const;

function hash(text: string) {
  let value = 2166136261;
  for (const char of text) value = Math.imul(value ^ char.charCodeAt(0), 16777619) >>> 0;
  return value;
}

const round = (value: number) => Math.round(value * 100) / 100;

export function withSampleChange(rows: readonly ScreenerRow[], screen: ChangeScreen): ScreenerRow[] {
  const spread = screen === "movers" ? 600 : 350; // Largest made-up move, in hundredths of a percent.
  return rows.map((row) => {
    const seed = hash(`${screen}:${row.symbol}`);
    // A few stocks have no comparison price, so the mockup shows that state too.
    if (row.price === null || seed % 17 === 0) return { ...row, baseline_price: null, change_pct: null };
    const baseline = round(row.price / (1 + ((seed % (2 * spread + 1)) - spread) / 10_000));
    return { ...row, baseline_price: baseline, change_pct: round(((row.price - baseline) / baseline) * 100) };
  });
}
