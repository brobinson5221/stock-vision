// Sends this browser's watchlist to private storage for the morning email, only while switched
// on here. One browser supplies the list, and nothing is read back into any watchlist.
import { useCallback, useEffect, useRef, useState } from "react";
import { useStored } from "../screener/useStored";
import { supabase } from "./client";

const KEY = "stock-vision:email-watchlist:v1";
const VIEW = "private_email_watchlist";
// Empty means off; otherwise this browser's random id, saved beside the stored list.
const cleanDevice = (value: unknown) => (typeof value === "string" ? value : "");
// The database refuses anything else, and one bad entry must not lose the whole list.
const sendable = (symbols: readonly string[]) => symbols.filter((symbol) => /^[A-Z][A-Z0-9.-]{0,14}$/.test(symbol));

export default function EmailWatchlist({ watchlist, shown }: { watchlist: readonly string[]; shown: boolean }) {
  const [device, setDevice] = useStored(KEY, cleanDevice);
  const [note, setNote] = useState("");
  // What the box was just set to, while that is being saved.
  const [pending, setPending] = useState<boolean>();
  const current = useRef(device);
  useEffect(() => {
    current.current = device;
  }, [device]);
  const queue = useRef(Promise.resolve());

  // One write at a time, in order, so an older list never lands last.
  const enqueue = useCallback((write: () => PromiseLike<void>, failed: string) => {
    queue.current = queue.current.then(write).catch(() => setNote(failed));
  }, []);

  useEffect(() => {
    if (!device) return;
    const failed = "Your morning email still has an older watchlist. It is tried again on the next change or reload.";
    enqueue(async () => {
      if (current.current !== device) return;
      const result = await supabase.from(VIEW).update({ symbols: sendable(watchlist) })
        .eq("device", device).select("device");
      if (result.error || !Array.isArray(result.data)) return setNote(failed);
      if (result.data.length > 0) return setNote("");
      // No row of ours: another device took over, or the list was removed.
      current.current = "";
      setDevice((saved) => (saved === device ? "" : saved));
      setNote("This device no longer supplies the morning email's watchlist.");
    }, failed);
  }, [device, watchlist, enqueue, setDevice]);

  function toggle(on: boolean) {
    if (pending !== undefined) return;
    setPending(on);
    setNote("");
    const failed = on
      ? "The watchlist wasn't added to the morning email. Try again."
      : "The watchlist wasn't removed from the morning email. Try again.";
    const next = on ? crypto.randomUUID() : "";
    enqueue(async () => {
      const result = on
        ? await supabase.from(VIEW).upsert({ id: true, device: next, symbols: sendable(watchlist) }, { onConflict: "id" })
        : await supabase.from(VIEW).delete().eq("device", device);
      if (result.error) return setNote(failed);
      current.current = next;
      setDevice(() => next);
    }, failed);
    queue.current = queue.current.then(() => setPending(undefined));
  }

  return <>
    {shown && <p>
      <label>
        <input type="checkbox" checked={pending ?? device !== ""} aria-disabled={pending !== undefined}
          onChange={(event) => toggle(event.target.checked)} />{" "}
        Show this watchlist first in my morning email
      </label>
      {" "}Saves its tickers in your private storage. Only one device's list is used.
    </p>}
    {/* Outside the view check, so a failed save is seen from anywhere. */}
    {note && <p role="alert">{note}</p>}
  </>;
}
