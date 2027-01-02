// Where one stock stands in its sector on price, growth, profit and debt. It states places, never advice.
import type { ScreenerRow } from "../screener/browse";
import { UNCLASSIFIED } from "./data.ts";

/** Fewer stocks than this cannot speak for a sector. */
const FEWEST = 3;
const ratio = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

const CARD = [
  { label: "Price", name: "P/E ratio", key: "pe_ratio", lowest: true, unit: "" },
  { label: "Growth", name: "sales growth", key: "revenue_growth", lowest: false, unit: "%" },
  { label: "Profit", name: "profit margin", key: "net_margin", lowest: false, unit: "%" },
  { label: "Debt", name: "debt to equity", key: "debt_to_equity", lowest: true, unit: "" },
] as const;

function ordinal(place: number) {
  const teen = place % 100 >= 11 && place % 100 <= 13;
  return `${place}${teen ? "th" : ["th", "st", "nd", "rd"][place % 10] ?? "th"}`;
}

export function reportCard(stock: ScreenerRow, rows: readonly ScreenerRow[]): { label: string; text: string }[] {
  const peers = stock.sector === UNCLASSIFIED ? [] : rows.filter((row) => row.sector === stock.sector);
  return CARD.map(({ label, name, key, lowest, unit }) => {
    // A loss or a zero is not a cheap P/E.
    const usable = (value: number | null | undefined): value is number =>
      value != null && (key !== "pe_ratio" || value > 0);
    const value = stock[key];
    if (!usable(value)) return { label, text: `No ${name} to compare` };
    const known = peers.map((row) => row[key]).filter(usable);
    const shown = `${name} ${ratio.format(value)}${unit}`;
    if (known.length < FEWEST) return { label, text: `Too few in the sector to compare (${shown})` };
    const ahead = known.filter((other) => (lowest ? other < value : other > value)).length;
    const tied = known.filter((other) => other === value).length > 1 ? "Joint " : "";
    const end = lowest ? "lowest" : "highest";
    return { label, text: `${tied}${ordinal(ahead + 1)} ${end} of ${known.length}: ${shown}` };
  });
}
