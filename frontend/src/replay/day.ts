// The synthetic trading day behind replay mode. Every symbol, name and price is made up.
import { easternInstant } from "../features/private/market.ts";

export const SESSION = "2026-12-11";
const PREVIOUS = "2026-12-10";
const MINUTE = 60_000;
const SWEEP = 5 * MINUTE;
const SWEEPS = 78; // 9:35 to 16:00.
const PUBLISH_DELAY = 40_000;
/** Cutoffs in this Eastern window are never published, so the stale warnings show. */
const OUTAGE = [easternInstant(SESSION, 11, 0), easternInstant(SESSION, 11, 45)];
const MISSING = 7;

const SECTORS = ["Energy", "Financials", "Health Care", "Industrials", "Information Technology"];
const stocks = Array.from({ length: 60 }, (_, index) => ({
  symbol: `SYN${String(index + 1).padStart(2, "0")}`,
  name: `Synthetic Company ${index + 1}`,
  sector: SECTORS[index % SECTORS.length],
}));

/** A wavy made-up price; `step` counts sweeps from the previous session's open. */
function price(index: number, step: number): number {
  const base = 20 + ((index * 37) % 400);
  const jump = index % 17 === 3 && step >= SWEEPS + 24 ? 0.06 : 0;
  const wave = 0.012 * Math.sin(step / 9 + index) + 0.003 * Math.sin(step * 1.7 + index * 3);
  return Math.round(base * (1 + wave + jump) * 100) / 100;
}

function snapshot(date: string, sweep: number) {
  const open = easternInstant(date, 9, 30);
  const cutoff = open + sweep * SWEEP;
  const step = sweep + (date === SESSION ? SWEEPS : 0);
  const rows = stocks.map(({ symbol }, index) => {
    if (index === MISSING) return { symbol, close: null, bar_end: null };
    // A few quiet stocks trade less often, so their bar is older than the cutoff.
    const lag = (index === 5 || index === 18) && cutoff - 8 * MINUTE > open ? 8 * MINUTE : 0;
    return { symbol, close: price(index, step), bar_end: new Date(cutoff - lag).toISOString() };
  });
  return {
    session_date: date,
    session_open: new Date(open).toISOString(),
    session_close: new Date(easternInstant(date, 16, 0)).toISOString(),
    cutoff: new Date(cutoff).toISOString(),
    published_at: new Date(cutoff + PUBLISH_DELAY).toISOString(),
    symbol_count: rows.length,
    fresh: rows.filter((row) => row.bar_end === new Date(cutoff).toISOString()).length,
    missing: 1,
    rows,
  };
}

/** What the owner-only views would return at a simulated instant. */
export function replayViews(now: number) {
  const open = easternInstant(SESSION, 9, 30);
  let sweep = Math.min(SWEEPS, Math.floor((now - PUBLISH_DELAY - open) / SWEEP));
  while (sweep > 0 && open + sweep * SWEEP >= OUTAGE[0] && open + sweep * SWEEP < OUTAGE[1]) sweep -= 1;
  const latest = sweep > 0 ? snapshot(SESSION, sweep) : snapshot(PREVIOUS, SWEEPS);
  // The sweeps stored so far: the previous session, then today's.
  const stored = [
    ...Array.from({ length: SWEEPS }, (_, at) => ({ days: sweep > 0 ? 2 : 1, ...snapshot(PREVIOUS, at + 1) })),
    ...Array.from({ length: sweep }, (_, at) => ({ days: 1, ...snapshot(SESSION, at + 1) })),
  ];
  const baseline = (screen: string, date: string, at: number) => {
    const { session_date, cutoff, rows } = snapshot(date, at);
    return { screen, session_date, cutoff, rows };
  };
  return {
    latest_private_snapshot: [latest],
    private_change_baselines: [
      baseline("movers", latest.session_date, 1),
      ...(sweep > 0 ? [baseline("close", PREVIOUS, SWEEPS)] : []),
    ],
    private_move_baselines: stocks.map(({ symbol }, index) => ({
      symbol, cutoff: latest.cutoff, move: ((index % 7) - 3) / 10, usual: index % 11 === 0 ? 0.05 : 0.2, samples: 300,
    })),
    private_price_history: stocks.map(({ symbol }, index) => {
      const points = stored.flatMap(({ days, cutoff, rows }) =>
        rows[index].close === null ? [] : [{ days, cutoff, close: rows[index].close }]);
      const week = points.filter((point) => Date.parse(point.cutoff) % (30 * MINUTE) === 0);
      return {
        symbol,
        session_date: latest.session_date,
        today: points.filter((point) => point.days === 1).map((point) => point.close),
        week: week.map((point) => point.close),
        week_days: week.map((point) => point.days),
      };
    }),
    private_close_diary: [{
      session_date: PREVIOUS,
      summary: "At 4:00 PM ET, 31 of 59 stocks were up, 27 down and 1 unchanged since Wed Dec 9, 4:00 PM ET. "
        + "The median move was +0.12%. Biggest rises: SYN04 +2.10%. Biggest falls: SYN11 -1.80%.",
    }],
    private_day_volume: [{
      cutoff: latest.cutoff,
      volumes: Object.fromEntries(stocks.flatMap(({ symbol }, index) =>
        latest.rows[index].close === null ? []
          : [[symbol, ((index * 7919) % 900 + 40) * 1000 * Math.max(1, sweep)]])),
    }],
    private_reference: stocks,
    private_fundamentals: stocks.map(({ symbol }, index) => ({
      symbol, market_cap: (index + 1) * 1e9, pe_ratio: index % 9 === 4 ? null : 8 + (index % 30),
      dividend_yield: index % 7 === 3 ? null : (index % 12) / 2,
      week52_low: price(index, 0) * (0.7 + (index % 5) * 0.05), week52_high: price(index, 0) * (1.05 + (index % 7) * 0.05),
      eps: index % 9 === 4 ? -0.85 : 1.5 + (index % 12),
      fetched_at: new Date(easternInstant(PREVIOUS, 17, 0)).toISOString(),
    })),
    private_collector_days: [PREVIOUS, ...(now >= open ? [SESSION] : [])]
      .map((session_date) => ({ session_date, status: "collecting" })),
  };
}
