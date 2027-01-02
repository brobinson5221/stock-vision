// The synthetic trading day behind replay mode. Every symbol, name and price is made up.
import { easternInstant, previousSession, sessionOn } from "../features/private/market.ts";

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

/** Earlier sessions' last prices, then the previous session's: enough for the 20-day average. */
function dailyCloses() {
  const dates = [];
  for (let at = Date.parse(`${PREVIOUS}T12:00:00Z`); dates.length < 22; at -= 86_400_000) {
    if (new Date(at).getUTCDay() % 6 !== 0) dates.unshift(new Date(at).toISOString().slice(0, 10));
  }
  return dates.map((session_date, day) => ({
    session_date,
    cutoff: new Date(easternInstant(session_date, 16, 0)).toISOString(),
    closes: Object.fromEntries(stocks.flatMap(({ symbol }, index) =>
      index === MISSING ? [] : [[symbol, price(index, SWEEPS - (dates.length - 1 - day) * 7)]])),
  }));
}

/** Fifteen full days of made-up ranges; every ninth stock has calmed down lately. */
function dailyRanges() {
  const dates: string[] = [];
  for (let at: string | undefined = PREVIOUS; at && dates.length < 15; at = previousSession(at)?.date) {
    if (sessionOn(at) !== null && at !== "2026-11-27") dates.push(at);
  }
  return dates.map((session_date, age) => ({
    session_date,
    cutoff: new Date(easternInstant(session_date, 16, 0)).toISOString(),
    ranges: Object.fromEntries(stocks.flatMap(({ symbol }, index) => {
      if (index === MISSING) return [];
      const low = price(index, 0);
      const swing = (0.01 + (index % 5) * 0.004) * (age < 5 && index % 9 === 0 ? 0.3 + index / 200 : 1);
      return [[symbol, [low, Math.round(low * (1 + swing) * 100) / 100, 13]]];
    })),
  }));
}

/** The pages beyond the price table: made up, and the same at every instant. */
function extras() {
  const at = (date: string, hour: number, minute: number) => new Date(easternInstant(date, hour, minute)).toISOString();
  return {
    private_daily_closes: dailyCloses(),
    private_daily_ranges: dailyRanges(),
    private_splits: [{ fetched_at: at(PREVIOUS, 17, 0), rows: [] }],
    private_dividends: [{
      fetched_at: at(PREVIOUS, 17, 0),
      rows: [{ symbol: "SYN01", ex_date: "2026-12-21", payable_date: "2027-01-08", rate: 0.25, special: false }],
    }],
    private_earnings: [{
      from_date: "2026-12-07", to_date: "2026-12-20", fetched_at: at(PREVIOUS, 17, 0),
      rows: [
        { symbol: "SYN02", date: PREVIOUS, hour: "amc" },
        { symbol: "SYN04", date: SESSION, hour: "bmo" },
        { symbol: "SYN09", date: SESSION, hour: "" },
      ],
    }],
    // Half hours for the stock page and the time machine.
    private_day_candles: stocks.flatMap(({ symbol }, index) => index === MISSING ? [] : Array.from({ length: 9 }, (_, slot) => {
      const [first, last] = [price(index, SWEEPS + slot * 6), price(index, SWEEPS + slot * 6 + 6)];
      return {
        symbol, session_date: SESSION, slot,
        starts_at: new Date(easternInstant(SESSION, 9, 30) + slot * 30 * MINUTE).toISOString(),
        open: first, close: last, high: Math.max(first, last) + 0.1, low: Math.min(first, last) - 0.1,
      };
    })),
    // Twenty-five made-up full days: a strong open and a soft early afternoon.
    private_typical_day: stocks.flatMap(({ symbol }, index) => index === MISSING ? []
      : [0, 0.31, 0.42, 0.45, 0.4, 0.36, 0.33, 0.29, 0.18, 0.1, 0.06, 0.12, 0.17, 0.24]
        .map((move, mark) => ({ symbol, mark, days: 25, move }))),
    private_companies: [{
      symbol: "SYN01", website: "https://example.test", industry: "Made-up machinery",
      description: "Synthetic Company 1 is a made-up maker of pretend parts.",
      article: "https://en.wikipedia.org/wiki/Example", fetched_at: at(PREVIOUS, 17, 0),
    }],
    private_analyst_ratings: [{
      symbol: "SYN01", fetched_at: at(PREVIOUS, 17, 0),
      months: [["2026-12-01", 8, 3, 1], ["2026-11-01", 7, 4, 1], ["2026-10-01", 6, 4, 2], ["2026-09-01", 5, 5, 2]]
        .map(([period, buy, hold, sell]) => ({ period, buy, hold, sell })),
    }],
    private_news: [{
      symbol: "SYN01",
      fetched_at: at(PREVIOUS, 17, 0),
      items: ["opens a made-up plant", "names a made-up chief", "reports made-up results"].map((story, index) => ({
        headline: `Synthetic Company 1 ${story}`, source: "Made-up Wire",
        url: `https://example.test/${index}`, published_at: at(PREVIOUS, 9 + index, 0),
      })),
    }],
    private_surprises: [{
      symbol: "SYN01",
      fetched_at: at(PREVIOUS, 17, 0),
      items: [["2026-09-30", 1.32], ["2026-06-30", 1.2], ["2026-03-31", 1.1], ["2025-12-31", 1.4]].map(
        ([period, actual]) => ({ period, actual, estimate: 1.2 }),
      ),
    }],
    private_filings: [{
      symbol: "SYN01",
      fetched_at: at(PREVIOUS, 17, 0),
      items: ["8-K", "10-Q", "10-K"].map((form, index) => ({
        form, filed: PREVIOUS, url: `https://www.sec.gov/made-up/${index}`,
      })),
    }],
    private_insiders: [{
      symbol: "SYN01",
      fetched_at: at(PREVIOUS, 17, 0),
      items: (["buy", "sale"] as const).map((kind, index) => ({
        name: `Made Up Director ${index + 1}`, kind, date: PREVIOUS, filed: PREVIOUS, shares: 100, price: 12.5,
      })),
      totals: { buys: 1, bought: 1250, sales: 1, sold: 1250 },
    }],
    private_database_size: [{ bytes: 60 * 1024 * 1024, snapshot_bytes: 3 * 1024 * 1024, sessions: 22 }],
    private_emails: [
      { report: "morning_brief", session_date: SESSION, sent: true, recorded_at: at(SESSION, 8, 30) },
      { report: "weekly_report", session_date: "2026-12-04", sent: false, recorded_at: at("2026-12-04", 17, 0) },
    ],
    private_sweep_days: dailyCloses().slice(-5).map(({ session_date }, day) => ({ session_date, stored: 77 - day % 2 })),
  };
}

