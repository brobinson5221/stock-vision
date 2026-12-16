import { useLayoutEffect } from "react";
import { useStored } from "./features/screener/useStored";

export const THEME_KEY = "stock-vision:theme:v1";
const clean = (value: unknown) => (value === "light" ? "light" : "dark");

/** The header's switch to the light theme, remembered in this browser. */
export default function ThemeButton() {
  const [theme, update, saveFailed] = useStored(THEME_KEY, clean);
  // Before paint, so a saved light theme never flashes dark content.
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  return (
    <>
      <button type="button" aria-pressed={theme === "light"}
        onClick={() => update((current) => (current === "light" ? "dark" : "light"))}>
        Light theme
      </button>
      {saveFailed && <p role="alert">This browser wouldn't save the theme.</p>}
    </>
  );
}
