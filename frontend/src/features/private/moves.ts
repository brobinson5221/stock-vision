// The latest 5-minute move of each stock against its usual one. No imports, so node can test it.

const TIMES = 3;
/** Most of one session's pairs; fewer say too little about what is usual. */
const SAMPLES = 50;

export interface Move {
  /** Percent. */
  move: number;
  /** How many times the usual move this one is, when that is at least TIMES. */
  unusual: number | null;
}

export interface Moves {
  cutoff: number;
  bySymbol: Map<string, Move>;
}

/** Null on anything unexpected: the page then says the flags are unavailable, and prices still show. */
export function readMoves(values: unknown): Moves | null {
  if (!Array.isArray(values)) return null;
  const bySymbol = new Map<string, Move>();
  let cutoff = 0;
  for (const value of values as Record<string, unknown>[]) {
    const { symbol, move, usual, samples } = value ?? {};
    cutoff = Date.parse(String(value?.cutoff));
    if (typeof symbol !== "string" || !Number.isFinite(cutoff) || typeof samples !== "number" ||
      !(move === null || Number.isFinite(move)) || !(usual === null || Number.isFinite(usual))) return null;
    if (move === null) continue;
    // Rounded so that exactly TIMES counts.
    const times = typeof usual === "number" && usual > 0 && samples >= SAMPLES
      ? Math.round((Math.abs(move as number) / usual) * 1e10) / 1e10 : 0;
    bySymbol.set(symbol, { move: move as number, unusual: times >= TIMES ? times : null });
  }
  return { cutoff, bySymbol };
}
