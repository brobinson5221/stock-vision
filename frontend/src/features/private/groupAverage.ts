// Each watchlist group's average change since the previous session's last collected price.
import type { Groups } from "../screener/watchlist";

export interface GroupMove {
  /** The saved name, or "" for watched stocks in no group. */
  group: string;
  /** Percent; undefined when none of its stocks can be compared. */
  change: number | undefined;
  compared: number;
  total: number;
}

/** Empty until a watched stock is in a group. `changes` holds only the stocks that can be compared. */
export function groupMoves(
  symbols: readonly string[], groups: Groups, changes: ReadonlyMap<string, number>,
): GroupMove[] {
  const members = new Map<string, string[]>();
  for (const symbol of symbols) {
    const group = groups[symbol] ?? "";
    members.set(group, [...members.get(group) ?? [], symbol]);
  }
  if (members.size === 0 || members.size === 1 && members.has("")) return [];
  // By name, with the ungrouped stocks last.
  return [...members]
    .sort(([a], [b]) => Number(a === "") - Number(b === "") || a.localeCompare(b))
    .map(([group, list]) => {
      const found = list.flatMap((symbol) => changes.get(symbol) ?? []);
      const change = found.length ? found.reduce((sum, value) => sum + value, 0) / found.length : undefined;
      return { group, change, compared: found.length, total: list.length };
    });
}
