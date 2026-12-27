// Thousands of damaged versions of good data, to every parser: missing, wrong type, zero, huge,
// duplicated and reordered values. The seed is fixed, so a failure repeats.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readDailyCloses } from "../../src/features/private/backtest.ts";
import { readCandles } from "../../src/features/private/candleMath.ts";
import { readBaselines } from "../../src/features/private/changes.ts";
import { buildPrivateData, InvalidPrivateData, readFundamentals } from "../../src/features/private/data.ts";
import { readEarnings } from "../../src/features/private/earnings.ts";
import { readHistory } from "../../src/features/private/history.ts";
import { readHourBaseline } from "../../src/features/private/hour.ts";
import { readMoves } from "../../src/features/private/moves.ts";
import { cleanScore } from "../../src/features/private/mystery.ts";
import { readOpeningRange } from "../../src/features/private/openingRange.ts";
import { cleanChoices } from "../../src/features/private/score.ts";
import { readEmails, readSweepDays } from "../../src/features/private/status.ts";
import { cleanVisit } from "../../src/features/private/visit.ts";
import { readVolume } from "../../src/features/private/volume.ts";
import { makeBackup, restoreBackup } from "../../src/features/screener/backup.ts";
import { cleanLayouts } from "../../src/features/screener/csv.ts";
import { cleanFilters } from "../../src/features/screener/filters.ts";
import {
  cleanDates, cleanGroups, cleanNotes, cleanResearch, cleanTargets, cleanWatchlist, parseTarget,
} from "../../src/features/screener/watchlist.ts";

const RUNS = 3000;

/** mulberry32: a small seeded generator. */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Only what JSON can carry: the data arrives as JSON from the database or from storage.
const ODD: unknown[] = [
  null, true, false, 0, -1, 1, 0.5, 1e-9, 1e12, 2 ** 53, "", " ", "0", "1", "AAA", "aaa", "=1+1", "toString",
  "constructor", "__proto__", "2026-12-14", "2026-13-45", "2026-12-14T15:00:00Z", "not a date", "x".repeat(500),
  "é 🚀", "a|b", [], {}, [null], [0], { symbol: null },
];

type Next = () => number;
const pick = <T>(next: Next, list: readonly T[]) => list[Math.floor(next() * list.length)];

/** A copy of `value` with a few things changed somewhere inside it. */
function damage(next: Next, value: unknown, depth = 0): unknown {
  if (next() < (depth === 0 ? 0.02 : 0.08)) return structuredClone(pick(next, ODD));
  if (Array.isArray(value)) {
    const copy = value.map((item) => damage(next, item, depth + 1));
    if (copy.length && next() < 0.1) copy.push(structuredClone(pick(next, copy)));
    if (copy.length && next() < 0.1) copy.splice(Math.floor(next() * copy.length), 1);
    if (next() < 0.1) copy.reverse();
    return copy;
  }
  if (typeof value === "object" && value !== null) {
    const entries = Object.entries(value).flatMap(([key, item]) =>
      next() < 0.04 ? [] : [[next() < 0.03 ? String(pick(next, ODD)) : key, damage(next, item, depth + 1)]]);
    return Object.fromEntries(entries);
  }
  return value;
}

/** Calls `read` on the good value (which it must accept) and on damaged copies (which must not throw). */
function survives(name: string, good: unknown, read: (value: unknown) => unknown, check?: (result: never) => void) {
  test(`${name} takes damaged data without crashing`, () => {
    assert.notEqual(read(structuredClone(good)) ?? undefined, undefined, "the good value is refused");
    const next = random(1);
    for (let run = 0; run < RUNS; run += 1) {
      const value = damage(next, good);
      const text = JSON.stringify(value);
      try {
        const result = read(value);
        if (result !== null && result !== undefined) check?.(result as never);
      } catch (error) {
        if (error instanceof InvalidPrivateData) continue;
        throw new Error(`run ${run}: ${text}`, { cause: error });
      }
    }
  });
}

/** Cleaning a second time, after a trip through storage, changes nothing. */
function stable(name: string, good: unknown, clean: (value: unknown) => unknown) {
  survives(name, good, clean, (first: never) => {
    assert.deepEqual(clean(JSON.parse(JSON.stringify(first))), JSON.parse(JSON.stringify(first)));
  });
}

const at = "2026-12-14T15:00:00+00:00";
const day = "2026-12-14";
const bars = [{ symbol: "AAA", close: 10, bar_end: at }, { symbol: "BBB", close: null, bar_end: null }];
const figures = ["AAA", "BBB"].map((symbol) => ({
  symbol, market_cap: 1e9, pe_ratio: 10, eps: 1, dividend_yield: 2, week52_high: 12, week52_low: 8, fetched_at: at,
}));
const snapshot = {
  session_date: day, session_open: "2026-12-14T14:30:00+00:00", session_close: "2026-12-14T21:00:00+00:00",
  cutoff: at, published_at: at, symbol_count: 2, fresh: 1, missing: 1, rows: bars,
};

