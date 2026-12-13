import { defineConfig } from "@playwright/test";

const previewUrl = "http://127.0.0.1:4173";
const privateUrl = "http://127.0.0.1:4174";
const replayUrl = "http://127.0.0.1:4175";

export default defineConfig({
  testDir: "./tests",
  testIgnore: "unit/**",
  outputDir: "../dist/e2e-results",
  use: { trace: "retain-on-failure" },
  projects: [
    { name: "public", testMatch: "screener.spec.ts", use: { baseURL: previewUrl } },
    { name: "private", testMatch: "private.spec.ts", use: { baseURL: privateUrl, timezoneId: "Asia/Tokyo" } },
    { name: "replay", testMatch: "replay.spec.ts", use: { baseURL: replayUrl } },
  ],
  webServer: [
    {
      command: "uv run --locked python tests/e2e_server.py",
      cwd: "..",
      url: "http://127.0.0.1:8000/api/health",
    },
    {
      command: "npm run preview -- --host 127.0.0.1 --port 4173 --strictPort",
      url: previewUrl,
    },
    {
      // The private build against a fake Supabase project; the tests answer its requests.
      command: "npm run build:private -- --outDir ../dist/private-e2e --emptyOutDir && " +
        "npm run preview -- --mode private --outDir ../dist/private-e2e --host 127.0.0.1 --port 4174 --strictPort",
      url: privateUrl,
      env: {
        VITE_SUPABASE_URL: "https://test-ref.supabase.co",
        VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_e2e-test-key",
        STOCK_VISION_E2E: "1",
      },
      timeout: 120_000,
    },
    {
      // Replay is a dev-server page, so it is tested on the dev server.
      command: "npx vite --mode replay --host 127.0.0.1 --port 4175 --strictPort",
      url: `${replayUrl}/replay.html`,
    },
  ],
});
