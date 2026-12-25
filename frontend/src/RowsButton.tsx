import { useLayoutEffect } from "react";
import { useStored } from "./features/screener/useStored";

const ROWS_KEY = "stock-vision:compact-rows:v1";
const clean = (value: unknown) => value === true;

/** The header's switch to shorter table rows, remembered in this browser. */
export default function RowsButton() {
  const [compact, update, saveFailed] = useStored(ROWS_KEY, clean);
  useLayoutEffect(() => {
    document.documentElement.dataset.rows = compact ? "compact" : "normal";
  }, [compact]);
  return (
    <>
      <button type="button" aria-pressed={compact} onClick={() => update((current) => !current)}>
        Compact rows
      </button>
      {saveFailed && <p role="alert">This browser wouldn't save the row size.</p>}
    </>
  );
}
