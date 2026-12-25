// The owner's own ranking: each stock's place on the factors he picked, weighted as he picked.
import type { ScreenerRow } from "../screener/browse";
import { baselineFor, type Baselines } from "./changes.ts";
import type { PrivateSnapshot } from "./data.ts";
import { lastCloseSession } from "./gaps.ts";
import { OLDER_BAR } from "./market.ts";

export const SCORE_KEY = "stock-vision:score:v1";
export const FACTORS = ["move", "pe", "size"] as const;
export type Factor = (typeof FACTORS)[number];

export interface Choice {
  /** 0 (off) to 3. */
  weight: number;
  /** True when a larger number should score higher. */
  higher: boolean;
}
export type Choices = Record<Factor, Choice>;

const DEFAULTS: Choices = {
  move: { weight: 2, higher: true },
  pe: { weight: 2, higher: false },
  size: { weight: 2, higher: true },
};

export function cleanChoices(value: unknown): Choices {
  const saved = (typeof value === "object" && value !== null ? value : {}) as Partial<Record<Factor, Partial<Choice>>>;
  return Object.fromEntries(FACTORS.map((factor) => {
    const { weight, higher } = saved[factor] ?? {};
    return [factor, {
      weight: Number.isInteger(weight) && weight! >= 0 && weight! <= 3 ? weight : DEFAULTS[factor].weight,
      higher: typeof higher === "boolean" ? higher : DEFAULTS[factor].higher,
    }];
  })) as Choices;
}

/** Percent change since the previous session's last collected price; empty with a reason when there is none. */
export function movesSinceClose(
  rows: readonly ScreenerRow[], baselines: Baselines | null | undefined, snapshot: PrivateSnapshot | null,
): { moves: Map<string, number>; reason?: string } {
  const none = (reason: string) => ({ moves: new Map<string, number>(), reason });
  if (baselines === undefined) return none("Loading comparison prices…");
  if (baselines === null) return none("Comparison prices are unavailable right now.");
  const close = baselineFor(baselines, "close", snapshot);
  if (!snapshot || !close) return none("There are no comparison prices yet.");
  const before = lastCloseSession(snapshot.session_date, close);
  if (before === undefined) return none("Market calendar unavailable, so price moves can't be checked.");
  if (typeof before === "string") return none(before);
  const moves = new Map<string, number>();
  for (const { symbol, price, older_bar } of rows) {
    const last = close.prices.get(symbol);
    if (price === null || older_bar || last === undefined) continue;
    if (!((close.barEnds.get(symbol) ?? 0) >= before.close - OLDER_BAR)) continue;
    moves.set(symbol, ((price - last) / last) * 100);
  }
  return { moves };
}

export interface Part {
  value: number;
  /** 0 to 100: where the value stands among the ranked stocks, 100 being what was asked for. */
  points: number;
}

export interface Scored {
  row: ScreenerRow;
  score: number;
  parts: Partial<Record<Factor, Part>>;
}

export interface Ranking {
  /** Best score first. */
  ranked: Scored[];
  /** Stocks left out because a factor in use has nothing fair to score. */
  left: { row: ScreenerRow; why: string[] }[];
}

function valueOf(factor: Factor, row: ScreenerRow, moves: ReadonlyMap<string, number>): number | string {
  if (factor === "move") return moves.get(row.symbol) ?? "no current price move";
  if (factor === "size") return row.market_cap !== null && row.market_cap > 0 ? row.market_cap : "no market cap";
  // A loss gives a negative P/E, which is not "cheaper" than a small one.
  if (row.pe_ratio === null) return "no P/E";
  return row.pe_ratio > 0 ? row.pe_ratio : "P/E is zero or negative";
}

/** Place among the sorted values, 0 to 100; equal values share a place. */
function pointsFor(sorted: readonly number[], value: number, higher: boolean): number {
  if (sorted.length < 2) return 50;
  const first = sorted.indexOf(value);
  const place = (first + sorted.lastIndexOf(value)) / 2 / (sorted.length - 1);
  return (higher ? place : 1 - place) * 100;
}

export function rank(rows: readonly ScreenerRow[], moves: ReadonlyMap<string, number>, choices: Choices): Ranking {
  const used = FACTORS.filter((factor) => choices[factor].weight > 0);
  const total = used.reduce((sum, factor) => sum + choices[factor].weight, 0);
  const left: Ranking["left"] = [];
  const complete: { row: ScreenerRow; values: number[] }[] = [];
  if (!used.length) return { ranked: [], left };
  for (const row of rows) {
    const values = used.map((factor) => valueOf(factor, row, moves));
    const why = values.filter((value) => typeof value === "string");
    if (why.length) left.push({ row, why });
    else complete.push({ row, values: values as number[] });
  }
  const sorted = used.map((_, index) => complete.map((stock) => stock.values[index]).sort((a, b) => a - b));
  const ranked = complete.map(({ row, values }) => {
    const parts: Scored["parts"] = {};
    let score = 0;
    used.forEach((factor, index) => {
      const points = pointsFor(sorted[index], values[index], choices[factor].higher);
      parts[factor] = { value: values[index], points };
      score += (points * choices[factor].weight) / total;
    });
    return { row, score, parts };
  });
  ranked.sort((a, b) => b.score - a.score || a.row.symbol.localeCompare(b.row.symbol));
  return { ranked, left };
}
