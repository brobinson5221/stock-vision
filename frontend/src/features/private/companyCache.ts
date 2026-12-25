// Company figures that rarely change, kept in this browser so a refresh does not download them again.
// Names and sectors are kept for a quarter; market cap and P/E until the next daily publish.
import { browserStorage } from "../screener/watchlist.ts";

const COMPANIES = "stock-vision:companies";
const FIGURES = "stock-vision:figures";
export const QUARTER_MS = 91 * 86_400_000;

// Raised on sign-out, so a load that was still running cannot save the data again.
let generation = 0;
export const cacheGeneration = () => generation;

function read(key: string): Record<string, unknown> {
  try {
    return (JSON.parse(browserStorage()?.getItem(key) ?? "null") ?? {}) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function write(key: string, value: object, since: number) {
  if (since !== generation) return;
  try {
    browserStorage()?.setItem(key, JSON.stringify(value));
  } catch {
    // Without room in storage, the next refresh downloads it again.
  }
}

/** The saved names and sectors, or undefined once they are a quarter old. The caller validates them. */
export function savedCompanies(now: number): unknown {
  const { at, rows } = read(COMPANIES);
  return typeof at === "number" && now - at >= 0 && now - at < QUARTER_MS ? rows : undefined;
}

export function saveCompanies(rows: unknown, now: number, since: number) {
  write(COMPANIES, { at: now, rows }, since);
}

/** The saved market cap and P/E, if nothing newer than `stamp` was published. */
export function savedFigures(stamp: string): unknown {
  const saved = read(FIGURES);
  // The version drops figures saved before a column was added to the download.
  return saved.v === 2 && saved.stamp === stamp ? saved.rows : undefined;
}

export function saveFigures(stamp: string, rows: unknown, since: number) {
  write(FIGURES, { v: 2, stamp, rows }, since);
}

export function clearCompanyCache() {
  generation += 1;
  try {
    browserStorage()?.removeItem(COMPANIES);
    browserStorage()?.removeItem(FIGURES);
  } catch {
    // Storage that cannot be reached holds nothing to clear.
  }
}
