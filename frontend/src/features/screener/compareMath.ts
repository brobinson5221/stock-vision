// The arithmetic behind the compare view. No imports, so node can test it.
export const PE_TOP = 60;
export const PE_BINS = 12;

const clamp = (value: number) => Math.min(1, Math.max(0, value));

/** A zero or negative P/E means no profit: it is left out of comparisons so it never reads as cheap. */
export const usablePe = (pe: number | null) => (pe !== null && pe > 0 ? pe : null);

export function median(values: readonly (number | null)[]): number | null {
  const sorted = values.filter((value) => value !== null).sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const half = sorted.length >> 1;
  return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
}

export const peBin = (pe: number) => Math.round(clamp(Math.floor((pe / PE_TOP) * PE_BINS) / (PE_BINS - 1)) * (PE_BINS - 1));

/** 0 at the bottom of the chart, 1 at the top. */
export const pePosition = (pe: number) => clamp(pe / PE_TOP);

/** 0 to 1 across a log scale; market caps span from billions to trillions. */
export function capPosition(cap: number, low: number, high: number): number {
  if (high <= low) return 0.5;
  return clamp(Math.log(cap / low) / Math.log(high / low));
}

/** Where a bar sits on a track that holds zero and every value: negative values run left of zero. */
export function barSpan(value: number | null, values: readonly (number | null)[]) {
  const all = [0, ...values.filter((item) => item !== null)];
  const low = Math.min(...all);
  const range = Math.max(...all) - low;
  if (value === null || range === 0) return { start: 0, width: 0 };
  return { start: (Math.min(0, value) - low) / range, width: Math.abs(value) / range };
}

/** 1 for the largest; equal values share a place. */
export function rank(value: number, values: readonly (number | null)[]) {
  const known = values.filter((item) => item !== null);
  return { place: known.filter((item) => item > value).length + 1, of: known.length };
}

/** Whole percent of the values that are lower than this one. */
export function percentBelow(value: number, values: readonly (number | null)[]) {
  const known = values.filter((item) => item !== null);
  return known.length === 0 ? 0 : Math.floor((known.filter((item) => item < value).length / known.length) * 100);
}
