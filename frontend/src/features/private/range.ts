/** Where a price sits from the 52-week low (0) to the high (1); null without both ends. */
export function rangePosition(price: number | null, low: number | null, high: number | null) {
  if (price === null || low === null || high === null || high <= low) return null;
  // The range is from the daily fetch, so a newer price can sit just past either end.
  return Math.min(1, Math.max(0, (price - low) / (high - low)));
}
