// The lists and charts picked for "My page", in the order shown. Kept in this browser.
export const HOME_KEY = "stock-vision-home";
export const HOME_LIMIT = 60;

/** Ids this version does not know are kept, so an older page never drops a newer one's picks. */
export function cleanHome(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const ids = value.filter((id): id is string => typeof id === "string" && /^[a-z0-9-]{1,40}$/.test(id));
  return [...new Set(ids)].slice(0, HOME_LIMIT);
}

export function togglePick(picks: readonly string[], id: string): string[] {
  return picks.includes(id) ? picks.filter((pick) => pick !== id) : [...picks, id].slice(0, HOME_LIMIT);
}

/** Swaps a pick with the nearest shown one above it; `shown` leaves out ids with nothing on screen. */
export function movePickUp(picks: readonly string[], id: string, shown: readonly string[]): string[] {
  const above = shown[shown.indexOf(id) - 1];
  if (!above || !picks.includes(above) || !picks.includes(id)) return [...picks];
  return picks.map((pick) => (pick === id ? above : pick === above ? id : pick));
}
