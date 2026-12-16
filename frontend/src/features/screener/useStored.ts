import { useCallback, useEffect, useRef, useState } from "react";
import { browserStorage } from "./watchlist";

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
    } catch {
      failed.current = true;
    }
    setSaveFailed(failed.current);
    return !failed.current; // Whether it will still be there after a reload.
  }, [key, read]);

  return [value, update, saveFailed] as const;
}
