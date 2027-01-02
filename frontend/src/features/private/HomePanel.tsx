import { useState, type ReactNode } from "react";
import MoversBoard from "../screener/MoversBoard";
import CalmPanel from "./CalmPanel";
import { baselineFor, changeNote, withChange } from "./changes";
import CrossesPanel from "./CrossesPanel";
import DiaryPanel from "./DiaryPanel";
import EarningsPanel from "./EarningsPanel";
import GapsPanel from "./GapsPanel";
import HighsPanel from "./HighsPanel";
import { movePickUp, togglePick } from "./home";
import MarketPulse from "./MarketPulse";
import SectorStrip from "./SectorStrip";
import { sectorMoves } from "./sectors";
import SideBySide from "./SideBySide";
import StockBlocks from "./StockBlocks";
import StreaksPanel from "./StreaksPanel";
import { LISTS, useHeld, type TodayProps } from "./TodayPanel";
import WeekPanel from "./WeekPanel";

/** What "My page" needs beyond the lists of the "Today" view. */
interface ExtraProps {
  watched: ReadonlySet<string>;
  hidden: ReadonlySet<string>;
  now: number;
  /** A new object after every page reload. */
  reloaded: object | undefined;
  onOpen: (symbol: string, within: string) => void;
}

type BlockProps = TodayProps & ExtraProps & { sector: string; onSector: (sector: string) => void };

interface Block {
  id: string;
  label: string;
  kind: "Charts" | "Lists";
  render: (props: BlockProps) => ReactNode;
}

/** A chart that draws nothing without the last close says why instead. */
function sinceClose({ rows, baselines, snapshot }: BlockProps, chart: ReactNode) {
  if (baselines === undefined) return <p role="status">Loading comparison prices…</p>;
  return sectorMoves(rows, baselines, snapshot) ? chart
    : <p role="status">There is no last close to compare with right now.</p>;
}

// Each block fetches its own data only once it is picked. A new "Today" list appears here by itself;
// any other new view is one line.
export const BLOCKS: readonly Block[] = [
  { id: "pulse", label: "Market pulse", kind: "Charts",
    render: (p) => sinceClose(p, <MarketPulse rows={p.rows} baselines={p.baselines} snapshot={p.snapshot} history={p.history} />) },
  { id: "sectors", label: "Sector strip", kind: "Charts",
    render: (p) => sinceClose(p, <SectorStrip rows={p.rows} baselines={p.baselines} snapshot={p.snapshot}
      sector={p.sector} onSector={p.onSector} />) },
  { id: "blocks", label: "Stock blocks", kind: "Charts",
    render: (p) => <StockBlocks rows={p.rows} baselines={p.baselines} history={p.history} snapshot={p.snapshot}
      sector={p.sector} startOpen /> },
  { id: "movers", label: "Mover tiles", kind: "Charts",
    render: (p) => {
      const movers = baselineFor(p.baselines, "movers", p.snapshot);
      return movers ? <MoversBoard rows={withChange(p.rows, movers)} note={changeNote("movers", movers)} />
        : <p role="status">{p.baselines === undefined ? "Loading comparison prices…" : "Mover tiles are unavailable right now."}</p>;
    } },
  { id: "side", label: "Movers and watchlist", kind: "Lists",
    render: (p) => <SideBySide rows={p.rows} baseline={baselineFor(p.baselines, "movers", p.snapshot)}
      loading={p.baselines === undefined} watched={p.watched} onOpen={p.onOpen} /> },
  { id: "gaps", label: "Gaps", kind: "Lists",
    render: (p) => <GapsPanel rows={p.rows} baselines={p.baselines} snapshot={p.snapshot} /> },
  { id: "highs", label: "Highs & lows", kind: "Lists",
    render: (p) => <HighsPanel rows={p.rows} history={p.history} snapshot={p.snapshot} /> },
  { id: "week", label: "Week movers", kind: "Lists",
    render: (p) => <WeekPanel rows={p.rows} history={p.history} sessionDate={p.snapshot?.session_date} /> },
  { id: "streaks", label: "Streaks", kind: "Lists",
    render: (p) => <StreaksPanel rows={p.rows} history={p.history} snapshot={p.snapshot} days={p.days} /> },
  { id: "calm", label: "Calm or jumpy", kind: "Lists",
    render: (p) => <CalmPanel rows={p.rows} history={p.history} snapshot={p.snapshot} /> },
  { id: "crosses", label: "20-day average", kind: "Lists",
    render: (p) => <CrossesPanel rows={p.rows} snapshot={p.snapshot} /> },
  { id: "earnings", label: "Earnings", kind: "Lists",
    render: (p) => <EarningsPanel rows={p.rows} hidden={p.hidden} now={p.now} reloaded={p.reloaded} /> },
  { id: "diary", label: "Close diary", kind: "Lists", render: () => <DiaryPanel /> },
  ...LISTS.map(({ id, label, List }): Block => ({
    id, label, kind: "Lists", render: (p) => <div className="gaps"><div><List {...p} /></div></div>,
  })),
];

/** Replaces the main table with the picked lists and charts. */
export default function HomePanel({ picks, update, saveFailed, watched, hidden, now, reloaded, onOpen, ...today }: {
  picks: readonly string[];
  update: (change: (current: string[]) => string[]) => void;
  saveFailed: boolean;
} & TodayProps & ExtraProps) {
  const held = useHeld(today);
  const [sector, setSector] = useState("");
  const blocks = picks.flatMap((id) => BLOCKS.find((block) => block.id === id) ?? []);
  const shown = blocks.map(({ id }) => id);
  // Open until something is picked, then left as the person set it.
  const [choosing, setChoosing] = useState(shown.length === 0);
  // A pressed sector is dropped with the strip, so nothing stays filtered out of sight.
  if (sector && !shown.includes("sectors")) setSector("");
  const props = { ...held, watched, hidden, now, reloaded, onOpen, sector, onSector: setSector };

  return (
    <div className="home">
      {blocks.length === 0 && <p>Nothing picked yet. Tick the lists and charts you want to see when the page opens.</p>}
      <details className="panel" open={choosing} onToggle={(event) => setChoosing(event.currentTarget.open)}>
        <summary>Choose what’s here</summary>
        <p>
          This browser remembers your picks. With at least one, the page opens here; a new pick goes to the bottom.
        </p>
        {(["Charts", "Lists"] as const).map((kind) => (
          <fieldset key={kind}>
            <legend>{kind}</legend>
            {BLOCKS.filter((block) => block.kind === kind).map(({ id, label }) => (
              <label key={id}>
                <input type="checkbox" checked={picks.includes(id)}
                  onChange={() => update((current) => togglePick(current, id))} />{" "}
                {label}
              </label>
            ))}
          </fieldset>
        ))}
      </details>
      {saveFailed && <p role="alert">This browser wouldn't save your picks. They will reset when you reload.</p>}
      {blocks.map(({ id, label, render }, at) => (
        <section key={id} className="home-block" aria-labelledby={`home-${id}`}>
          <div className="home-head">
            <h3 id={`home-${id}`}>{label}</h3>
            {/* aria-disabled, so a block that reaches the top keeps keyboard focus on its button. */}
            {blocks.length > 1 && <button type="button" aria-label={`Move up ${label}`} aria-disabled={at === 0}
              onClick={() => update((current) => movePickUp(current, id, shown))}>
              Move up
            </button>}
          </div>
          {render(props)}
        </section>
      ))}
    </div>
  );
}
