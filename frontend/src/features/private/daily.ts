// The stock of the day: the same company for everyone on one date, with no saved state.

// A prime step jumps around the alphabet and visits every company before any repeats.
const STEP = 7919;

export function dailySymbol(symbols: readonly string[], date: string): string | undefined {
  const sorted = [...symbols].sort();
  return sorted[((Date.parse(date) / 86_400_000) * STEP) % sorted.length];
}
