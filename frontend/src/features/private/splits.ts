// Validates the stored stock splits and words the warnings.
export interface Splits {
  fetched_at: string;
  rows: { symbol: string; ex_date: string; old_rate: number; new_rate: number }[];
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const day = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
// The daily fetch covers weekends; older than this means it has stopped.
const OLD_MS = 4 * 86_400_000;

/** Null for no stored row, undefined for anything unexpected. */
export function readSplits(value: unknown): Splits | null | undefined {
  if (value === null) return null;
  const record = (item: unknown) => (typeof item === "object" && item !== null ? item : {}) as Record<string, unknown>;
  const { rows, fetched_at } = record(value);
  if (typeof fetched_at !== "string" || !Number.isFinite(Date.parse(fetched_at)) || !Array.isArray(rows)) return undefined;
  const rate = (item: unknown) => typeof item === "number" && Number.isFinite(item) && item > 0;
  const valid = rows.every((item: unknown) => {
    const row = record(item);
    return typeof row.symbol === "string" && typeof row.ex_date === "string" && DATE.test(row.ex_date) &&
      Number.isFinite(Date.parse(`${row.ex_date}T12:00:00Z`)) && rate(row.old_rate) && rate(row.new_rate);
  });
  return valid ? { fetched_at, rows: rows as Splits["rows"] } : undefined;
}

/** What one share's price on `after` is multiplied by to compare it with one on `through`; as the SQL's split_factor. */
export function splitFactor(splits: Splits, symbol: string, after: string, through: string): number {
  return splits.rows.reduce((factor, row) =>
    row.symbol === symbol && row.ex_date > after && row.ex_date <= through ? factor * (row.old_rate / row.new_rate) : factor, 1);
}

/** Each stock's wording, such as "4-for-1 split Dec 8"; `today` is an Eastern date. */
export function splitNotes(splits: Splits, today: string): Map<string, string> {
  const notes = new Map<string, string>();
  for (const row of [...splits.rows].sort((a, b) => a.ex_date.localeCompare(b.ex_date))) {
    const when = day.format(new Date(`${row.ex_date}T12:00:00Z`));
    const text = `${row.new_rate}-for-${row.old_rate} split ${row.ex_date > today ? "due " : ""}${when}`;
    const earlier = notes.get(row.symbol);
    notes.set(row.symbol, earlier ? `${earlier}, ${text}` : text);
  }
  return notes;
}

/** The earliest stored day a fetched list is sure to cover: it looks 90 days back, plus one for its UTC time. */
export function splitsCoverFrom(splits: Splits): string {
  return new Date(Date.parse(splits.fetched_at) - 91 * 86_400_000).toISOString().slice(0, 10);
}

export function splitsAreOld(splits: Splits, now: number): boolean {
  return now - Date.parse(splits.fetched_at) > OLD_MS;
}
