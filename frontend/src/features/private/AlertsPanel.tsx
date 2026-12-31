// The owner's price levels. They are stored in private storage, because the collector has to
// read them. The watchlist is stored only if the owner adds it to the morning email.
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { supabase } from "./client";

interface Level {
  symbol: string;
  above: number | null;
  below: number | null;
  /** A move in a day, in percent. Absent until its migration is applied. */
  move?: number | null;
  /** Alert on a move far bigger than usual for the stock. Absent until its migration is applied. */
  unusual?: boolean;
}

interface Limits {
  quiet_start: string | null;
  quiet_end: string | null;
  daily_limit: number | null;
}

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const TOP = 1_000_000_000;

function readLevels(value: unknown): Level[] | null {
  if (!Array.isArray(value)) return null;
  const level = (entry: unknown) => entry === null || (typeof entry === "number" && Number.isFinite(entry));
  const good = value.every((row: Level) => row && typeof row.symbol === "string" && level(row.above) && level(row.below) &&
    (row.move === undefined || level(row.move)) && (row.unusual === undefined || typeof row.unusual === "boolean"));
  return good ? [...value as Level[]].sort((a, b) => a.symbol.localeCompare(b.symbol)) : null;
}

const describe = ({ above, below, move, unusual }: Level) => [
  above !== null && `at or above ${usd.format(above)}`,
  below !== null && `at or below ${usd.format(below)}`,
  typeof move === "number" && `a move of ${move}% in a day`,
  unusual && "a move far bigger than usual",
].filter(Boolean).join(" or ");

function readLimits(value: unknown): Limits | null {
  const row = (Array.isArray(value) ? value[0] : undefined) as Limits | undefined;
  const time = (entry: unknown) => entry === null || typeof entry === "string";
  const count = row && (row.daily_limit === null || typeof row.daily_limit === "number");
  return row && count && time(row.quiet_start) && time(row.quiet_end) ? row : null;
}

function readSectorMove(value: unknown): number | null | undefined {
  const move = (Array.isArray(value) ? value[0] as { sector_move?: unknown } | undefined : undefined)?.sector_move;
  return move === null || typeof move === "number" ? move : undefined;
}

/** An empty box is no level; anything else must be a positive price. */
function parse(text: string): number | null | undefined {
  if (!text.trim()) return null;
  const value = Number(text);
  return value > 0 && value < TOP ? value : undefined;
}

/** An empty box is no percent; anything else must be above 0 and below 1000. */
function parsePercent(text: string): number | null | undefined {
  const value = parse(text);
  return typeof value === "number" && value >= 1000 ? undefined : value;
}

