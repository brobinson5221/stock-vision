import { lazy, Suspense } from "react";
import RowsButton from "./RowsButton";
import ThemeButton from "./ThemeButton";

const PrivateApp = lazy(() => import("./features/private/PrivateApp"));

export default function App() {
  return (
    <>
      <header className="masthead">
        <div>
          <h1>Stock Vision (private)</h1>
          <p>Search, filter, and sort stocks.</p>
          <ThemeButton />
          <RowsButton />
        </div>
      </header>
      <main>
        <Suspense fallback={<p role="status">Loading…</p>}>
          <PrivateApp />
        </Suspense>
      </main>
    </>
  );
}
