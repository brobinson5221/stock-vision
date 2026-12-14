import { lazy, Suspense } from "react";
import PublicScreener from "./features/screener/PublicScreener";

// Only the private build (vite --mode private) includes the Supabase code.
const PrivateApp = import.meta.env.MODE === "private"
  ? lazy(() => import("./features/private/PrivateApp"))
  : null;

export default function App() {
  return (
    <>
      <header className="masthead">
        <div>
          <h1>Stock Vision{PrivateApp && " (private)"}</h1>
          <p>Find the stocks that moved, then compare them side by side.</p>
        </div>
      </header>
      <main>
        {PrivateApp ? (
          <Suspense fallback={<p role="status">Loading…</p>}>
            <PrivateApp />
          </Suspense>
        ) : <PublicScreener />}
      </main>
    </>
  );
}
