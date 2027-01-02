import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { browseRows } from "../screener/browse";
import BackupPanel from "../screener/BackupPanel";
import BacktestPanel from "./BacktestPanel";
import BigBoard from "./BigBoard";
import CrossesPanel from "./CrossesPanel";
import MoversBoard from "../screener/MoversBoard";
import Compare, { type Picks } from "../screener/Compare";
import Screener, { type FetchPage } from "../screener/Screener";
import EmailWatchlist from "./EmailWatchlist";
import CalmPanel from "./CalmPanel";
import QuietPanel from "./QuietPanel";
import { baselineFor, CHANGE_SCREENS, changeNote, readBaselines, withChange, type Baselines } from "./changes";
import { supabase } from "./client";
import { cacheGeneration, saveCompanies, savedCompanies, savedFigures, saveFigures } from "./companyCache";
import {
  buildPrivateData, checkReference, readFundamentals, withDoubts, withFundamentals, type PrivateData, type ReferenceRow,
} from "./data";
import DiaryPanel from "./DiaryPanel";
import DroppedPanel from "./DroppedPanel";
import { JournalPanel } from "./Journal";
import { cleanJournal, isAsking, JOURNAL_KEY } from "../screener/journal";
import GapsPanel from "./GapsPanel";
import GroupMoves from "./GroupMoves";
import { peText, sectorPes } from "./peSector";
import GuessPanel from "./GuessPanel";
import HighsPanel from "./HighsPanel";
import { cleanHome, HOME_KEY } from "./home";
import HomePanel, { BLOCKS } from "./HomePanel";
import IndexStrip from "./IndexStrip";
import { readMoves, type Moves } from "./moves";
import RangeBar, { rangeText } from "./RangeBar";
import LastMove, { moveText } from "./LastMove";
import StockBlocks from "./StockBlocks";
import CompanyInfo from "./CompanyInfo";
import EarningsPanel from "./EarningsPanel";
import EconomyPanel from "./EconomyPanel";
import { datesWarning } from "./economy";
import { readDailyCloses, type Day } from "./backtest";
import { coversWindow, earlierDays, MIN_SESSIONS, withPeak } from "./peak";
import { RSI_PRICES, rsiBySymbol, rsiText, unbrokenDays } from "./rsi";
import { readSplits, splitNotes, splitsAreOld, splitsCoverFrom, type Splits } from "./splits";
import MarketPulse from "./MarketPulse";
import ScatterPanel, { FIRST_CHOICE } from "./ScatterPanel";
import { dailySymbol } from "./daily.ts";
import MysteryPanel from "./MysteryPanel";
import ScorePanel from "./ScorePanel";
import TimeMachine from "./TimeMachine";
import TodayPanel from "./TodayPanel";
import SectorPage from "./SectorPage";
import SectorStrip from "./SectorStrip";
import SectorTrendPanel from "./SectorTrendPanel";
import SideBySide from "./SideBySide";
import { relativeStrength, sectorMoves } from "./sectors";
import Strength, { strengthText } from "./Strength";
import StreaksPanel from "./StreaksPanel";
import StarterScreens from "./StarterScreens";
import StatusPanel from "./StatusPanel";
import { readHistory, type Histories } from "./history";
import { describeFreshness, describeMarket, easternDate, formatDay, formatTime } from "./market";
import OverlayChart from "./OverlayChart";
import Sparkline, { changeText } from "./Sparkline";
import StockFilings from "./StockFilings";
import StockInsiders from "./StockInsiders";
import StockNews from "./StockNews";
import AnalystRatings from "./AnalystRatings";
import StockSurprises from "./StockSurprises";
import RowsButton from "../../RowsButton";
import ThemeButton from "../../ThemeButton";
import SurgePanel from "./SurgePanel";
import { formatVolume, readVolume } from "./volume";
import MonthPanel from "./MonthPanel";
import WeekPanel from "./WeekPanel";
import StockPage from "./StockPage";
import type { RowAction } from "../screener/StockTable";
import { useWatchlist } from "../screener/useWatchlist";
import { localDay } from "../screener/watchlist";
import { useStored } from "../screener/useStored";
import { cleanFilters, FILTERS_KEY } from "../screener/filters";
import {
  cleanScreenVisit, cleanSeen, newOnScreens, nextScreenVisit, SCREENS_BASE_KEY, SCREENS_KEY,
} from "../screener/screenVisit";
import { cleanWatchlist, HIDDEN_KEY, WATCHLIST_LIMIT } from "../screener/watchlist";
import HiddenPanel from "./HiddenPanel";
import NotesPanel from "./NotesPanel";
import WeekAheadPanel from "./WeekAheadPanel";
import WhatsNewPanel from "./WhatsNewPanel";
import { cleanVisit, nextVisit, VISIT_KEY, visitBaseline, visitNote } from "./visit";

