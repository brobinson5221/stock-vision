import { readFile } from "node:fs/promises";
import { expect, test, type Page, type Route } from "@playwright/test";
import { seriousAccessibilityProblems } from "./axe";

// The private build talks to this fake project; every request is answered here, never sent.
const SUPABASE = "https://test-ref.supabase.co";
const OWNER = "00000000-0000-4000-8000-000000000001";
const FACTOR = "00000000-0000-4000-8000-0000000000f1";
const SECRET = "JBSWY3DPEHPK3PXPTESTSECRETKEY";

function token(aal: "aal1" | "aal2") {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const exp = Math.floor(Date.parse("2026-12-12T00:00:00Z") / 1000);
  return `${encode({ alg: "HS256", typ: "JWT" })}.${encode({
    sub: OWNER, aal, role: "authenticated", exp, session_id: "s1",
    amr: [{ method: "password", timestamp: exp - 3600 }],
  })}.c2lnbmF0dXJl`;
}

function session(aal: "aal1" | "aal2", factors: object[]) {
  return {
    access_token: token(aal), token_type: "bearer", expires_in: 3600,
    expires_at: Math.floor(Date.parse("2026-12-12T00:00:00Z") / 1000), refresh_token: `refresh-${aal}`,
    user: { id: OWNER, aud: "authenticated", role: "authenticated", email: "owner@example.test", factors },
  };
}

const verifiedFactor = { id: FACTOR, factor_type: "totp", status: "verified", friendly_name: "Stock Vision" };
const snapshot = {
  session_date: "2026-12-11",
  session_open: "2026-12-11T14:30:00Z",
  session_close: "2026-12-11T21:00:00Z",
  cutoff: "2026-12-11T16:00:00Z",
  published_at: "2026-12-11T16:00:40Z",
  symbol_count: 3, fresh: 1, missing: 1,
  rows: [
    { symbol: "AAPL", close: 190.25, bar_end: "2026-12-11T16:00:00Z" },
    { symbol: "MSFT", close: 410.5, bar_end: "2026-12-11T15:53:00Z" },
    { symbol: "ZZZZ", close: null, bar_end: null },
  ],
};
const reference = [
  { symbol: "AAPL", name: "Apple Inc", sector: "Information Technology" },
  { symbol: "MSFT", name: "Microsoft Corp", sector: "Information Technology" },
];

interface Fake {
  aal: "aal1" | "aal2";
  factors: object[];
  data: { snapshot: object | null; reference: object[]; days: object[]; fundamentals?: object[]; history?: object[] };
  storeDown: boolean;
  /** When set, snapshot requests wait for this before answering. */
  hold?: Promise<void>;
  holdFundamentals?: Promise<void>;
  calls: string[];
}

