import { defineConfig } from "@playwright/test";

const privateUrl = "http://127.0.0.1:4174";
const replayUrl = "http://127.0.0.1:4175";

export default defineConfig({
  testDir: "./tests",
  testIgnore: "unit/**",
  outputDir: "../dist/e2e-results",
  use: { trace: "retain-on-failure" },
  projects: [
    { name: "private", testMatch: "private.spec.ts", use: { baseURL: privateUrl, timezoneId: "Asia/Tokyo" } },
    { name: "replay", testMatch: "replay.spec.ts", use: { baseURL: replayUrl } },
    {
      name: "screens",
      testMatch: "screens.spec.ts",
      snapshotPathTemplate: "{testDir}/screenshots/{arg}{ext}",
      expect: { toHaveScreenshot: { stylePath: "./tests/screens.css" } },
      use: { baseURL: replayUrl, locale: "en-US", timezoneId: "America/New_York" },
    },
  ],
  webServer: [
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