survives("buildPrivateData", {
  snapshot,
  reference: [{ symbol: "AAA", name: "Alpha", sector: "Energy" }],
  days: [{ session_date: day, status: "collecting" }],
  figures,
}, (value) => {
  const data = (value ?? {}) as Record<string, unknown>;
  return buildPrivateData(data.snapshot, data.reference, data.days, data.figures);
}, ({ rows }: ReturnType<typeof buildPrivateData>) => {
  for (const row of rows) {
    assert.ok(row.price === null || row.price > 0);
    assert.ok(row.from_high_pct === null || (row.from_high_pct! <= 0 && row.from_high_pct! >= -100));
  }
});
survives("readFundamentals", figures, readFundamentals);
survives("readBaselines", [{ screen: "close", session_date: day, cutoff: at, rows: bars }], readBaselines);
survives("readCandles", [{ session_date: day, slot: 0, starts_at: at, open: 1, high: 2, low: 1, close: 2 }], readCandles);
survives("readDailyCloses", [{ session_date: day, cutoff: at, closes: { AAA: 1, BBB: 2 } }], readDailyCloses);
survives("readEarnings", {
  from_date: day, to_date: "2026-12-27", fetched_at: at, rows: [{ symbol: "AAA", date: day, hour: "bmo" }],
}, readEarnings, ({ rows }: NonNullable<ReturnType<typeof readEarnings>>) => {
  for (const { hour } of rows) assert.ok(["bmo", "amc", "dmh", ""].includes(hour), hour);
});
survives("readHistory", [{ symbol: "AAA", session_date: day, today: [1, 2], week: [1, 2], week_days: [2, 1] }], readHistory);
survives("readHourBaseline", { latest_cutoff: at, cutoff: at, rows: bars }, readHourBaseline);
survives("readMoves", [{ symbol: "AAA", cutoff: at, move: 1, usual: 0.2, samples: 60 }], readMoves);
survives("readOpeningRange", [{ symbol: "AAA", session_date: day, low: 1, high: 2, prices: 6 }], readOpeningRange);
survives("readEmails", [{ report: "morning_brief", session_date: day, sent: true, recorded_at: at }], readEmails);
survives("readSweepDays", [{ session_date: day, stored: 77 }], readSweepDays);
survives("readVolume", [{ cutoff: at, volumes: { AAA: 5 } }], (value) => readVolume(value, at));

stable("cleanWatchlist", ["AAA", "BRK.B"], cleanWatchlist);
stable("cleanGroups", { AAA: "Tech", BBB: "  Two   words  " }, cleanGroups);
stable("cleanNotes", { AAA: "a note" }, cleanNotes);
stable("cleanTargets", { AAA: 10.5 }, cleanTargets);
stable("cleanDates", { AAA: day }, cleanDates);
stable("cleanResearch", { "AAA|risk": "debt" }, cleanResearch);
stable("cleanFilters", [{ name: "Cheap", q: "a", sector: "", ranges: { max_price: "5" }, sortBy: "price", sortDir: "desc" }], cleanFilters);
stable("cleanLayouts", { all: { order: ["price"], pinned: ["price"] } }, cleanLayouts);
stable("cleanChoices", { move: { weight: 3, higher: false } }, cleanChoices);
stable("cleanScore", cleanScore(undefined), cleanScore);
stable("cleanVisit", {
  seenAt: 1, latest: { session_date: day, cutoff: at, prices: { AAA: 1 } },
  base: { session_date: day, cutoff: at, prices: { AAA: 2 } },
}, cleanVisit);

test("parseTarget answers any typing with a price, nothing, or a refusal", () => {
  const next = random(2);
  const keys = [..."0123456789.,-+$ eExX", "Infinity", "NaN", "١", "，"];
  for (let run = 0; run < RUNS; run += 1) {
    const text = Array.from({ length: Math.floor(next() * 12) }, () => pick(next, keys)).join("");
    const value = parseTarget(text);
    assert.ok(value === null || value === undefined || (value > 0 && value < 1e9), `${text} read as ${value}`);
  }
});

test("restoring any damaged backup never changes or removes what is already saved", () => {
  const held = new Map<string, string>();
  const storage = { getItem: (key: string) => held.get(key) ?? null, setItem: (key: string, value: string) => void held.set(key, value) };
  const file = {
    app: "stock-vision-backup", version: 1,
    data: {
      watchlist: ["AAA", "CCC"], groups: { CCC: "New" }, notes: { AAA: "other", CCC: "n" }, targets: { CCC: 3 },
      dates: { CCC: day }, research: { "CCC|risk": "r" }, filters: [{ name: "Mine", q: "other" }, { name: "New" }],
    },
  };
  const own = {
    ...file,
    data: {
      watchlist: ["AAA", "BBB"], groups: { AAA: "Old" }, notes: { AAA: "mine" }, targets: { BBB: 7 },
      dates: { AAA: day }, research: { "AAA|why": "w" }, filters: [{ name: "Mine", q: "keep" }],
    },
  };
  assert.ok(restoreBackup(storage, JSON.stringify(own)).ok);
  const start = [...held];
  const before = JSON.parse(makeBackup(storage).text).data;
  const next = random(3);
  for (let run = 0; run < RUNS; run += 1) {
    held.clear();
    for (const [key, value] of start) held.set(key, value);
    let text = JSON.stringify(damage(next, file)) ?? "";
    if (next() < 0.05) text = text.slice(0, Math.floor(next() * text.length));
    const { ok } = restoreBackup(storage, text);
    const after = JSON.parse(makeBackup(storage).text).data;
    for (const [name, saved] of Object.entries(before)) {
      if (Array.isArray(saved)) assert.deepEqual(after[name].slice(0, saved.length), saved, `run ${run}: ${text}`);
      else for (const [key, value] of Object.entries(saved as object)) assert.deepEqual(after[name][key], value, `run ${run}: ${text}`);
    }
    if (!ok) assert.deepEqual(after, before, `run ${run}: ${text}`);
  }
});
