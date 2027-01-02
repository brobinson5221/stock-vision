import { useCallback, useEffect, useRef, useState } from "react";
import { browserStorage } from "./watchlist";

// The browser tells only other tabs about a change; this tells the rest of this one.
const SAVED = "stock-vision:saved";

/** A setting saved in this browser. `clean` must turn missing or damaged data into the default. */
export function useStored<T>(key: string, clean: (value: unknown) => T) {
  const read = useCallback((): T => {
    try {
      const text = browserStorage()?.getItem(key);
      return clean(text ? JSON.parse(text) : undefined);
    } catch {
      return clean(undefined);
    }
  }, [key, clean]);
  const [value, setValue] = useState(read);
  const [saveFailed, setSaveFailed] = useState(false);
  const latest = useRef(value);
  const failed = useRef(false);

  const self = useRef<object>({});
  useEffect(() => {
    const onSaved = (event: Event) => {
      const { detail } = event as CustomEvent<{ key: string; from: object }>;
      if (detail.key !== key || detail.from === self.current) return;
      latest.current = read();
      setValue(() => latest.current);
    };
    window.addEventListener(SAVED, onSaved);
    return () => window.removeEventListener(SAVED, onSaved);
  }, [key, read]);

  // Other tabs' changes arrive as storage events.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== key && event.key !== null) return;
      latest.current = read();
      setValue(() => latest.current);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [key, read]);

  const update = useCallback((change: (current: T) => T) => {
    // Start from storage so another tab's edit survives, unless storage is not keeping ours.
    const next = change(failed.current || !browserStorage() ? latest.current : read());
    latest.current = next;
    setValue(() => next);
    try {
      const storage = browserStorage();
      if (!storage) throw new Error("No storage");
      storage.setItem(key, JSON.stringify(next));
      failed.current = false;
      window.dispatchEvent(new CustomEvent(SAVED, { detail: { key, from: self.current } }));
    } catch {
      failed.current = true;
    }
    setSaveFailed(failed.current);
    return !failed.current; // Whether it will still be there after a reload.
  }, [key, read]);

  return [value, update, saveFailed] as const;
}
