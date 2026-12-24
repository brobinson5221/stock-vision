// Shares traded so far in the shown session. No imports, so node can test it.

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
export const formatVolume = (shares: number) => compact.format(shares);

/** Totals by symbol, empty unless they belong to the shown sweep; null on anything unexpected. */
export function readVolume(values: unknown, cutoff: string | undefined): Map<string, number> | null {
  if (!Array.isArray(values)) return null;
  const row = values[0] as { cutoff?: unknown; volumes?: unknown } | undefined;
  if (row === undefined) return new Map();
  if (typeof row?.cutoff !== "string" || typeof row.volumes !== "object" || row.volumes === null) return null;
  const entries = Object.entries(row.volumes as Record<string, unknown>);
  if (!entries.every((entry): entry is [string, number] => typeof entry[1] === "number" && entry[1] >= 0)) return null;
  return Date.parse(row.cutoff) === Date.parse(cutoff ?? "") ? new Map(entries) : new Map();
}
