// The owner's price levels. They are stored in private storage, because the collector has to
// read them; the watchlist itself stays in the browser.
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { supabase } from "./client";

interface Level {
  symbol: string;
  above: number | null;
  below: number | null;
}

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const TOP = 1_000_000_000;

function readLevels(value: unknown): Level[] | null {
  if (!Array.isArray(value)) return null;
  const level = (entry: unknown) => entry === null || (typeof entry === "number" && Number.isFinite(entry));
  const good = value.every((row: Level) => row && typeof row.symbol === "string" && level(row.above) && level(row.below));
  return good ? [...value as Level[]].sort((a, b) => a.symbol.localeCompare(b.symbol)) : null;
}

const describe = ({ above, below }: Level) => [
  above !== null && `at or above ${usd.format(above)}`,
  below !== null && `at or below ${usd.format(below)}`,
].filter(Boolean).join(" or ");

/** An empty box is no level; anything else must be a positive price. */
function parse(text: string): number | null | undefined {
  if (!text.trim()) return null;
  const value = Number(text);
  return value > 0 && value < TOP ? value : undefined;
}

/** Sets a level on a watched ticker and lists every level that is set. */
export default function AlertsPanel({ watched }: { watched: readonly string[] }) {
  // Undefined while loading, null when the view could not be read.
  const [levels, setLevels] = useState<Level[] | null>();
  const [symbol, setSymbol] = useState("");
  const [above, setAbove] = useState("");
  const [below, setBelow] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const picker = useRef<HTMLSelectElement>(null);
  const latest = useRef(0);

  const load = useCallback(async () => {
    const id = ++latest.current;
    let next: Level[] | null = null;
    try {
      const result = await supabase.from("private_price_alerts").select("symbol, above, below");
      if (!result.error) next = readLevels(result.data);
    } catch {
      // Shown as unavailable.
    }
    if (id === latest.current) setLevels(next);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const choices = [...new Set([...watched, ...(levels ?? []).map((row) => row.symbol)])].sort();

  function pick(next: string) {
    const saved = levels?.find((row) => row.symbol === next);
    setSymbol(next);
    setAbove(saved?.above?.toString() ?? "");
    setBelow(saved?.below?.toString() ?? "");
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
    if (busy) return;
    if (!symbol) return setNote("Choose a ticker.");
    if (high === undefined || low === undefined || (high === null && low === null)) {
      return setNote("Enter a price above 0 in one or both boxes.");
    }
    void write(
      () => supabase.from("private_price_alerts").upsert({ symbol, above: high, below: low }, { onConflict: "symbol" }),
      `Alert saved for ${symbol}.`, `The alert for ${symbol} wasn't saved. Try again.`,
    );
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
    }
    // The pressed button leaves with its row.
    picker.current?.focus();
  }

  return (
    <section className="panel" aria-labelledby="alerts-heading">
      <h3 id="alerts-heading">Price alerts</h3>
      <p>
        Your phone is notified when a collected price reaches a level, at most once a day for each level. Levels are
        saved in your private storage; the rest of your watchlist stays in this browser.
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
          <button type="submit" aria-disabled={busy}>Save alert</button>
        </form>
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
    </section>
  );
}
