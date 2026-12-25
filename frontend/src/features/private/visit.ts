// What the last visit saw, kept in this browser, for the "Since last visit" view.
import type { Baseline } from "./changes";
import type { PrivateSnapshot } from "./data";
import { formatDay, formatTime } from "./market.ts";

export const VISIT_KEY = "stock-vision:last-visit:v1";
// shortcut: a fixed 30 minutes away starts a new visit, so a refresh keeps the comparison; make it a setting if asked.
export const VISIT_GAP = 30 * 60_000;

interface Seen {
  session_date: string;
  cutoff: string;
  prices: Record<string, number>;
}

export interface Visit {
  seenAt: number;
  latest: Seen;
  /** Null until this browser has seen an earlier visit. */
  base: Seen | null;
}

function seen(value: unknown): Seen | null {
  const { session_date, cutoff, prices } = (value ?? {}) as Partial<Seen>;
  if (typeof session_date !== "string" || typeof cutoff !== "string" || !Number.isFinite(Date.parse(cutoff)) ||
    typeof prices !== "object" || prices === null ||
    !Object.values(prices).every((price) => typeof price === "number" && price > 0)) return null;
  return { session_date, cutoff, prices };
}

export function cleanVisit(value: unknown): Visit | null {
  const { seenAt, latest, base } = (value ?? {}) as Partial<Visit>;
  const last = seen(latest);
  return typeof seenAt === "number" && last ? { seenAt, latest: last, base: seen(base) } : null;
}

export function nextVisit(stored: Visit | null, snapshot: PrivateSnapshot, now: number): Visit {
  const prices: Record<string, number> = {};
  for (const { symbol, close } of snapshot.rows) if (close !== null) prices[symbol] = close;
  return {
    seenAt: now,
    latest: { session_date: snapshot.session_date, cutoff: snapshot.cutoff, prices },
    base: !stored ? null : now - stored.seenAt > VISIT_GAP ? stored.latest : stored.base,
  };
}

export function visitBaseline(visit: Visit | null): Baseline | undefined {
  if (!visit?.base) return undefined;
  const { session_date, cutoff, prices } = visit.base;
  return { session_date, cutoff, prices: new Map(Object.entries(prices)), barEnds: new Map() };
}

export function visitNote({ session_date, cutoff }: Baseline, shown: string): string {
  const when = `${formatDay(session_date)} ${formatTime(cutoff)}`;
  return cutoff === shown
    ? `No new prices since your last visit (${when}).`
    : `Change since your last visit, from the prices then (${when}).`;
}
