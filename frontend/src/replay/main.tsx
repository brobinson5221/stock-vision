// Replay mode (`npm run replay`): the private screener over a synthetic day on a fast clock.
// Dev server only; `vite build` never includes replay.html.
import "../styles.css";
import "../features/private/private.css";
import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { easternInstant, formatTime } from "../features/private/market";
import PrivateScreener from "../features/private/PrivateScreener";
import { replayViews, SESSION } from "./day";

const params = new URLSearchParams(location.search);
const speed = Math.min(Math.max(Number(params.get("speed")) || 20, 1), 600);
const [, hour = "09", minute = "29"] = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(params.get("at") ?? "") ?? [];
const start = easternInstant(SESSION, Number(hour), Number(minute));

// The screen reads time only through Date.now and setInterval, so speeding up both replays the day.
const realNow = Date.now.bind(Date);
const began = realNow();
// Stops after the close: the next session has no synthetic data.
const end = easternInstant(SESSION, 17, 0);
Date.now = () => Math.min(start + (realNow() - began) * speed, Math.max(start, end));
const realInterval = window.setInterval.bind(window);
window.setInterval = ((handler: TimerHandler, ms = 0) => realInterval(handler, ms / speed)) as typeof window.setInterval;

// Made-up tickers never reach the real watchlist, whichever port or mode serves this page.
const { getItem, setItem } = Storage.prototype;
Storage.prototype.getItem = function (key) { return getItem.call(this, `replay:${key}`); };
Storage.prototype.setItem = function (key, value) { setItem.call(this, `replay:${key}`, value); };
// Another replay tab's change arrives under the stored key; the page listens for the plain one.
window.addEventListener("storage", ({ key }) => {
  if (key?.startsWith("replay:")) window.dispatchEvent(new StorageEvent("storage", { key: key.slice(7) }));
});

// Answers Supabase from the synthetic day. No Supabase request is ever passed on.
const realFetch = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const { pathname, searchParams } = new URL(input instanceof Request ? input.url : input, location.href);
  if (pathname.startsWith("/auth/v1/")) return Response.json({ message: "No sign-in in replay." }, { status: 401 });
  if (!pathname.startsWith("/rest/v1/")) return realFetch(input, init);
  const views: Record<string, unknown> = replayViews(Date.now());
  const view = views[pathname.slice("/rest/v1/".length)];
  if (!view) return Response.json({ message: "Unknown view." }, { status: 404 });
  // A stock page asks for one stock's rows, the time machine for one half hour's, and the volume list for
  // one day's and one time's.
  const wanted = ["symbol", "slot", "session_date", "mark"].flatMap((key) => {
    const value = searchParams.get(key);
    return value?.startsWith("eq.") ? [[key, value.slice(3)]] : [];
  });
  return Response.json(Array.isArray(view) ? view.filter((row: Record<string, unknown>) =>
    wanted.every(([key, value]) => String(row[key]) === value)) : view);
};

function SimulatedClock() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 20_000);
    return () => clearInterval(timer);
  }, []);
  return <p>Made-up data. Simulated time {formatTime(now)}, {speed}× speed.</p>;
}

const root = document.getElementById("root");
if (!root) throw new Error("Missing root element");

createRoot(root).render(
  <StrictMode>
    <main>
      <PrivateScreener title={<><h1>Stock Vision (replay)</h1><SimulatedClock /></>} signOut={null} />
    </main>
  </StrictMode>,
);
