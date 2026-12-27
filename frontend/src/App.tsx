import { lazy, Suspense } from "react";

const PrivateApp = lazy(() => import("./features/private/PrivateApp"));

export default function App() {
  return (
    <main>
      <Suspense fallback={<p role="status">Loading…</p>}>
        <PrivateApp />
      </Suspense>
    </main>
  );
}