const RELOAD_MS = 60_000;
const CLOCK_MS = 30_000;
// Covers a long weekend; older than this means the daily fetch has stopped.
const OLD_FUNDAMENTALS_MS = 4 * 86_400_000;
// The extra buttons need a note line; theirs is shown with the data source, once it is known.
const VISIT_SCREEN = { id: "visit", label: "Since last visit", baselineLabel: "Price at last visit (USD)" } as const;
const TABLE_SCREENS = [...CHANGE_SCREENS, VISIT_SCREEN];
const VIEWS = [
  ...TABLE_SCREENS.map((screen) => ({ ...screen, note: "" })),
  { id: "home", label: "My page", note: "" },
  { id: "news", label: "What’s new", note: "" },
  { id: "ahead", label: "Week ahead", note: "" },
  { id: "notes", label: "My notes", note: "" },
  { id: "hidden", label: "Hidden", note: "" },
  { id: "today", label: "Today", note: "" },
  { id: "dropped", label: "Removed", note: "" },
  { id: "time", label: "Time machine", note: "" },
  { id: "side", label: "Movers and watchlist", note: "" },
  { id: "gaps", label: "Gaps", note: "" },
  { id: "surge", label: "Unusual volume", note: "" },
  { id: "diary", label: "Close diary", note: "" },
  { id: "journal", label: "Journal", note: "" },
  { id: "highs", label: "Highs & lows", note: "" },
  { id: "backtest", label: "Backtest", note: "" },
  { id: "earnings", label: "Earnings", note: "" },
  { id: "streaks", label: "Streaks", note: "" },
  { id: "week", label: "Week movers", note: "" },
  { id: "month", label: "Month movers", note: "" },
  { id: "quarter", label: "Three-month movers", note: "" },
  { id: "screens", label: "Starter screens", note: "" },
  { id: "calm", label: "Calm or jumpy", note: "" },
  { id: "quiet", label: "Gone quiet", note: "" },
  { id: "score", label: "My score", note: "" },
  { id: "sector", label: "Sector", note: "" },
  { id: "trend", label: "Sector trends", note: "" },
  { id: "crosses", label: "20-day average", note: "" },
  { id: "plot", label: "Scatter plot", note: "" },
  { id: "mystery", label: "Mystery chart", note: "" },
  { id: "daily", label: "Stock of the day", note: "" },
  { id: "guess", label: "Up or down", note: "" },
  { id: "economy", label: "Economic calendar", note: "" },
  { id: "status", label: "Status", note: "" },
];
const HIGH_COLUMNS = [{ key: "from_high_pct", label: "From 52-week high (%)", numeric: true,
  about: "How far the price is below its highest of the past 52 weeks. The high is from Finnhub and the price from Public.com." }] as const;
// Listed after it in every layout saved before it existed.
const PEAK_COLUMN = { key: "from_peak_pct", label: "From 90-day high (%)", numeric: true,
  about: "How far the price is below its highest daily close of the past 90 days, restated for stock splits (from Alpaca). Each day counts its last collected price from Public.com, not its intraday high. It is a shorter and different measure than From 52-week high, which uses Finnhub's highest price of the year. A stock needs 5 saved days; one with gaps is compared over the days it has." } as const;
const ADDED_COLUMNS = [...HIGH_COLUMNS, PEAK_COLUMN] as const;
const BIGGEST_FIRST = { sortBy: "change_pct", sortDir: "desc" } as const;

async function fetchReference(): Promise<ReferenceRow[]> {
  const since = cacheGeneration();
  const result = await supabase.from("private_reference").select("symbol, name, sector");
  if (result.error) throw result.error;
  const rows = checkReference(result.data);
  if (rows.length > 0) saveCompanies(rows, Date.now(), since);
  return rows;
}

function keptReference(): ReferenceRow[] | undefined {
  try {
    return checkReference(savedCompanies(Date.now()));
  } catch {
    return undefined;
  }
}

async function loadPrivateData(): Promise<PrivateData> {
  const kept = keptReference();
  const [snapshot, fetched, days] = await Promise.all([
    supabase.from("latest_private_snapshot").select(
      "session_date, session_open, session_close, cutoff, symbol_count, fresh, missing, published_at, rows",
    ).maybeSingle(),
    kept ?? fetchReference(),
    supabase.from("private_collector_days").select("session_date, status"),
  ]);
  for (const result of [snapshot, days]) if (result.error) throw result.error;
  let data = buildPrivateData(snapshot.data, fetched, days.data);
  // A stock the saved copy does not know: ask again right away.
  const known = new Set(fetched.map((row) => row.symbol));
  if (kept && data.rows.some((row) => !known.has(row.symbol))) {
    data = buildPrivateData(snapshot.data, await fetchReference(), days.data);
  }
  return data;
}

/** Downloads market cap and P/E only when a newer set was published than the saved one. */
async function loadFundamentals(): Promise<unknown> {
  const since = cacheGeneration();
  const newest = await supabase.from("private_fundamentals").select("fetched_at")
    .order("fetched_at", { ascending: false }).limit(1);
  if (newest.error) return null;
  const stamp: unknown = newest.data[0]?.fetched_at;
  if (typeof stamp !== "string") return newest.data;
  const saved = savedFigures(stamp);
  if (readFundamentals(saved)) return saved;
  // Every column, so a database without the newest ones still shows the others.
  const result = await supabase.from("private_fundamentals").select("*");
  if (result.error) return null;
  if (readFundamentals(result.data)) saveFigures(stamp, result.data, since);
  return result.data;
}