/** Sets a level on a watched ticker and lists every level that is set. */
export default function AlertsPanel({ watched }: { watched: readonly string[] }) {
  // Undefined while loading, null when the view could not be read.
  const [levels, setLevels] = useState<Level[] | null>();
  const [symbol, setSymbol] = useState("");
  const [above, setAbove] = useState("");
  const [below, setBelow] = useState("");
  const [move, setMove] = useState("");
  // False until the database has the percent column.
  const [moves, setMoves] = useState(false);
  const [unusual, setUnusual] = useState(false);
  // False until the database has the unusual-move column.
  const [unusualMoves, setUnusualMoves] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  // Undefined while loading, null when the view could not be read.
  const [limits, setLimits] = useState<Limits | null>();
  const [from, setFrom] = useState("");
  const [until, setUntil] = useState("");
  const [most, setMost] = useState("");
  const [limitNote, setLimitNote] = useState("");
  // Read on its own, so a project without this column keeps the rest of the panel.
  // Undefined while loading, null when it could not be read.
  const [sectorSaved, setSectorSaved] = useState<boolean | null>();
  const [sectorMove, setSectorMove] = useState("");
  const [sectorNote, setSectorNote] = useState("");
  const picker = useRef<HTMLSelectElement>(null);
  const latest = useRef(0);

  const load = useCallback(async () => {
    const id = ++latest.current;
    let next: Level[] | null = null;
    let columns = ["symbol", "above", "below", "move", "unusual"];
    try {
      let result = await supabase.from("private_price_alerts").select(columns.join(", "));
      // 42703: no such column, so its migration is not applied yet. Newest first.
      while (result.error?.code === "42703" && columns.length > 3) {
        columns = columns.slice(0, -1);
        result = await supabase.from("private_price_alerts").select(columns.join(", "));
      }
      if (!result.error) next = readLevels(result.data);
    } catch {
      // Shown as unavailable.
    }
    if (id !== latest.current) return;
    setLevels(next);
    setMoves(columns.includes("move"));
    setUnusualMoves(columns.includes("unusual"));
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    async function read() {
      let next: Limits | null = null;
      try {
        const result = await supabase.from("private_alert_settings").select("quiet_start, quiet_end, daily_limit");
        if (!result.error) next = readLimits(result.data);
      } catch {
        // Shown as unavailable.
      }
      setLimits(next);
      setFrom(next?.quiet_start?.slice(0, 5) ?? "");
      setUntil(next?.quiet_end?.slice(0, 5) ?? "");
      setMost(next?.daily_limit?.toString() ?? "");
    }
    void read();
  }, []);

  useEffect(() => {
    async function read() {
      let next: number | null | undefined;
      try {
        const result = await supabase.from("private_alert_settings").select("sector_move");
        if (!result.error) next = readSectorMove(result.data);
      } catch {
        // Shown as unavailable.
      }
      setSectorSaved(next === undefined ? null : true);
      setSectorMove(next?.toString() ?? "");
    }
    void read();
  }, []);

  async function saveSectorMove(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const move = sectorMove.trim() ? Number(sectorMove) : null;
    if (move !== null && !(move > 0 && move <= 50)) {
      return setSectorNote("Enter a percent above 0, up to 50, or leave it empty.");
    }
    setBusy(true);
    setSectorNote("");
    let saved = false;
    try {
      saved = !(await supabase.from("private_alert_settings").update({ sector_move: move }).eq("id", true)).error;
    } catch {
      // Reported below.
    }
    const done = move === null ? "Sector alerts are off." : "Sector alert saved.";
    setSectorNote(saved ? done : "The sector alert wasn't saved. Try again.");
    setBusy(false);
  }

  async function saveLimits(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const limit = most.trim() ? Number(most) : null;
    if (!from !== !until || (from && from === until)) {
      return setLimitNote("Enter two different quiet times, or leave both empty.");
    }
    if (limit !== null && !(Number.isInteger(limit) && limit >= 1 && limit <= 500)) {
      return setLimitNote("Enter a whole number from 1 to 500, or leave it empty.");
    }
    setBusy(true);
    setLimitNote("");
    let saved = false;
    try {
      saved = !(await supabase.from("private_alert_settings")
        .update({ quiet_start: from || null, quiet_end: until || null, daily_limit: limit })
        .eq("id", true)).error;
    } catch {
      // Reported below.
    }
    setLimitNote(saved ? "Alert limits saved." : "The alert limits weren't saved. Try again.");
    setBusy(false);
  }

  const choices = [...new Set([...watched, ...(levels ?? []).map((row) => row.symbol)])].sort();

  function pick(next: string) {
    const saved = levels?.find((row) => row.symbol === next);
    setSymbol(next);
    setAbove(saved?.above?.toString() ?? "");
    setBelow(saved?.below?.toString() ?? "");
    setMove(saved?.move?.toString() ?? "");
    setUnusual(saved?.unusual ?? false);
    setNote("");
  }

  async function write(run: () => PromiseLike<{ error: unknown }>, done: string, failed: string) {
    setBusy(true);
    setNote("");
    let saved = false;
    try {
      saved = !(await run()).error;
    } catch {
      // Reported below.
    }
    if (saved) await load();
    setNote(saved ? done : failed);
    setBusy(false);
    return saved;
  }

  function save(event: FormEvent) {
    event.preventDefault();
    const high = parse(above);
    const low = parse(below);
    const percent = moves ? parsePercent(move) : null;
    if (busy) return;
    if (!symbol) return setNote("Choose a ticker.");
    if (percent === undefined) return setNote("Enter a percent above 0 and below 1000, or leave it empty.");
    const odd = unusualMoves && unusual;
    if (high === undefined || low === undefined || (high === null && low === null && percent === null && !odd)) {
      if (unusualMoves) return setNote("Enter a price or a percent above 0, or tick the unusual-move box.");
      return setNote(moves ? "Enter a price or a percent above 0." : "Enter a price above 0 in one or both boxes.");
    }
    void write(
      () => supabase.from("private_price_alerts").upsert(
        { symbol, above: high, below: low, ...(moves && { move: percent }), ...(unusualMoves && { unusual: odd }) },
        { onConflict: "symbol" },
      ),
      `Alert saved for ${symbol}.`, `The alert for ${symbol} wasn't saved. Try again.`,
    );
  }

  function watchAll() {
    if (busy) return;
    void write(
      // Only these two columns, so levels and percents already set stay as they are.
      () => supabase.from("private_price_alerts").upsert(
        watched.map((ticker) => ({ symbol: ticker, unusual: true })), { onConflict: "symbol" },
      ),
      "Unusual-move alerts are on for your watchlist.", "The unusual-move alerts weren't saved. Try again.",
    ).then((saved) => {
      if (saved && watched.includes(symbol)) setUnusual(true);
    });
  }

  async function remove(target: string) {
    if (busy) return;
    const removed = await write(
      () => supabase.from("private_price_alerts").delete().eq("symbol", target),
      `Alert removed for ${target}.`, `The alert for ${target} wasn't removed. Try again.`,
    );
    if (!removed) return;
    if (target === symbol) {
      setAbove("");
      setBelow("");
      setMove("");
      setUnusual(false);
    }
    // The pressed button leaves with its row.
    picker.current?.focus();
  }

  return (
    <section className="panel" aria-labelledby="alerts-heading">
      <h3 id="alerts-heading">Price alerts</h3>
      <p>
        Your phone is notified when a collected price reaches a level{moves && ", or has moved your percent up or down from the previous close"},
        at most once a day for each.
        {unusualMoves && " It can also tell you when a stock has moved at least 3 times its usual day, once about two weeks of prices are stored."} Alerts are saved in your private storage; the rest of your watchlist stays in this
        browser, unless you add its tickers to your morning email from "My watchlist".
      </p>
      {levels === undefined && <p role="status">Loading alerts…</p>}
      {levels === null && <p role="alert">Price alerts are unavailable right now.</p>}
      {levels && choices.length === 0 && <p>Add a stock to your watchlist to set an alert on it.</p>}
      {levels && choices.length > 0 && (
        <form noValidate onSubmit={save}>
          <label htmlFor="alert-symbol">Ticker</label>
          <select id="alert-symbol" ref={picker} value={symbol} onChange={(event) => pick(event.target.value)}>
            <option value="">Choose…</option>
            {choices.map((choice) => <option key={choice} value={choice}>{choice}</option>)}
          </select>
          <label htmlFor="alert-above">At or above (USD)</label>
          <input id="alert-above" inputMode="decimal" value={above} onChange={(event) => setAbove(event.target.value)} />
          <label htmlFor="alert-below">At or below (USD)</label>
          <input id="alert-below" inputMode="decimal" value={below} onChange={(event) => setBelow(event.target.value)} />
          {moves && (
            <>
              <label htmlFor="alert-move">Or a move in a day (%)</label>
              <input id="alert-move" inputMode="decimal" value={move} onChange={(event) => setMove(event.target.value)} />
            </>
          )}
          {unusualMoves && (
            <label>
              <input type="checkbox" checked={unusual} onChange={(event) => setUnusual(event.target.checked)} />
              {" "}Or a move far bigger than usual
            </label>
          )}
          <button type="submit" aria-disabled={busy}>Save alert</button>
        </form>
      )}
      {levels && unusualMoves && watched.length > 0 && (
        <p>
          <button type="button" aria-disabled={busy} onClick={watchAll}>
            Alert on unusual moves for my whole watchlist
          </button>
        </p>
      )}
      <p className="note" role="status">{note}</p>
      {levels && levels.length === 0 && <p>No alerts are set.</p>}
      {levels && levels.length > 0 && (
        <ul>
          {levels.map((row) => (
            <li key={row.symbol}>
              <span><strong>{row.symbol}</strong> {describe(row)}</span>
              <button type="button" aria-label={`Remove alert for ${row.symbol}`} aria-disabled={busy}
                onClick={() => void remove(row.symbol)}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      <h4>Sector alerts</h4>
      <p>
        Your phone is notified when a sector’s middle stock has moved this far up or down since the last close, once a
        day for each sector and direction. Leave the box empty to turn this off.
      </p>
      {sectorSaved === null && <p role="alert">Sector alerts are unavailable right now.</p>}
      {sectorSaved && (
        <form noValidate onSubmit={(event) => void saveSectorMove(event)}>
          <label htmlFor="sector-move">Sector move (percent)</label>
          <input id="sector-move" inputMode="decimal" value={sectorMove}
            onChange={(event) => setSectorMove(event.target.value)} />
          <button type="submit" aria-disabled={busy}>Save sector alert</button>
        </form>
      )}
      <p className="note" role="status">{sectorNote}</p>
      <h4>Quiet hours and daily limit</h4>
      {limits === null && <p role="alert">Alert limits are unavailable right now.</p>}
      {limits && (
        <form noValidate onSubmit={(event) => void saveLimits(event)}>
          <label htmlFor="quiet-from">Quiet from (Eastern)</label>
          <input id="quiet-from" type="time" value={from} onChange={(event) => setFrom(event.target.value)} />
          <label htmlFor="quiet-until">Quiet until (Eastern)</label>
          <input id="quiet-until" type="time" value={until} onChange={(event) => setUntil(event.target.value)} />
          <label htmlFor="alert-limit">Most alerts a day</label>
          <input id="alert-limit" inputMode="numeric" value={most} onChange={(event) => setMost(event.target.value)} />
          <button type="submit" aria-disabled={busy}>Save limits</button>
        </form>
      )}
      <p className="note" role="status">{limitNote}</p>
      <p>
        These cover all price and sector alerts. A held alert is sent later only if it is still past its level or percent,
        and a move only the same day. Leave a box empty for no limit.
      </p>
    </section>
  );
}
