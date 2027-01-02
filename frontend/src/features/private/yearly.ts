// Reads one stock's stored yearly sales and profit per share and lays out their bars.

export interface Year { ended: string; sales: number | null; profit: number | null }
export interface Yearly { years: Year[]; fetched: number }

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const figure = (value: unknown): value is number | null =>
  value === null || (typeof value === "number" && Number.isFinite(value));

/** No row or no years is an empty list; anything unexpected is null. */
export function readYearly(row: unknown): Yearly | null {
  if (row === null) return { years: [], fetched: 0 };
  const { yearly, fetched_at } = row as { yearly?: unknown; fetched_at?: unknown };
  const fetched = Date.parse(String(fetched_at));
  if (Number.isNaN(fetched)) return null;
  if (yearly === null) return { years: [], fetched };
  if (!Array.isArray(yearly) || yearly.length > 5) return null;
  const years: Year[] = [];
  for (const entry of yearly as unknown[]) {
    if (!Array.isArray(entry) || entry.length !== 3) return null;
    const [ended, sales, profit] = entry as unknown[];
    if (typeof ended !== "string" || !DATE.test(ended) || Number.isNaN(Date.parse(ended)) ||
      !figure(sales) || !figure(profit)) return null;
    years.push({ ended, sales, profit });
  }
  return { years, fetched };
}

/** Bar tops and heights in percent of the chart, measured from a zero line that fits losses. */
export function bars(values: readonly (number | null)[]) {
  const top = Math.max(0, ...values.filter((value) => value !== null));
  const bottom = Math.min(0, ...values.filter((value) => value !== null));
  const span = top - bottom || 1;
  const zero = (top / span) * 100;
  return {
    zero,
    bars: values.map((value) => value === null ? null
      : { y: value >= 0 ? zero - (value / span) * 100 : zero, height: (Math.abs(value) / span) * 100, loss: value < 0 }),
  };
}