/** The owner's S&P 500 screener, browsed in the browser from the latest private snapshot. */
export default function PrivateScreener({ title, signOut }: { title: ReactNode; signOut: ReactNode }) {
  const [prices, setData] = useState<PrivateData>();
  // Loaded on its own so a slow or missing view never holds back prices.
  const [fundamentals, setFundamentals] = useState<unknown>();
  // Optional too: without it no stock is marked.
  const [doubts, setDoubts] = useState<unknown>();
  // Optional too. Undefined while loading or when none are stored, null when the view could not be read.
  const [splits, setSplits] = useState<Splits | null>();
  const [splitsRead, setSplitsRead] = useState(false);
  // Every stored session's closes, null when unreadable. Earlier days do not change during a
  // session, so they are read once per session.
  const [closes, setCloses] = useState<{ session: string; days: Day[] | null }>();
  const closesRead = useRef<string>(undefined);
  // Raised by Reload, which also drops a read still on its way.
  const [closesAsked, setClosesAsked] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const today = easternDate(now);
  const splitText = useMemo(() => (splits ? splitNotes(splits, today) : undefined), [splits, today]);
  const peakSession = prices?.snapshot?.session_date;
  const peakDays = closes && closes.session === peakSession ? closes.days : undefined;
  // Without a current split list a split would read as a huge fall, so there is no figure.
  const peakSplits = splits && !splitsAreOld(splits, now) ? splits : undefined;
  useEffect(() => {
    const asked = `${peakSession} ${closesAsked}`;
    if (!peakSession || closesRead.current === asked) return;
    let current = true;
    const done = (days: Day[] | null) => {
      if (!current) return;
      // A failed read is tried again at the next reload.
      if (days) closesRead.current = asked;
      setCloses({ session: peakSession, days });
    };
    supabase.from("private_daily_closes").select("session_date, cutoff, closes").then(
      (result) => done(result.error ? null : readDailyCloses(result.data)),
      () => done(null),
    );
    return () => {
      current = false;
    };
  }, [peakSession, prices, closesAsked]);
  const data = useMemo(() => {
    let merged = prices && withDoubts(withFundamentals(prices, fundamentals === undefined ? [] : fundamentals), doubts);
    if (merged && peakSession && peakDays && peakSplits) {
      merged = { ...merged, rows: withPeak(merged.rows, peakDays, peakSplits, peakSession) };
    }
    return merged && splitText?.size
      ? { ...merged, rows: merged.rows.map((row) => ({ ...row, split_note: splitText.get(row.symbol) })) }
      : merged;
  }, [prices, fundamentals, doubts, splitText, peakSession, peakDays, peakSplits]);
  // Optional too. Undefined while loading, null when the view could not be read.
  const [baselines, setBaselines] = useState<Baselines | null>();
  // Optional as well. Undefined while loading, null when the view could not be read.
  const [volumeRows, setVolumeRows] = useState<unknown>();
  const [failedAt, setFailedAt] = useState<number>();

  const latestReload = useRef(0);
  const [picks, setPicks] = useState<Picks>(["", ""]);
  const [homePicks, updateHome, homeSaveFailed] = useStored(HOME_KEY, cleanHome);
  const [bigBoard, setBigBoard] = useState(false);
  const [plotChoice, setPlotChoice] = useState(FIRST_CHOICE);
  const [extraPicks, setExtraPicks] = useState<string[]>([]);
  const [visit, updateVisit, visitSaveFailed] = useStored(VISIT_KEY, cleanVisit);
  const visitBase = useMemo(() => visitBaseline(visit), [visit]);

  // Held once here, so the button's count follows an entry saved on a stock's page.
  const [entries, updateJournal, journalSaveFailed] = useStored(JOURNAL_KEY, cleanJournal);
  const journalDay = localDay(new Date(now));
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const journal = {
    entries, update: updateJournal, saveFailed: journalSaveFailed, today: journalDay, drafts,
    setDraft: (id: string, text: string) => setDrafts((current) => ({ ...current, [id]: text })),
  };
  const asking = entries.filter((entry) => isAsking(entry, journalDay)).length;
  // Held once here, so hiding on a stock's page empties every list at once.
  const [hiddenList, updateHidden, hiddenSaveFailed] = useStored(HIDDEN_KEY, cleanWatchlist);
  const hidden = useMemo(() => new Set(hiddenList), [hiddenList]);
  // Every list, board and chart reads these; a stock's page, the notes and the status read all of data.rows.
  const rows = useMemo(() => data?.rows.filter((row) => !hidden.has(row.symbol)) ?? [], [data, hidden]);

  const [savedFilters] = useStored(FILTERS_KEY, cleanFilters);
  const [screenBase, updateScreenBase] = useStored(SCREENS_BASE_KEY, cleanScreenVisit);
  const [screenLatest, updateScreenLatest] = useStored(SCREENS_KEY, cleanSeen);
  const figuresLoaded = fundamentals !== undefined && data?.fundamentals?.fetched_at != null;
  useEffect(() => {
    if (!data?.snapshot) return;
    updateScreenLatest((latest) => {
      let matches = latest;
      updateScreenBase((visit) => {
        const next = nextScreenVisit(visit, latest, data.rows, savedFilters, figuresLoaded, Date.now());
        matches = next.latest;
        return next.visit;
      });
      return matches;
    });
  }, [data, savedFilters, figuresLoaded, updateScreenBase, updateScreenLatest]);
  const joined = useMemo(
    () => newOnScreens(screenBase.base, screenLatest, savedFilters),
    [screenBase, screenLatest, savedFilters],
  );

  const views = asking === 0 ? VIEWS
    : VIEWS.map((item) => (item.id === "journal" ? { ...item, label: `Journal (${asking} due)`, due: asking } : item));
  const { watchlist, watched, groups, grouped, due, view, showView, toolbar, rowActions, resetKey } = useWatchlist(data?.rows.map((row) => row.symbol) ?? [], views,
    // The page opens on the picks, once there is one this version can show.
    homePicks.some((id) => BLOCKS.some((block) => block.id === id)) ? "home" : "all", hidden);
  const mine = useMemo(() => watchlist.filter((symbol) => !hidden.has(symbol)), [watchlist, hidden]);
  const changeScreen = TABLE_SCREENS.find((screen) => screen.id === view);
  const baseline = !changeScreen ? undefined : changeScreen.id === "visit" ? visitBase
    : baselineFor(baselines, changeScreen.id, data?.snapshot ?? null);

  // About half a megabyte, so it is fetched again only for a new snapshot or after a failure.
  const [history, setHistory] = useState<(Histories & { cutoff: string }) | null>();
  const historyFor = useRef<string>(undefined);
  const cutoff = prices?.snapshot?.cutoff;
  useEffect(() => {
    if (cutoff === undefined || historyFor.current === cutoff) return;
    historyFor.current = cutoff;
    const failed = () => {
      // A newer request owns the lines by now.
      if (historyFor.current !== cutoff) return;
      historyFor.current = undefined;
      setHistory(null);
    };
    supabase.from("private_price_history").select("symbol, session_date, today, week, week_days").then(async (result) => {
      const next = result.error ? null : readHistory(result.data);
      if (!next) return failed();
      // The view carries no cutoff: a sweep published since the prices were read would be in these lines.
      const latest = await supabase.from("latest_private_snapshot").select("cutoff").maybeSingle();
      if (historyFor.current !== cutoff) return;
      if (latest.data?.cutoff === cutoff) setHistory({ ...next, cutoff });
      else historyFor.current = undefined;
    }).then(undefined, failed);
    // `prices` is new after every reload, which is what retries a failed fetch.
  }, [cutoff, prices]);

  // What these views last read, so coming back from a stock's page shows them at once.
  const [kept] = useState(() => new Map<string, unknown>());
  // The stock page replaces the table, and closes when the view is switched.
  const [opened, setOpened] = useState<{ symbol: string; view: string; within?: string }>();
  if (opened && opened.view !== view) setOpened(undefined);
  const stock = opened?.view === view ? opened.symbol : undefined;
  // Set by "Back" alone, so switching views never pulls focus into the table.
  const returnTo = useRef<string>(undefined);
  useEffect(() => {
    if (stock || !returnTo.current) return;
    document.querySelector<HTMLElement>(returnTo.current)?.focus();
    returnTo.current = undefined;
  }, [stock]);
  const sinceClose = useMemo(
    () => data && sectorMoves(rows, baselines, data.snapshot),
    [data, rows, baselines],
  );
  const strength = useMemo(() => sinceClose && relativeStrength(rows, sinceClose), [rows, sinceClose]);

  // Optional too, and fetched like the price lines.
  const [moves, setMoves] = useState<Moves | null>();
  const movesFor = useRef<string>(undefined);
  useEffect(() => {
    if (cutoff === undefined || movesFor.current === cutoff) return;
    movesFor.current = cutoff;
    const failed = () => {
      if (movesFor.current !== cutoff) return;
      movesFor.current = undefined;
      setMoves(null);
    };
    supabase.from("private_move_baselines").select("symbol, cutoff, move, usual, samples").then((result) => {
      const next = result.error ? null : readMoves(result.data);
      if (!next) failed();
      else if (movesFor.current === cutoff) setMoves(next);
    }, failed);
  }, [cutoff, prices]);
  // The change views have no P/E column to stand beside.
  const middles = useMemo(
    () => (data?.fundamentals && !changeScreen ? sectorPes(rows) : undefined),
    [data, rows, changeScreen],
  );

  const session = prices?.snapshot?.session_date;
  const volumes = useMemo(
    () => (volumeRows === undefined ? undefined : readVolume(volumeRows, cutoff)),
    [volumeRows, cutoff],
  );
  // The same saved closes as the 90-day high above, no earlier than the split list covers.
  const closeDays = useMemo(() => {
    const from = splits ? splitsCoverFrom(splits) : "";
    return peakDays && peakDays.filter((day) => day.session_date >= from);
  }, [peakDays, splits]);
  // Without a current split list, a split would read as a crash, so there are no values.
  const splitRows = splits && !splitsAreOld(splits, now) ? splits.rows : undefined;
  const rsiValues = useMemo(
    () => (closeDays && splitRows && prices && session ? rsiBySymbol(closeDays, prices.rows, session, splitRows) : undefined),
    [closeDays, splitRows, prices, session],
  );
  // Saved sessions plus the one on screen.
  const savedDays = closeDays && session ? unbrokenDays(closeDays, session).length + 1 : 0;
  const ranges = useMemo(() => {
    const rows = data?.fundamentals?.rows;
    return rows && [...rows.values()].some((row) => row.week52_high !== null && row.week52_low !== null) ? rows : undefined;
  }, [data]);
  const actions = useMemo<RowAction[]>(() => {
    const of = (symbol: string) => history?.bySymbol.get(symbol);
    // Lines from another session than the shown prices would not be "today".
    const today = (symbol: string) => (history?.session_date === session ? of(symbol)?.today ?? [] : []);
    const week = (symbol: string) => of(symbol)?.week ?? [];
    const against: RowAction[] = strength ? ([["market", "vs S&P 500"], ["sector", "vs sector"]] as const).map(
      ([key, header]) => ({
        header,
        about: `The stock's change since the last close minus ${key === "market" ? "the median stock's" : "its sector's median stock's"}, in percentage points. Worked out from Public.com prices.`,
        afterPrice: true,
        text: ({ symbol }) => strengthText(strength.get(symbol)?.[key]),
        render: ({ symbol }) => <Strength value={strength.get(symbol)?.[key]} />,
      }),
    ) : [];
    // Moves of another sweep than the shown prices would not be the last five minutes.
    const moveOf = (symbol: string) =>
      (moves?.cutoff === Date.parse(cutoff ?? "") ? moves.bySymbol.get(symbol) : undefined);
    const lastMove: RowAction = {
      header: "Last 5 min",
      about: "The price change over the latest five minutes. ⚡ marks a move at least 3 times the stock's usual one over the last five sessions. Worked out from Public.com prices.",
      afterPrice: true,
      text: ({ symbol }) => moveText(moveOf(symbol)),
      render: ({ symbol }) => <LastMove move={moveOf(symbol)} />,
    };
    return [
      ...against,
      ...(moves ? [lastMove] : []),
      {
        header: "Today",
        about: "A line of today's collected prices, with the change from the first one, not the official open. From Public.com.",
        afterPrice: true,
        text: ({ symbol }) => changeText(today(symbol)),
        render: ({ symbol }) => <Sparkline label={`${symbol} price today`} values={today(symbol)} />,
      },
      {
        header: "5 days",
        about: "A line of the stored prices over up to five sessions, with the change across it. From Public.com.",
        afterPrice: true,
        text: ({ symbol }) => changeText(week(symbol)),
        render: ({ symbol }) => (
          <Sparkline label={`${symbol} price over five sessions`} values={week(symbol)} days={of(symbol)?.weekDays} width={130} />
        ),
      },
      // No stored range means no column.
      ...(rsiValues ? [{
        header: "RSI (14 days)",
        about: "The relative strength index, from 0 to 100: how large the recent rises were next to the recent falls. Above 70 is often called overbought (up a lot lately) and below 30 oversold (down a lot). It describes past prices and is not advice. It uses each saved session's last price and the price shown, adjusted for stock splits, and can differ from charts that use more history. Worked out from Public.com prices and Alpaca's split list.",
        afterPrice: true,
        text: ({ symbol }) => {
          const value = rsiValues.get(symbol);
          return value === undefined ? "" : rsiText(value);
        },
        render: ({ symbol }) => {
          const value = rsiValues.get(symbol);
          return value === undefined ? "—" : rsiText(value);
        },
      } satisfies RowAction] : []),
      ...(ranges ? [{
        header: "52-week range",
        about: "Where the price sits between the stock's 52-week low (0%) and high (100%). Both ends are from Finnhub.",
        afterPrice: true,
        text: ({ symbol, price }) => rangeText(price, ranges.get(symbol)?.week52_low ?? null, ranges.get(symbol)?.week52_high ?? null),
        render: ({ symbol, price }) => (
          <RangeBar symbol={symbol} price={price} low={ranges.get(symbol)?.week52_low ?? null}
            high={ranges.get(symbol)?.week52_high ?? null} />
        ),
      } satisfies RowAction] : []),
      // Without the view there is no column, rather than a column of dashes.
      ...(volumes ? [{
        header: "Volume",
        about: "Shares traded so far this session, during regular hours. From Public.com.",
        afterPrice: true,
        text: ({ symbol }) => String(volumes.get(symbol) ?? ""),
        render: ({ symbol }) => {
          const shares = volumes.get(symbol);
          return shares === undefined ? "—" : <span title={`${shares.toLocaleString("en-US")} shares`}>{formatVolume(shares)}</span>;
        },
      } satisfies RowAction] : []),
      ...(middles ? [{
        header: "P/E vs peers",
        about: "How far the stock's P/E is below or above the middle P/E of its sector's profitable companies. Worked out from Finnhub figures.",
        text: ({ pe_ratio, sector }) => peText(pe_ratio, middles.get(sector)),
        render: ({ pe_ratio, sector }) => peText(pe_ratio, middles.get(sector)),
      } satisfies RowAction] : []),
      // No column until a saved filter has something new.
      ...(joined.size > 0 ? [{
        header: "New on screen",
        about: "The saved filters this stock has joined since your last visit.",
        text: ({ symbol }) => joined.get(symbol)?.join(", ") ?? "",
        render: ({ symbol }) => (joined.has(symbol) ? <strong>New: {joined.get(symbol)!.join(", ")}</strong> : "—"),
      } satisfies RowAction] : []),
      ...rowActions,
    ];
  }, [history, session, moves, cutoff, strength, ranges, volumes, middles, rsiValues, joined, rowActions]);

  const reload = useCallback(() => {
    // Only the newest reload may update the page, so a slow older response can't
    // move prices backward or report an outage after a later success.
    const id = ++latestReload.current;
    loadPrivateData().then(
      (next) => {
        if (id !== latestReload.current) return;
        setData(next);
        setFailedAt(undefined);
        setNow(Date.now());
        const { snapshot } = next;
        if (snapshot) updateVisit((stored) => nextVisit(stored, snapshot, Date.now()));
      },
      () => {
        if (id === latestReload.current) setFailedAt(Date.now());
      },
    );
    loadFundamentals().then(
      (rows) => {
        if (id === latestReload.current) setFundamentals(rows);
      },
      () => {
        if (id === latestReload.current) setFundamentals(null);
      },
    );
    supabase.from("private_day_volume").select("cutoff, volumes").then(
      (result) => {
        if (id === latestReload.current) setVolumeRows(result.error ? null : result.data);
      },
      () => {
        if (id === latestReload.current) setVolumeRows(null);
      },
    );
    supabase.from("private_price_doubts").select("symbol, bar_start").then(
      (result) => {
        if (id === latestReload.current) setDoubts(result.error ? null : result.data);
      },
      () => {
        if (id === latestReload.current) setDoubts(null);
      },
    );
    supabase.from("private_splits").select("rows, fetched_at").maybeSingle().then(
      (result) => {
        if (id !== latestReload.current) return;
        const next = result.error ? undefined : readSplits(result.data);
        setSplits(next === undefined ? null : next ?? undefined);
        setSplitsRead(true);
      },
      () => {
        if (id !== latestReload.current) return;
        setSplits(null);
        setSplitsRead(true);
      },
    );
    supabase.from("private_change_baselines").select("screen, session_date, cutoff, rows").then(
      (result) => {
        if (id === latestReload.current) setBaselines(result.error ? null : readBaselines(result.data));
      },
      () => {
        if (id === latestReload.current) setBaselines(null);
      },
    );
  }, [updateVisit]);

  useEffect(() => {
    reload();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") reload();
    }, RELOAD_MS);
    // Labels age with the clock even while the store is unreachable.
    const clock = setInterval(() => setNow(Date.now()), CLOCK_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") reload();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      clearInterval(clock);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [reload]);

  const fetchPage = useCallback<FetchPage>(async (_signal, query) => {
    const all = rows;
    const shown = view === "watchlist" ? all.filter((row) => new Set(grouped).has(row.symbol))
      : changeScreen ? withChange(all, baseline) : all;
    // Due stocks go first across every page, keeping the table's sort within each part.
    const whole = view === "watchlist" ? browseRows(shown, { ...query, offset: 0, limit: shown.length }) : undefined;
    const page = whole ? {
      ...whole,
      items: whole.items.sort((a, b) => Number(due.includes(b.symbol)) - Number(due.includes(a.symbol)))
        .slice(query.offset, query.offset + query.limit),
    } : browseRows(shown, query);
    return {
      ...page,
      limit: query.limit,
      offset: query.offset,
      provenance: "private-snapshot",
      source_name: "Public.com 1-minute bars (private)",
      as_of: data?.snapshot?.cutoff ?? null,
      stale: null,
      currency: "USD",
    };
  }, [data, rows, grouped, due, view, changeScreen, baseline]);

  const bigBoardButton = <button type="button" onClick={() => {
    setBigBoard(true);
    // Refused full screen still shows the board, filling the window.
    document.documentElement.requestFullscreen?.().catch(() => {});
  }}>Big board</button>;

  const unavailable = failedAt !== undefined && (
    <p role="alert">
      Private data is unavailable right now (last error {formatDay(easternDate(failedAt))}{" "}
      {formatTime(failedAt)}).{data ? " Showing the last prices that loaded." : ""}
    </p>
  );

  if (!data) {
    return (
      <section aria-labelledby="stocks-heading">
        <header className="app-header">
          {title}
          <div className="header-actions"><ThemeButton /><RowsButton />{signOut}</div>
        </header>
        <h2 id="stocks-heading">Stocks</h2>
        {unavailable || <p role="status">Loading private prices…</p>}
        {failedAt !== undefined && <button type="button" onClick={reload}>Try again</button>}
        {/* What this browser keeps needs no prices to be read, answered or backed up. */}
        {failedAt !== undefined && <>
          <BackupPanel />
          <JournalPanel rows={[]} journal={journal} onOpen={() => {}} />
        </>}
      </section>
    );
  }

  const freshness = describeFreshness(now, data.snapshot, data.days);
  const market = describeMarket(now);
  const snapshot = data.snapshot;
  const fetched = data.fundamentals?.fetched_at;
  const oldFundamentals = fetched != null && now - Date.parse(fetched) > OLD_FUNDAMENTALS_MS;
  const fundamentalsNote = fundamentals === undefined
    ? "Loading market cap, P/E and dividend yield…"
    : !data.fundamentals
    ? "Market cap, P/E and dividend yield are unavailable right now."
    : fetched
    ? `Market cap, P/E and dividend yield from Finnhub, fetched ${formatDay(easternDate(Date.parse(fetched)))}.`
    : "Market cap, P/E and dividend yield have not been loaded yet.";
  // Old prices are said outside "Details", where they can't be missed.
  const freshnessWarns = freshness.stale || freshness.previousSession;
  const freshnessNote = (
    <p className={freshness.stale ? "freshness warning" : "freshness"} role={freshness.stale ? "alert" : undefined}>
      {freshness.message}
    </p>
  );
  const fundamentalsMissing = fundamentals !== undefined && !fetched;
  const dates = datesWarning(easternDate(now));
  const peakEarlier = peakDays && peakSession ? earlierDays(peakDays, peakSession, peakSplits) : undefined;
  const peakCount = peakEarlier?.length;
  const peakNote = peakDays === null ? "is unavailable right now: the saved daily prices could not be read."
    : splits === null ? "is unavailable: stock splits could not be checked."
    : splitsRead && !splits ? "is unavailable until a stock split list is stored."
    : splits && !peakSplits ? "is unavailable while the stock split list is old."
    : peakCount === undefined ? undefined
    : peakCount < MIN_SESSIONS
    ? `has not enough days yet: it needs ${MIN_SESSIONS} earlier trading days, and ${peakCount} ${peakCount === 1 ? "is" : "are"} saved.`
    : !coversWindow(peakEarlier!, peakSession!)
    ? `covers only ${peakCount} saved trading days so far, not yet a full 90 days.`
    : undefined;
  const sourceNote = (
    <div className="private-source">
      <header className="app-header">
        {title}
        <p className="market-line">
          {market && <>
            <span aria-hidden="true" className={market.startsWith("Market open") ? "gain" : undefined}>● </span>
            {market}{" "}
          </>}
          {snapshot && <>
            Prices as of <time dateTime={snapshot.cutoff}>{formatDay(snapshot.session_date)} {formatTime(snapshot.cutoff)}</time>,
            {" "}{snapshot.symbol_count - snapshot.missing} of {snapshot.symbol_count} prices.
          </>}
        </p>
        <details className="source-details">
          <summary>Details</summary>
          <p>
            Data source: Public.com 1-minute bars (private).
            {snapshot && <> Published {formatTime(snapshot.published_at)}.</>}
          </p>
          {!freshnessWarns && freshnessNote}
          {!fundamentalsMissing && !oldFundamentals && <p>
            {fundamentalsNote}{fetched ? " The 52-week figures are from the same fetch." : ""}
          </p>}
          {middles && <p>
            P/E vs peers: how far the stock’s P/E is below or above the middle P/E of the profitable companies in its
            sector. A company with no profit is not compared.
          </p>}
          {volumes && volumes.size > 0 &&
            <p>Volume is shares traded so far this session, from Public.com's regular-hours one-minute bars.</p>}
          {history && <p>Price lines use collected prices. Today starts at the first one, not the official open.</p>}
          {sinceClose && <p>
            vs S&P 500 and vs sector: each stock’s change since the last close, {formatDay(sinceClose.close.session_date)}{" "}
            {formatTime(sinceClose.close.cutoff)}, minus the median stock’s, in percentage points. The median is not the
            cap-weighted index.
          </p>}
          {moves && <p>⚡ marks a 5-minute move at least 3 times that stock’s usual one over the last five sessions.</p>}
        </details>
        <div className="header-actions">
          {bigBoardButton}
          <BackupPanel />
          <ThemeButton />
          <RowsButton />
          {signOut}
        </div>
      </header>
      <IndexStrip now={now} reloaded={prices} />
      {freshnessWarns && freshnessNote}
      {(fundamentalsMissing || oldFundamentals) && <p className={oldFundamentals ? "freshness warning" : undefined}>
        {fundamentalsNote}{oldFundamentals ? " These values are old; the daily fetch may have stopped." : ""}
      </p>}
      {!snapshot && data.referenceCount === 0 && (
        <p>No private data is visible to this account yet. The owner account sees data once the stock list and the first snapshot are loaded.</p>
      )}
      {rows.some((row) => row.doubted) && <p>
        “Second source differs”: at this stock’s latest check today, Public.com’s close was more than 1% away from
        Alpaca’s for the same minute. Only a few stocks are checked at a time, so an unmarked price is not verified.
      </p>}
      {/* Above every view, because any of them can compare prices across a split. */}
      {splitText && splitText.size > 0 && rows.some((row) => row.split_note) && <p className="freshness warning">
        Stock splits: {rows.filter((row) => row.split_note).map((row) => `${row.symbol} ${row.split_note}`).join("; ")}.
        Price changes across a split are not adjusted, so it can look like a huge drop or jump; only “From 90-day high” is
        restated. From Alpaca.
      </p>}
      {splits && splitsAreOld(splits, now) && <p className="freshness warning">
        The stock split list is old; a newer split may be missing.
      </p>}
      {splits === null && <p>Stock split warnings are unavailable right now.</p>}
      {dates && <p className="freshness warning">{dates}</p>}
      {peakNote && (view === "all" || view === "watchlist") && !stock && <p>“From 90-day high” {peakNote}</p>}
      {history === null && <p>Price lines are unavailable right now.</p>}
      {volumes === null && <p>Volume is unavailable right now.</p>}
      {closeDays === null && <p>Saved daily prices are unavailable right now, so there is no RSI column.</p>}
      {closeDays && !splitRows && <p>RSI (overbought and oversold) needs a current stock split list, so there is no RSI column.</p>}
      {rsiValues && savedDays < RSI_PRICES && <p>
        Not enough days yet for RSI (overbought and oversold): it needs {RSI_PRICES} days of saved prices, and{" "}
        {savedDays} {savedDays === 1 ? "is" : "are"} saved so far, counting today.
      </p>}
      {volumes && volumes.size === 0 && <p>Volume has not been collected for this snapshot.</p>}
      {baselines !== undefined && snapshot && !sinceClose && <p>Relative strength is unavailable right now.</p>}
      {moves === null && <p>Unusual-move flags are unavailable right now.</p>}
      {hiddenList.length > 0 && <p>
        {hiddenList.length === 1 ? "1 stock is" : `${hiddenList.length} stocks are`} hidden from the lists.{" "}
        <button type="button" onClick={() => showView("hidden")}>See hidden stocks</button>
      </p>}
      {hiddenSaveFailed && <p role="alert">This browser wouldn't save your hidden stocks. They will return when you reload.</p>}
      {unavailable}
    </div>
  );
  // What the change views' numbers are compared with, under the menu that picked the view.
  const comparisonNote = changeScreen?.id === "visit" ? <p>
    {baseline && snapshot ? visitNote(baseline, snapshot.cutoff)
      : "This browser has no earlier visit to compare with yet. Come back later to see what moved."}
    {visitSaveFailed && " This browser would not save this visit, so the next one cannot compare with it."}
  </p> : changeScreen && <p>{baseline ? changeNote(changeScreen.id, baseline)
    : baselines === undefined ? "Loading comparison prices…"
    : baselines === null ? "Comparison prices are unavailable right now."
    : "There are no comparison prices for this view yet."}</p>;

  const movers = view === "all" ? baselineFor(baselines, "movers", snapshot) : undefined;

  const daily = view === "daily" ? dailySymbol(rows.map((row) => row.symbol), easternDate(now)) : undefined;
  // Saved-filter news, only for stocks still listed.
  const newRows = rows.filter((row) => joined.has(row.symbol));
  const newNote = (view === "all" || view === "watchlist") && !stock && newRows.length > 0 && <p className="new-on-screens">
    New on your saved filters since your last visit:{" "}
    {newRows.map((row, at) => <span key={row.symbol}>
      {at > 0 && "; "}
      <button type="button" className="symbol-link" data-symbol={row.symbol}
        onClick={() => setOpened({ symbol: row.symbol, view, within: ".new-on-screens" })}>{row.symbol}</button>
      {" "}({joined.get(row.symbol)!.join(", ")})
    </span>)}
  </p>;
  const shown = stock ?? daily;
  const stockPage = shown && <StockPage symbol={shown} rows={data.rows} snapshot={snapshot} baselines={baselines}
    hidden={hidden} onHide={(hide) => updateHidden((current) => cleanWatchlist(
      hide ? [...current, shown] : current.filter((symbol) => symbol !== shown),
    ))} hideFull={hiddenList.length >= WATCHLIST_LIMIT}
    // Lines from another session than the shown prices would not be "today".
    history={history && {
      today: history.session_date === session ? history.bySymbol.get(shown)?.today ?? [] : [],
      week: history.bySymbol.get(shown),
    }}
    journal={journal}
    splits={splits}
    now={now}
    reloaded={prices}
    onBack={stock ? () => {
      // Within the list it was opened from, when a view shows the stock twice.
      returnTo.current = `${opened?.within ?? ""} [data-symbol="${stock}"]`;
      setOpened(undefined);
    } : undefined} />;

  return <>
    {bigBoard && <BigBoard rows={rows} baselines={baselines} snapshot={snapshot} freshness={freshness}
      unavailable={failedAt !== undefined} onClose={() => setBigBoard(false)} />}
    <Screener addedColumns={ADDED_COLUMNS} fetchPage={fetchPage} sourceNote={sourceNote} onReload={() => {
      // Pressing Reload also reads the saved closes again, as after loading past days.
      setClosesAsked((count) => count + 1);
      reload();
    }} toolbar={<>{toolbar}{comparisonNote}{newNote}
      <EmailWatchlist watchlist={mine} shown={view === "watchlist"} /></>}
    onSymbol={(symbol) => setOpened({ symbol, view })}
    board={view === "all" && !stock ? (sector, onSector) => <>
      <MarketPulse rows={rows} baselines={baselines} snapshot={snapshot} history={history} />
      <SectorStrip rows={rows} baselines={baselines} snapshot={snapshot} sector={sector} onSector={onSector} />
      <StockBlocks rows={rows} baselines={baselines} history={history} snapshot={snapshot} sector={sector} />
      {movers && <MoversBoard rows={withChange(rows, movers)} note={changeNote("movers", movers)} />}
    </> : view === "watchlist" && !stock ? sinceClose && snapshot && <GroupMoves groups={groups} moves={sinceClose}
      symbols={rows.flatMap(({ symbol }) => watchlist.includes(symbol) ? symbol : [])} cutoff={snapshot.cutoff} />
      : view === "visit" && visitBase && snapshot && visitBase.cutoff !== snapshot.cutoff
      ? <MoversBoard rows={withChange(rows, visitBase)} note="Biggest moves since your last visit" />
      : undefined}
    rowActions={actions} resetKey={resetKey}
    panel={(shown && <>
      {daily && <p>
        Stock of the day, {formatDay(easternDate(now))}: one company to learn about. It changes at midnight
        Eastern time, and every company gets a turn before any repeats unless the list changes. It is not a recommendation.
      </p>}
      {stockPage}<CompanyInfo symbol={shown} /><AnalystRatings symbol={shown} now={now} /><StockNews symbol={shown} now={now} />
      <StockSurprises symbol={shown} now={now} />
      <StockFilings symbol={shown} now={now} />
      <StockInsiders symbol={shown} now={now} />
    </>) || (view === "compare" ? <Compare rows={rows} picks={picks} onPick={setPicks}
      chart={(first) => <OverlayChart rows={rows} first={first} extras={extraPicks} onExtras={setExtraPicks}
        cutoff={snapshot?.cutoff} />} />
      : view === "side" ? <SideBySide rows={rows} baseline={baselineFor(baselines, "movers", snapshot)}
        loading={baselines === undefined} watched={watched} onOpen={(symbol, within) => setOpened({ symbol, view, within })} />
      : view === "mystery" ? <MysteryPanel rows={rows} />
      : view === "time" ? <TimeMachine rows={rows} baselines={baselines} snapshot={snapshot} history={history} />
      : view === "guess" ? <GuessPanel rows={rows} now={now} cutoff={snapshot?.cutoff} />
      : view === "home" ? <HomePanel rows={rows} history={history} snapshot={snapshot} baselines={baselines}
        days={data.days} moves={moves} hidden={hidden} picks={homePicks} update={updateHome} saveFailed={homeSaveFailed}
        watched={watched} now={now} reloaded={prices} onOpen={(symbol, within) => setOpened({ symbol, view, within })} />
      : view === "news" ? <WhatsNewPanel symbols={mine} kept={kept} now={now} reloaded={prices}
        onOpen={(symbol, within) => setOpened({ symbol, view, within })} />
      : view === "ahead" ? <WeekAheadPanel symbols={mine} rows={rows} kept={kept} now={now} reloaded={prices}
        onOpen={(symbol, within) => setOpened({ symbol, view, within })} />
      : view === "notes" ? <NotesPanel rows={data.rows} journal={journal.entries}
        onOpen={(symbol, within) => setOpened({ symbol, view, within })} />
      : view === "hidden" ? <HiddenPanel hidden={hiddenList} rows={data.rows}
        onShow={(symbol) => updateHidden((current) => current.filter((other) => other !== symbol))} />
      : view === "today" ? <TodayPanel rows={rows} history={history} snapshot={snapshot} baselines={baselines} days={data.days}
        moves={moves} />
      : view === "gaps" ? <GapsPanel rows={rows} baselines={baselines} snapshot={snapshot} />
      : view === "surge" ? <SurgePanel rows={rows} snapshot={snapshot} reloaded={prices} />
      : view === "sector" ? <SectorPage rows={rows} baselines={baselines} snapshot={snapshot} />
      : view === "trend" ? <SectorTrendPanel rows={rows} session={snapshot?.session_date} cutoff={snapshot?.cutoff} splits={splits} now={now} />
      : view === "crosses" ? <CrossesPanel rows={rows} snapshot={snapshot} />
      : view === "diary" ? <DiaryPanel />
      : view === "dropped" ? <DroppedPanel rows={rows} watched={new Set([...watched, ...hidden])} />
      : view === "journal" ? <JournalPanel rows={data.rows} journal={journal}
        onOpen={(symbol, within) => setOpened({ symbol, view, within })} />
      : view === "status" ? <StatusPanel data={data} now={now} reloaded={prices} volumes={volumes}
        lines={history === undefined ? undefined : history !== null} />
      : view === "highs" ? <HighsPanel rows={rows} history={history} snapshot={snapshot} />
      : view === "backtest" ? <BacktestPanel rows={rows} cutoff={snapshot?.cutoff} />
      : view === "economy" ? <EconomyPanel now={now} />
      : view === "earnings" ? <EarningsPanel rows={rows} hidden={hidden} now={now} reloaded={prices} />
      : view === "streaks" ? <StreaksPanel rows={rows} history={history} snapshot={snapshot} days={data.days} />
      : view === "week" ? <WeekPanel rows={rows} history={history} sessionDate={session} />
      : view === "month" || view === "quarter" ? <MonthPanel rows={rows} splits={splits} sessionDate={session}
        cutoff={snapshot?.cutoff} span={view === "month" ? 30 : 90} now={now} />
      : view === "screens" ? <StarterScreens rows={rows} baselines={baselines} snapshot={snapshot}
        hasFundamentals={fetched != null} />
      : view === "calm" ? <CalmPanel rows={rows} history={history} snapshot={snapshot} />
      : view === "quiet" ? <QuietPanel rows={rows} hidden={hidden} cutoff={snapshot?.cutoff} now={now} />
      : view === "score" ? <ScorePanel rows={rows} baselines={baselines} snapshot={snapshot}
        fundamentalsLoaded={data.fundamentals !== null && fundamentals !== undefined} />
      : view === "plot" ? <ScatterPanel rows={rows} baselines={baselines} snapshot={snapshot} volumes={volumes}
        fundamentals={fundamentals === undefined ? undefined : data.fundamentals !== null}
        choice={plotChoice} onChoice={setPlotChoice} onOpen={(symbol) => setOpened({ symbol, view })} />
      : undefined)}
    baselineLabel={changeScreen?.baselineLabel} defaultSort={changeScreen && BIGGEST_FIRST} />
  </>;
}