/** Half-hour volume totals: the last earlier sessions, then the latest one up to its newest sweep, newest first. */
function volumeMarks(latestDate: string, latestCutoff: string) {
  const earlier = dailyCloses().slice(-8).map(({ session_date }) => session_date);
  const dates = latestDate === SESSION ? [...earlier, SESSION] : earlier;
  return dates.reverse().flatMap((session_date) => {
    const marks = [];
    for (let at = easternInstant(session_date, 16, 0); at >= easternInstant(session_date, 10, 0); at -= 30 * MINUTE) {
      if (session_date === latestDate && at > Date.parse(latestCutoff)) continue;
      // A sweep the outage skipped stores nothing.
      if (session_date === SESSION && at >= OUTAGE[0] && at < OUTAGE[1]) continue;
      const elapsed = (at - easternInstant(session_date, 9, 30)) / SWEEP;
      marks.push({
        session_date,
        mark: new Date(at).toLocaleTimeString("en-GB", { timeZone: "America/New_York" }),
        cutoff: new Date(at).toISOString(),
        // Two made-up stocks trade far more than usual on the latest day.
        volumes: Object.fromEntries(stocks.flatMap(({ symbol }, index) => index === MISSING ? []
          : [[symbol, (index + 1) * 1000 * elapsed * (session_date === latestDate && index % 29 === 3 ? 4 - (index % 2) : 1)]])),
      });
    }
    return marks;
  });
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
  const hourAgo = snapshot(sweep > 12 ? SESSION : PREVIOUS, sweep > 12 ? sweep - 12 : SWEEPS);
  return {
    ...extras(),
    private_indexes: [{
      rows: [["SPY", 500.5, 498], ["QQQ", 420.25, 422.5], ["DIA", 390, 390], ["TLT", 80.1, 79.9], ["USO", 130, 132], ["GLD", 300.5, 298]].map(([symbol, price, previous]) => ({
        symbol, price, previous, day: latest.session_date, as_of: latest.cutoff,
      })),
    }],
    private_hour_baseline: [{ latest_cutoff: latest.cutoff, cutoff: hourAgo.cutoff, rows: hourAgo.rows }],
    private_opening_range: stocks.flatMap(({ symbol }, index) => {
      if (index === MISSING) return [];
      const prices = Array.from({ length: 6 }, (_, step) => price(index, SWEEPS + step + 1));
      return [{ symbol, session_date: latest.session_date, low: Math.min(...prices), high: Math.max(...prices), prices: 6 }];
    }),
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
    private_volume_marks: volumeMarks(latest.session_date, latest.cutoff),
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
      revenue_growth: index % 11 === 5 ? null : (index % 17) - 4,
      net_margin: index % 9 === 4 ? -6.5 : 4 + (index % 26),
      debt_to_equity: index % 13 === 6 ? null : (index % 16) / 5,
      price_to_sales: 0.5 + (index % 14) / 2, price_to_book: index % 13 === 6 ? null : 1 + (index % 19) / 2,
      return_on_equity: index % 9 === 4 ? -8 : 6 + (index % 31), quick_ratio: index % 10 === 7 ? null : 0.4 + (index % 12) / 5,
      payout_ratio: index % 7 === 3 || index % 9 === 4 ? null : 15 + (index % 60),
      dividend_growth: index % 7 === 3 ? null : (index % 13) - 3,
      fetched_at: new Date(easternInstant(PREVIOUS, 17, 0)).toISOString(),
    })),
    private_yearly_figures: stocks.map(({ symbol }, index) => ({
      symbol, fetched_at: new Date(easternInstant(PREVIOUS, 17, 0)).toISOString(),
      yearly: [2021, 2022, 2023, 2024, 2025].map((year, at) =>
        [`${year}-12-31`, 20 + (index % 30) + at * 2, index % 9 === 4 ? at - 3 : 1 + (index % 12) + at / 2]),
    })),
    private_collector_days: [PREVIOUS, ...(now >= open ? [SESSION] : [])]
      .map((session_date) => ({ session_date, status: "collecting" })),
  };
}