async function fakeSupabase(page: Page, setup: Partial<Fake> = {}): Promise<Fake> {
  const fake: Fake = {
    aal: "aal1", factors: [verifiedFactor], storeDown: false, calls: [],
    data: { snapshot, reference, days: [] }, ...setup,
  };
  const json = (route: Route, body: unknown, status = 200) =>
    route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  await page.route(`${SUPABASE}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const call = `${request.method()} ${url.pathname}`;
    fake.calls.push(call);
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: {
      "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*",
    } });
    if (call === "POST /auth/v1/token") {
      const body = request.postDataJSON() as { password: string };
      if (body.password !== "correct horse") return json(route, { error: "invalid_grant", error_description: "Invalid login credentials" }, 400);
      return json(route, session(fake.aal, fake.factors));
    }
    if (call === "GET /auth/v1/user") return json(route, session(fake.aal, fake.factors).user);
    if (call === "POST /auth/v1/logout") return route.fulfill({ status: 204 });
    if (call === "POST /auth/v1/factors") {
      return json(route, { id: FACTOR, type: "totp", friendly_name: "Stock Vision",
        totp: { qr_code: "<svg xmlns='http://www.w3.org/2000/svg' width='10' height='10'/>", secret: SECRET, uri: "otpauth://totp/x" } });
    }
    if (request.method() === "DELETE" && url.pathname.startsWith("/auth/v1/factors/")) {
      fake.factors = fake.factors.filter((factor) => !url.pathname.endsWith((factor as { id: string }).id));
      return json(route, { id: url.pathname.split("/").pop() });
    }
    if (call === `POST /auth/v1/factors/${FACTOR}/challenge`) return json(route, { id: "challenge-1", type: "totp", expires_at: 9999999999 });
    if (call === `POST /auth/v1/factors/${FACTOR}/verify`) {
      if ((request.postDataJSON() as { code: string }).code !== "123456") {
        return json(route, { code: "mfa_verification_failed", message: "Invalid TOTP code entered" }, 422);
      }
      fake.aal = "aal2";
      fake.factors = [verifiedFactor];
      return json(route, session("aal2", fake.factors));
    }
    if (url.pathname.startsWith("/rest/v1/")) {
      if (fake.storeDown) return json(route, { message: "unavailable" }, 500);
      const view = url.pathname.slice("/rest/v1/".length);
      if (view === "latest_private_snapshot") {
        const answer = fake.data.snapshot ? [fake.data.snapshot] : [];
        if (fake.hold) await fake.hold;
        return json(route, answer);
      }
      if (view === "private_reference") return json(route, fake.data.reference);
      if (view === "private_collector_days") return json(route, fake.data.days);
      if (view === "private_price_history" && fake.data.history) return json(route, fake.data.history);
      if (view === "private_change_baselines") {
        return fake.data.baselines
          ? json(route, fake.data.baselines)
          : json(route, { message: "relation does not exist" }, 404);
      }
      // Left unset, the view answers like a project without the migration.
      if (view === "private_fundamentals") {
        if (fake.holdFundamentals) await fake.holdFundamentals;
        return fake.data.fundamentals
          ? json(route, fake.data.fundamentals)
          : json(route, { message: "relation does not exist" }, 404);
      }
    }
    return json(route, { message: `Unexpected ${call}` }, 500);
  });
  return fake;
}

async function open(page: Page, time = "2026-12-11T16:03:00Z") {
  await page.clock.install({ time });
  const violations: string[] = [];
  page.on("console", (message) => {
    if (/Content Security Policy/i.test(message.text())) violations.push(message.text());
  });
  const apiCalls: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/api/")) apiCalls.push(request.url());
  });
  await page.goto("/");
  return { violations, apiCalls };
}

async function signIn(page: Page, password = "correct horse") {
  await page.getByLabel("Email").fill("owner@example.test");
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

// The sector and range filters sit in a closed panel; these tests work with it open.
// The panel itself is covered by "keeps the filters behind a button that counts them".
test.beforeEach(({ page }) => page.addInitScript(() => {
  const opened = new WeakSet<Element>();
  new MutationObserver(() => {
    const panel = document.querySelector<HTMLDetailsElement>(".filters-panel");
    if (panel && !opened.has(panel)) {
      opened.add(panel);
      panel.open = true;
    }
  }).observe(document, { childList: true, subtree: true });
}));

test("signs in with a password and code, shows bar times, and signs out", async ({ page }) => {
  const fake = await fakeSupabase(page);
  const { violations, apiCalls } = await open(page);

  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await signIn(page, "wrong");
  await expect(page.getByRole("alert")).toHaveText("Sign-in failed. Check your email and password.");
  await signIn(page);

  await expect(page.getByRole("heading", { name: "Enter your sign-in code" })).toBeVisible();
  expect(fake.calls.filter((call) => call.includes("/rest/v1/"))).toEqual([]);
  await page.getByLabel("6-digit code from your authenticator app").fill("000000");
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page.getByRole("alert")).toContainText("That code didn't work.");
  await page.getByLabel("6-digit code from your authenticator app").fill("123456");
  await page.getByRole("button", { name: "Verify" }).click();

  const table = page.getByRole("table");
  await expect(page.getByText("Data source: Public.com 1-minute bars (private).")).toBeVisible();
  await expect(page.getByText("Live session: snapshots every 5 minutes.")).toBeVisible();
  await expect(page.getByText("2 of 3 prices.", { exact: false })).toBeVisible();
  await expect(table.getByRole("row", { name: /AAPL/ })).toContainText("$190.25Bar ended Dec 11, 11:00 AM ET");
  await expect(table.getByRole("row", { name: /MSFT/ })).toContainText("10:53 AM ET (older bar)");
  const missing = table.getByRole("row", { name: /ZZZZ/ });
  await expect(missing).toContainText("No price");
  await expect(missing).toContainText("Unclassified");

  await page.getByRole("button", { name: /Price \(USD\)/ }).click();
  await expect(table.getByRole("rowheader")).toHaveText(["AAPL", "MSFT", "ZZZZ"]);
  await page.getByRole("button", { name: /Price \(USD\)/ }).click();
  await expect(table.getByRole("rowheader")).toHaveText(["MSFT", "AAPL", "ZZZZ"]);
  await page.getByRole("textbox", { name: "Minimum" }).first().fill("0");
  await expect(table.getByRole("rowheader")).toHaveText(["MSFT", "AAPL"]);

  // The export keeps the filter and sort, adds bar times, and stays inside the page's CSP.
  const [download] = await Promise.all([
    page.waitForEvent("download"), page.getByRole("button", { name: "Export CSV" }).click(),
  ]);
  const lines = (await readFile(await download.path(), "utf8")).trimEnd().split("\r\n");
  expect(lines[0]).toContain(",Bar ended");
  expect(lines.slice(1).map((line) => line.split(",")[0])).toEqual(["MSFT", "AAPL"]);

  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain("refresh-aal");
  expect(await page.evaluate(() => JSON.stringify(sessionStorage))).toContain("refresh-aal2");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(page.getByRole("table")).toHaveCount(0);
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain("refresh-aal");
  expect(apiCalls).toEqual([]);
  expect(violations).toEqual([]);
});

const REMEMBER = "Keep me signed in on this device for 7 days";

async function enterCode(page: Page) {
  await page.getByLabel("6-digit code from your authenticator app").fill("123456");
  await page.getByLabel(REMEMBER).check();
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page.getByRole("table")).toBeVisible();
}

const stored = (page: Page) =>
  page.evaluate(() => ({ device: JSON.stringify(localStorage), tab: JSON.stringify(sessionStorage) }));

test("remembers the sign-in on this device for 7 days, only when asked", async ({ page, context }) => {
  await fakeSupabase(page);
  await open(page);
  await signIn(page);
  await expect(page.getByLabel(REMEMBER)).not.toBeChecked();
  // The password alone leaves nothing behind on the device.
  expect((await stored(page)).device).not.toContain("refresh-aal");
  await enterCode(page);
  expect((await stored(page)).device).toContain("refresh-aal2");
  expect((await stored(page)).tab).not.toContain("refresh-aal");

  // A new tab has no sessionStorage, like a reopened browser.
  // Close the first one: the two share a clock and storage, so it could take the sign-out below.
  await page.close();
  const later = await context.newPage();
  const fake = await fakeSupabase(later, { aal: "aal2" });
  await open(later);
  await expect(later.getByRole("table")).toBeVisible();

  const days = await later.evaluate(() =>
    (Number(localStorage.getItem("stock-vision:remember-until")) - Date.now()) / 86_400_000);
  expect(days).toBeGreaterThan(6.9);
  expect(days).toBeLessThan(7.01); // each page has its own fake clock

  // The clock is shared by the context, so an open first tab could be the one that signs out.
  await page.close();

  // Once the days are over, the open page signs this device out and revokes its session.
  await later.evaluate(() => localStorage.setItem("stock-vision:remember-until", "0"));
  await later.clock.fastForward("01:01");
  await expect(later.getByRole("heading", { name: "Sign in" })).toBeVisible();
  expect((await stored(later)).device).not.toContain("refresh-aal");
  expect(fake.calls).toContain("POST /auth/v1/logout");
});

test("signing out forgets a remembered sign-in, even when the request fails", async ({ page }) => {
  await fakeSupabase(page);
  await open(page);
  await signIn(page);
  await enterCode(page);
  await page.route(`${SUPABASE}/auth/v1/logout**`, (route) => route.abort());
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  expect((await stored(page)).device).not.toContain("refresh-aal");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});

test("watches stocks, filters to them, and remembers them after a reload", async ({ page }) => {
  await fakeSupabase(page, { aal: "aal2" });
  await open(page);
  await signIn(page);

  const table = page.getByRole("table");
  await expect(table.getByRole("rowheader")).toHaveText(["AAPL", "MSFT", "ZZZZ"]);
  await expect(page.getByRole("button", { name: "My watchlist (0)" })).toHaveAttribute("aria-pressed", "false");

  await page.getByRole("button", { name: "My watchlist (0)" }).click();
  await expect(page.getByText("Your watchlist is empty.")).toBeVisible();
  await expect(table).toHaveCount(0);

  await page.getByRole("button", { name: "All stocks" }).click();
  await page.getByRole("button", { name: "Watch MSFT" }).click();
  await expect(page.getByRole("button", { name: "Remove MSFT from watchlist" })).toBeVisible();
  await expect(page.getByRole("button", { name: "My watchlist (1)" })).toBeVisible();

  await page.getByRole("button", { name: "My watchlist (1)" }).click();
  await expect(table.getByRole("rowheader")).toHaveText(["MSFT"]);
  expect(await page.evaluate(() => localStorage.getItem("stock-vision:watchlist:v1"))).toBe('["MSFT"]');

  // The session survives a reload in this tab, so the page opens straight to the table.
  await page.reload();
  await expect(page.getByRole("button", { name: "My watchlist (1)" })).toBeVisible();
  await page.getByRole("button", { name: "My watchlist (1)" }).click();
  await expect(table.getByRole("rowheader")).toHaveText(["MSFT"]);

  await page.getByRole("button", { name: "Remove MSFT from watchlist" }).click();
  await expect(page.getByText("Your watchlist is empty.")).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("stock-vision:watchlist:v1"))).toBe("[]");
});

test("switching to the watchlist from a later page shows the watched stock", async ({ page }) => {
  const rows = Array.from({ length: 60 }, (_, index) => {
    const symbol = `S${String(index).padStart(2, "0")}`;
    return { symbol, close: 10 + index, bar_end: "2026-12-11T16:00:00Z" };
  });
  await fakeSupabase(page, {
    aal: "aal2",
    data: {
      snapshot: { ...snapshot, symbol_count: 60, fresh: 60, missing: 0, rows },
      reference: rows.map(({ symbol }) => ({ symbol, name: `Company ${symbol}`, sector: "Energy" })),
      days: [],
    },
  });
  await open(page);
  await signIn(page);

  const table = page.getByRole("table");
  await page.getByRole("button", { name: "Watch S00" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByText("Showing 51–60 of 60 stocks.")).toBeVisible();

  await page.getByRole("button", { name: "My watchlist (1)" }).click();
  await expect(page.getByText("Showing 1–1 of 1 stock.")).toBeVisible();
  await expect(table.getByRole("rowheader")).toHaveText(["S00"]);
});

test("ignores damaged watchlist data and warns when the browser won't save", async ({ page }) => {
  await fakeSupabase(page, { aal: "aal2" });
  await page.addInitScript(() => {
    localStorage.setItem("stock-vision:watchlist:v1", '["AAPL","<b>bad</b>",42]');
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key === "stock-vision:watchlist:v1" && value.includes("MSFT")) throw new DOMException("full", "QuotaExceededError");
      setItem.call(this, key, value);
    };
  });
  await open(page);
  await signIn(page);

  await expect(page.getByRole("button", { name: "My watchlist (1)" })).toBeVisible();
  await page.getByRole("button", { name: "Watch MSFT" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "wouldn't save your watchlist" })).toBeVisible();
  await expect(page.getByRole("button", { name: "My watchlist (2)" })).toBeVisible();
});

test("sets up an authenticator app and forgets the setup key", async ({ page }) => {
  const fake = await fakeSupabase(page, {
    factors: [{ id: "00000000-0000-4000-8000-0000000000aa", factor_type: "totp", status: "unverified", friendly_name: "Stock Vision" }],
  });
  const { violations } = await open(page);
  await signIn(page);

  await expect(page.getByRole("heading", { name: "Set up two-step sign-in" })).toBeVisible();
  await page.getByRole("button", { name: "Set up authenticator app" }).click();
  await expect(page.getByRole("img", { name: "QR code for your authenticator app" })).toBeVisible();
  await expect(page.getByText(SECRET)).toBeVisible();
  expect(fake.calls).toContain("DELETE /auth/v1/factors/00000000-0000-4000-8000-0000000000aa");
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain(SECRET);

  await page.getByLabel("6-digit code from your authenticator app").fill("123456");
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page.getByRole("table")).toBeVisible();
  await expect(page.getByText(SECRET)).toHaveCount(0);
  expect(violations).toEqual([]);
});

test("keeps the last prices and marks them stale while the store is down", async ({ page }) => {
  const fake = await fakeSupabase(page, { aal: "aal2" });
  await open(page);
  await signIn(page);
  await expect(page.getByText("Live session: snapshots every 5 minutes.")).toBeVisible();

  fake.storeDown = true;
  await page.clock.fastForward("10:00");
  await expect(page.getByText(/Private data is unavailable right now \(last error Fri, Dec 11, 2026 11:1\d AM ET\)/)).toBeVisible();
  await expect(page.getByText("Data is stale. Latest snapshot is 13 minutes old.")).toBeVisible();
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  await expect(page.getByRole("table").getByRole("rowheader", { name: "AAPL" })).toBeVisible();

  fake.storeDown = false;
  await page.getByRole("button", { name: "Reload stocks" }).click();
  await expect(page.getByText("Private data is unavailable right now", { exact: false })).toHaveCount(0);

  // The stale warning stays readable in the light theme.
  await page.getByRole("button", { name: "Light theme" }).click();
  await expect(page.getByRole("alert").first()).toBeVisible();
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
});

test("labels yesterday's prices at the open and explains a missed start", async ({ page }) => {
  await fakeSupabase(page, {
    aal: "aal2",
    data: {
      snapshot: { ...snapshot, session_date: "2026-12-10", session_open: "2026-12-10T14:30:00Z",
        session_close: "2026-12-10T21:00:00Z", cutoff: "2026-12-10T20:55:00Z", published_at: "2026-12-10T20:55:30Z",
        rows: snapshot.rows.map((row) => row.bar_end ? { ...row, bar_end: "2026-12-10T20:55:00Z" } : row) },
      reference, days: [{ session_date: "2026-12-11", status: "universe_invalid" }],
    },
  });
  await open(page, "2026-12-11T14:30:00Z");
  await signIn(page);
  await expect(page.getByText("Previous session prices from Thu, Dec 10, 2026. Today's first snapshot is due shortly.")).toBeVisible();
  await page.clock.fastForward("12:00");
  await expect(page.getByRole("alert")).toContainText("Nothing has been published today. Collection didn't start (the stock list failed its check).");
});

test("an account without access sees no prices and a clear message", async ({ page }) => {
  await fakeSupabase(page, { aal: "aal2", data: { snapshot: null, reference: [], days: [] } });
  await open(page);
  await signIn(page);
  await expect(page.getByText("No private snapshot has been published yet.")).toBeVisible();
  await expect(page.getByText("No private data is visible to this account yet.", { exact: false })).toBeVisible();
  await expect(page.getByText("No stocks found.")).toBeVisible();
});

test("shows the change views against stored sweeps, and says when it cannot", async ({ page }) => {
  const baselines = [
    { screen: "movers", session_date: "2026-12-11", cutoff: "2026-12-11T14:35:00Z", rows: [{ symbol: "AAPL", close: 200 }] },
    { screen: "close", session_date: "2026-12-10", cutoff: "2026-12-10T20:55:00Z", rows: [{ symbol: "AAPL", close: 152.2 }] },
  ];
  const fake = await fakeSupabase(page, { aal: "aal2", data: { snapshot, reference, days: [], baselines } });
  await open(page);
  await signIn(page);
  await expect(page.getByRole("heading", { name: /first collected price/ })).toBeVisible();

  const row = page.getByRole("table").getByRole("row", { name: /AAPL/ });
  await page.getByRole("button", { name: "Today’s movers" }).click();
  await expect(row).toContainText("$200.00");
  await expect(row).toContainText("-4.87");
  await page.getByRole("button", { name: "Since last close" }).click();
  await expect(row).toContainText("+25.00");
  expect(await seriousAccessibilityProblems(page)).toEqual([]);

  fake.data = { ...fake.data, baselines: undefined };
  await page.getByRole("button", { name: "Reload stocks" }).click();
  await expect(page.getByText("Comparison prices are unavailable right now.")).toBeVisible();
  await expect(row).toContainText("$190.25");
});

test("a slow older reload never replaces newer prices", async ({ page }) => {
  const fake = await fakeSupabase(page, { aal: "aal2" });
  await open(page);
  await signIn(page);
  const table = page.getByRole("table");
  await expect(table.getByRole("row", { name: /AAPL/ })).toContainText("$190.25");

  let release = () => {};
  fake.hold = new Promise((resolve) => { release = resolve; });
  await page.getByRole("button", { name: "Reload stocks" }).click();
  await expect.poll(() => fake.calls.filter((call) => call.endsWith("latest_private_snapshot")).length).toBe(2);

  fake.hold = undefined;
  fake.data = { ...fake.data, snapshot: { ...snapshot, cutoff: "2026-12-11T16:05:00Z", published_at: "2026-12-11T16:05:30Z",
    rows: [{ symbol: "AAPL", close: 191, bar_end: "2026-12-11T16:05:00Z" }, ...snapshot.rows.slice(1)] } };
  await page.getByRole("button", { name: "Reload stocks" }).click();
  await expect(table.getByRole("row", { name: /AAPL/ })).toContainText("$191.00");

  release();
  await page.clock.runFor(1000);
  await expect(table.getByRole("row", { name: /AAPL/ })).toContainText("$191.00");
  await expect(page.getByText("Published 11:05 AM ET.", { exact: false })).toBeVisible();
});

test("has no serious accessibility problems on the sign-in form or the prices table", async ({ page }) => {
  await fakeSupabase(page);
  await open(page);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  expect(await seriousAccessibilityProblems(page)).toEqual([]);

  await signIn(page);
  await expect(page.getByRole("heading", { name: "Enter your sign-in code" })).toBeVisible();
  expect(await seriousAccessibilityProblems(page)).toEqual([]);

  await page.getByLabel("6-digit code from your authenticator app").fill("123456");
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page.getByRole("table").getByRole("row", { name: /AAPL/ })).toBeVisible();
  expect(await seriousAccessibilityProblems(page)).toEqual([]);

  await page.setViewportSize({ width: 320, height: 720 });
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
});

test("shows market cap and P/E with their date, and keeps prices without them", async ({ page }) => {
  const fundamentals = [{ symbol: "AAPL", market_cap: 3_000_000_000_000, pe_ratio: 31.25, fetched_at: "2026-12-10T22:00:00Z" }];
  const fake = await fakeSupabase(page, { aal: "aal2", data: { snapshot, reference, days: [], fundamentals } });
  await open(page);
  await signIn(page);
  const apple = page.getByRole("row", { name: /AAPL/ });
  await expect(apple).toContainText("$3T");
  await expect(apple).toContainText("31.25");
  await expect(page.getByText("Market cap and P/E from Finnhub, fetched Thu, Dec 10, 2026.")).toBeVisible();

  fake.data.fundamentals = undefined;
  await page.reload();
  await expect(page.getByText("Market cap and P/E are unavailable right now.")).toBeVisible();
  await expect(apple).toContainText("$190.25");
});

test("a stalled fundamentals request never holds back prices", async ({ page }) => {
  await fakeSupabase(page, { aal: "aal2", holdFundamentals: new Promise(() => {}) });
  await open(page);
  await signIn(page);
  await expect(page.getByRole("row", { name: /AAPL/ })).toContainText("$190.25");
  await expect(page.getByText("Loading market cap and P/E…")).toBeVisible();
});

test("compares two stocks from the loaded snapshot", async ({ page }) => {
  await fakeSupabase(page, { aal: "aal2", data: { snapshot, reference, days: [], fundamentals: [
    { symbol: "AAPL", market_cap: 3000000000000, pe_ratio: 30, fetched_at: "2026-12-10T22:00:00Z" },
    { symbol: "MSFT", market_cap: 2000000000000, pe_ratio: 40, fetched_at: "2026-12-10T22:00:00Z" },
  ] } });
  await open(page);
  await signIn(page);
  await page.getByRole("button", { name: "Compare" }).click();
  await page.getByRole("combobox", { name: "First stock" }).selectOption("MSFT");
  await page.getByRole("combobox", { name: "Second stock" }).selectOption("ZZZZ");
  await expect(page.getByRole("heading", { name: "MSFT against Information Technology (2 stocks)" })).toBeVisible();
  await expect(page.getByText("ZZZZ is not on the map: it has no market cap or P/E ratio.")).toBeVisible();
  await expect(page.getByRole("img", { name: /stocks, with MSFT marked/ })).toBeVisible();
  await expect(page.locator(".sector-card").first().locator("dl").first()).toContainText("Sector middle35");
  await expect(page.getByRole("row", { name: /^Price/ })).toContainText("bar ended Dec 11, 10:53 AM ET (older bar)");
  await expect(page.getByRole("row", { name: /^Size rank, all stocks/ })).toContainText("#2 of 2");
  expect(await seriousAccessibilityProblems(page)).toEqual([]);

  await page.setViewportSize({ width: 320, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("draws today and five-day price lines, and keeps prices without them", async ({ page }) => {
  const fake = await fakeSupabase(page, { aal: "aal2" });
  await open(page);
  await signIn(page);
  await expect(page.getByText("Price lines are unavailable right now.")).toBeVisible();
  await expect(page.getByRole("row", { name: /AAPL/ })).toContainText("$190.25");

  fake.data.history = [{ symbol: "AAPL", session_date: "2026-12-11",
    today: [180, 190.25], week: [200, 180, 190.25], week_days: [2, 1, 1] }];
  await page.getByRole("button", { name: "Reload stocks" }).click();
  const row = page.getByRole("row", { name: /AAPL/ });
  await expect(row.getByRole("img", { name: "AAPL price today" })).toBeVisible();
  await expect(row).toContainText("▲ +5.69%");
  await expect(row).toContainText("▼ -4.87%");
  await expect(page.getByRole("row", { name: /MSFT/ }).getByRole("img")).toHaveCount(0);
  expect(await seriousAccessibilityProblems(page)).toEqual([]);

  await page.setViewportSize({ width: 320, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
