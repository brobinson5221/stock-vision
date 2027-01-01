import { readFile } from "node:fs/promises";
import { expect, test, type Page, type Route } from "@playwright/test";
import { seriousAccessibilityProblems } from "./axe";
import { previousSession } from "../src/features/private/market";
import { openSection, openView } from "./menu";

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
    expires_at: Math.floor(Date.parse("2030-01-01T00:00:00Z") / 1000), refresh_token: `refresh-${aal}`,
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
  data: { snapshot: object | null; reference: object[]; days: object[]; diary?: object[]; fundamentals?: object[]; history?: object[]; news?: { symbol: string }[]; moves?: object[]; closes?: object[]; volume?: object[]; earnings?: object[]; splits?: object[]; candles?: object[]; ranges?: object[]; typical?: { symbol: string }[] | "broken"; dividends?: object; indexes?: object; range?: object[]; sweepDays?: object[]; emails?: object[]; doubts?: object[]; alertLog?: object[] | "broken"; filings?: { symbol: string }[]; surprises?: { symbol: string }[]; ratings?: { symbol: string }[]; insiders?: { symbol: string }[]; companies?: { symbol: string }[] };
  storeDown: boolean;
  /** When set, snapshot requests wait for this before answering. */
  hold?: Promise<void>;
  holdFundamentals?: Promise<void>;
  alerts?: { symbol: string; above: number | null; below: number | null; move?: number | null; unusual?: boolean }[];
  noMoveColumn?: boolean;
  /** The morning email's stored list; left unset, the view answers like a project without the migration. */
  email?: { device: string; symbols: string[] } | null;
  noUnusualColumn?: boolean;
  limits?: { quiet_start: string | null; quiet_end: string | null; daily_limit: number | null; sector_move?: number | null };
  calls: string[];
  /** Unset, the view answers like a project without the migration. */
  filterAlerts?: Record<string, unknown>[];
  filterWritesFail?: boolean;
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
      if (view === "private_move_baselines") {
        return fake.data.moves ? json(route, fake.data.moves) : json(route, { message: "relation does not exist" }, 404);
      }
      if (view === "private_close_diary" && fake.data.diary) return json(route, fake.data.diary);
      if (view === "private_daily_closes" && fake.data.closes) return json(route, fake.data.closes);
      if (view === "private_daily_ranges") {
        return fake.data.ranges ? json(route, fake.data.ranges) : json(route, { message: "relation does not exist" }, 404);
      }
      if (view === "private_hour_baseline" && fake.data.hour) return json(route, fake.data.hour);
      if (view === "private_opening_range" && fake.data.range) return json(route, fake.data.range);
      if (view === "private_price_doubts" && fake.data.doubts) return json(route, fake.data.doubts);
      if (view === "private_volume_marks" && fake.data.volumeMarks) {
        const mark = url.searchParams.get("mark")?.slice(3);
        const day = url.searchParams.get("session_date");
        const before = url.searchParams.get("cutoff")?.slice(4);
        return json(route, fake.data.volumeMarks.filter((row) =>
          (!mark || row.mark === mark) && (!day?.startsWith("eq.") || row.session_date === day.slice(3)) &&
          (!before || Date.parse(row.cutoff) <= Date.parse(before))));
      }
      if (view === "private_day_volume") {
        return fake.data.volume ? json(route, fake.data.volume) : json(route, { message: "relation does not exist" }, 404);
      }
      if (view === "private_daily_closes" && fake.data.closes) return json(route, fake.data.closes);
      if (view === "private_close_diary" && fake.data.diary) return json(route, fake.data.diary);
      if (view === "private_sweep_days" && fake.data.sweepDays) return json(route, fake.data.sweepDays);
      if (view === "private_emails" && fake.data.emails) return json(route, fake.data.emails);
      if (view === "private_move_baselines") {
        return fake.data.moves ? json(route, fake.data.moves) : json(route, { message: "relation does not exist" }, 404);
      }
      if (view === "private_change_baselines") {
        return fake.data.baselines
          ? json(route, fake.data.baselines)
          : json(route, { message: "relation does not exist" }, 404);
      }
      if (view === "private_surprises" && fake.data.surprises) {
        const wanted = new URL(route.request().url()).searchParams.get("symbol");
        return json(route, fake.data.surprises.filter((row) => `eq.${row.symbol}` === wanted));
      }
      if (view === "private_filings" && fake.data.filings) {
        const wanted = url.searchParams.get("symbol");
        return json(route, fake.data.filings.filter((row) => `eq.${row.symbol}` === wanted));
      }
      if (view === "private_insiders" && fake.data.insiders) {
        const wanted = url.searchParams.get("symbol");
        return json(route, fake.data.insiders.filter((row) => `eq.${row.symbol}` === wanted));
      }
      if (view === "private_companies" && fake.data.companies) {
        const wanted = url.searchParams.get("symbol");
        return json(route, fake.data.companies.filter((row) => `eq.${row.symbol}` === wanted));
      }
      if (view === "private_analyst_ratings" && fake.data.ratings) {
        const wanted = url.searchParams.get("symbol");
        return json(route, fake.data.ratings.filter((row) => `eq.${row.symbol}` === wanted));
      }
      if (view === "private_news" && fake.data.news) {
        const wanted = url.searchParams.get("symbol");
        return json(route, fake.data.news.filter((row) => `eq.${row.symbol}` === wanted));
      }
      if (view === "private_earnings" && fake.data.earnings) return json(route, fake.data.earnings);
      if (view === "private_splits" && fake.data.splits) return json(route, fake.data.splits);
      if (view === "private_indexes") {
        // Left unset, the view answers like a project without the migration.
        return fake.data.indexes ? json(route, fake.data.indexes)
          : json(route, { code: "PGRST205", message: "relation does not exist" }, 404);
      }
      if (view === "private_dividends") {
        // Left unset, the view answers like a project without the migration.
        return fake.data.dividends ? json(route, fake.data.dividends) : json(route, { message: "relation does not exist" }, 404);
      }
      if (view === "private_email_watchlist" && fake.email !== undefined) {
        const mine = url.searchParams.get("device") === `eq.${fake.email?.device}`;
        if (request.method() === "POST") fake.email = request.postDataJSON();
        if (request.method() === "PATCH") {
          if (!mine) return json(route, []);
          fake.email = { ...fake.email!, ...request.postDataJSON() };
          return json(route, [{ device: fake.email!.device }]);
        }
        if (request.method() === "DELETE" && mine) fake.email = null;
        return route.fulfill({ status: 204, headers: { "access-control-allow-origin": "*" } });
      }
      if (view === "private_filter_alerts") {
        if (!fake.filterAlerts) return json(route, { code: "PGRST205", message: "no such view" }, 404);
        if (request.method() === "GET") return json(route, fake.filterAlerts);
        if (fake.filterWritesFail) return json(route, { message: "unavailable" }, 500);
        const chosen = (row: Record<string, unknown>) => ["name", "device"].every((key) =>
          !url.searchParams.has(key) || url.searchParams.get(key) === `eq.${row[key]}`);
        if (request.method() === "POST") {
          const next = request.postDataJSON() as Record<string, unknown>;
          fake.filterAlerts = [...fake.filterAlerts.filter((row) => row.name !== next.name), next];
        } else if (request.method() === "PATCH") {
          fake.filterAlerts = fake.filterAlerts.map((row) => chosen(row) ? { ...row, ...request.postDataJSON() } : row);
        } else if (request.method() === "DELETE") {
          fake.filterAlerts = fake.filterAlerts.filter((row) => !chosen(row));
        }
        return route.fulfill({ status: 204, headers: { "access-control-allow-origin": "*" } });
      }
      if (view === "private_price_alerts" && fake.alerts) {
        if (request.method() === "GET") {
          const select = url.searchParams.get("select") ?? "";
          if ((fake.noMoveColumn && select.includes("move")) || (fake.noUnusualColumn && select.includes("unusual"))) {
            return route.fulfill({
              status: 400, contentType: "application/json", headers: { "access-control-allow-origin": "*" },
              body: JSON.stringify({ code: "42703", message: "column does not exist" }),
            });
          }
          return json(route, fake.alerts);
        }
        if (request.method() === "POST") {
          // An upsert changes only the columns it sends.
          for (const sent of [request.postDataJSON()].flat() as NonNullable<typeof fake.alerts>) {
            const old = fake.alerts.find((alert) => alert.symbol === sent.symbol);
            if (old) Object.assign(old, sent);
            else fake.alerts.push({ above: null, below: null, ...sent });
          }
        } else {
          const gone = url.searchParams.get("symbol")?.replace("eq.", "");
          fake.alerts = fake.alerts.filter((alert) => alert.symbol !== gone);
        }
        return route.fulfill({ status: 204, headers: { "access-control-allow-origin": "*" } });
      }
      if (view === "private_database_size") {
        return json(route, [{ bytes: 61 * 1024 * 1024, snapshot_bytes: 1024 * 1024, sessions: 1 }]);
      }
      if (view === "private_alert_settings" && fake.limits) {
        if (request.method() === "GET") return json(route, [fake.limits]);
        fake.limits = { ...fake.limits, ...request.postDataJSON() };
        return route.fulfill({ status: 204, headers: { "access-control-allow-origin": "*" } });
      }
      if (view === "private_alert_log") {
        if (fake.data.alertLog === "broken") return json(route, { message: "unavailable" }, 500);
        // Left unset, the view answers like a project without the migration.
        if (!fake.data.alertLog) return json(route, { code: "PGRST205", message: "no such view" }, 404);
        return json(route, fake.data.alertLog);
      }
      if (view === "private_typical_day") {
        if (fake.data.typical === "broken") return json(route, { message: "unavailable" }, 500);
        const wanted = url.searchParams.get("symbol");
        return fake.data.typical
          ? json(route, fake.data.typical.filter((row) => `eq.${row.symbol}` === wanted))
          : json(route, { message: "relation does not exist" }, 404);
      }
      if (view === "private_day_candles") {
        return fake.data.candles
          ? json(route, fake.data.candles)
          : json(route, { message: "relation does not exist" }, 404);
      }
      // Left unset, the view answers like a project without the migration.
      if (view === "private_fundamentals") {
        if (fake.holdFundamentals) await fake.holdFundamentals;
        return fake.data.fundamentals
          ? json(route, fake.data.fundamentals.slice(0, Number(url.searchParams.get("limit") ?? Infinity)))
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

// The filters and the source details sit in closed panels; these tests work with them open.
// The filters panel itself is covered by "keeps the filters behind a button that counts them".
test.beforeEach(({ page }) => page.addInitScript(() => {
  const opened = new WeakSet<Element>();
  new MutationObserver(() => {
    for (const panel of document.querySelectorAll<HTMLDetailsElement>(".filters-panel, .source-details")) {
      if (opened.has(panel)) continue;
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
  await expect(page.getByText("Database: 61 MB of the free 500 MB used.", { exact: false })).toBeVisible();
  await expect(page.getByText("Data source: Public.com 1-minute bars (private).")).toBeVisible();
  await expect(page.getByText(/Market open\. Closes in 4 h \d+ min \(Sat, /)).toBeVisible();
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
  await expect(page.getByRole("button", { name: "My stocks" })).not.toHaveAttribute("aria-current");

  await openView(page, "My watchlist (0)");
  await expect(page.getByText("Your watchlist is empty.")).toBeVisible();
  await expect(table).toHaveCount(0);

  await openView(page, "All stocks");
  await page.getByRole("button", { name: "Watch MSFT" }).click();
  await expect(page.getByRole("button", { name: "Remove MSFT from watchlist" })).toBeVisible();
  await openSection(page, "My watchlist");
  await expect(page.getByRole("button", { name: "My watchlist (1)" })).toBeVisible();

  await openView(page, "My watchlist (1)");
  await expect(table.getByRole("rowheader")).toHaveText(["MSFT"]);
  expect(await page.evaluate(() => localStorage.getItem("stock-vision:watchlist:v1"))).toBe('["MSFT"]');

  // The session survives a reload in this tab, so the page opens straight to the table.
  await page.reload();
  await openSection(page, "My watchlist");
  await expect(page.getByRole("button", { name: "My watchlist (1)" })).toBeVisible();
  await openView(page, "My watchlist (1)");
  await expect(table.getByRole("rowheader")).toHaveText(["MSFT"]);

  await page.getByRole("button", { name: "Remove MSFT from watchlist" }).click();
  await expect(page.getByText("Your watchlist is empty.")).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("stock-vision:watchlist:v1"))).toBe("[]");
});

test("adds pasted tickers to the watchlist and names the ones it cannot find", async ({ page }) => {
  await fakeSupabase(page, { aal: "aal2" });
  await open(page);
  await signIn(page);

  await openView(page, "My watchlist (0)");
  await page.getByText("Paste tickers").click();
  const box = page.getByRole("textbox", { name: "Tickers to add" });
  await box.fill("msft, AAPL\nnope");
  await page.getByRole("button", { name: "Add to watchlist" }).click();

  await expect(page.getByRole("table").getByRole("rowheader")).toHaveText(["AAPL", "MSFT"]);
  await expect(page.getByText("Added 2. Not found: NOPE.")).toBeVisible();
  await expect(box).toHaveValue("NOPE");
  expect(await page.evaluate(() => localStorage.getItem("stock-vision:watchlist:v1"))).toBe('["MSFT","AAPL"]');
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

  await openView(page, "My watchlist (1)");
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

  await openSection(page, "My watchlist");
  await expect(page.getByRole("button", { name: "My watchlist (1)" })).toBeVisible();
  await openSection(page, "All stocks");
  await page.getByRole("button", { name: "Watch MSFT" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "wouldn't save your watchlist" })).toBeVisible();
  await openSection(page, "My watchlist");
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
  await openView(page, "Today’s movers");
  await expect(row).toContainText("$200.00");
  await expect(row).toContainText("-4.87");
  await openView(page, "Since last close");
  await expect(row).toContainText("+25.00");
  expect(await seriousAccessibilityProblems(page)).toEqual([]);

  fake.data = { ...fake.data, baselines: undefined };
  await page.getByRole("button", { name: "Reload stocks" }).click();
  await expect(page.getByText("Comparison prices are unavailable right now.")).toBeVisible();
  await expect(row).toContainText("$190.25");
});

test("lists opening gaps, and withholds them after an early stop", async ({ page }) => {
  const stored = (screen: string, cutoff: string, close: number) => ({
    screen, session_date: cutoff.slice(0, 10), cutoff, rows: [{ symbol: "AAPL", close, bar_end: cutoff }],
  });
  const opening = stored("movers", "2026-12-11T14:35:00Z", 200);
  const baselines = [opening, stored("close", "2026-12-10T20:55:00Z", 190)];
  const fake = await fakeSupabase(page, { aal: "aal2", data: { snapshot, reference, days: [], baselines } });
  await open(page);
  await signIn(page);
  await openView(page, "Gaps");
  await expect(page.getByRole("table", { name: "Gap up (1)" }).getByRole("row", { name: /AAPL/ }))
    .toContainText("$190.00$200.00+5.26%$190.25-4.88%");
  await expect(page.getByText("No stocks opened 2% or more below the last close.")).toBeVisible();
  expect(await seriousAccessibilityProblems(page)).toEqual([]);

  await page.setViewportSize({ width: 320, height: 720 });
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

  fake.data = { ...fake.data, baselines: [opening, stored("close", "2026-12-10T17:15:00Z", 190)] };
  await page.reload();
  await openView(page, "Gaps");
  await expect(page.getByText("Collection stopped early in the previous session", { exact: false })).toBeVisible();
  await expect(page.getByRole("table")).toHaveCount(0);
});

test("lists unusual volume, and says when it cannot", async ({ page }) => {
  // Newest day first, as the page asks for them.
  const marks = ["2026-12-11", "2026-12-10", "2026-12-09", "2026-12-08", "2026-12-07", "2026-12-04"].map((day, at) => ({
    session_date: day, mark: "11:00:00", cutoff: `${day}T16:00:00Z`,
    volumes: at ? { AAPL: 1_000_000, MSFT: 1_000_000 } : { AAPL: 3_500_000, MSFT: 1_500_000 },
  }));
  // A total from after the shown sweep, which the page must not use yet.
  const later = { session_date: "2026-12-11", mark: "11:30:00", cutoff: "2026-12-11T16:30:00Z",
    volumes: { AAPL: 9_000_000, MSFT: 9_000_000 } };
  const data = { snapshot, reference, days: [], volumeMarks: [later, ...marks] };
  const fake = await fakeSupabase(page, { aal: "aal2", data });
  await open(page);
  await signIn(page);
  await openView(page, "Unusual volume");
  const table = page.getByRole("table", { name: "Unusual volume (1)" });
  await expect(table.getByRole("row", { name: /AAPL/ })).toContainText("3.5M1M3.5×");
  await expect(table.getByRole("row", { name: /MSFT/ })).toHaveCount(0);
  await expect(page.getByText(/by 11:00 AM .* over up to 5 earlier full trading days/)).toBeVisible();
  expect(await seriousAccessibilityProblems(page)).toEqual([]);

  await page.setViewportSize({ width: 320, height: 720 });
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.setViewportSize({ width: 1280, height: 720 });

  // A failed read is tried again by the next minute's reload, with the same snapshot.
  fake.data = { ...fake.data, volumeMarks: undefined };
  await page.clock.fastForward("01:01");
  await expect(page.getByText("Unusual volume is unavailable right now.")).toBeVisible();
  fake.data = { ...fake.data, volumeMarks: marks };
  await page.clock.fastForward("01:01");
  await expect(table).toBeVisible();

  const states: [typeof marks | undefined, string][] = [
    [marks.slice(0, 5), "Not enough days yet: 4 of the 5"],
    [marks.slice(1), "No half-hour volume total is stored for this day yet."],
    [undefined, "Unusual volume is unavailable right now."],
  ];
  for (const [volumeMarks, message] of states) {
    fake.data = { ...fake.data, volumeMarks };
    await openView(page, "All stocks");
    await openView(page, "Unusual volume");
    await expect(page.getByText(message, { exact: false })).toBeVisible();
    await expect(page.getByRole("table")).toHaveCount(0);
  }
});

test("lists the close diary newest first, and says when it cannot", async ({ page }) => {
  const diary = [
    { session_date: "2026-12-10", summary: "At 4:00 PM ET, 2 of 3 stocks were up." },
    { session_date: "2026-12-09", summary: "At 4:00 PM ET, 1 of 3 stocks were up." },
  ];
  const fake = await fakeSupabase(page, { aal: "aal2", data: { snapshot, reference, days: [], diary } });
  await open(page);
  await signIn(page);
  await openView(page, "Close diary");
  await expect(page.getByRole("heading", { level: 3 })).toHaveText(["Thu, Dec 10, 2026", "Wed, Dec 9, 2026"]);
  await expect(page.getByText("2 of 3 stocks were up.")).toBeVisible();
  expect(await seriousAccessibilityProblems(page)).toEqual([]);

  fake.data = { ...fake.data, diary: undefined };
  await openView(page, "All stocks");
  await openView(page, "Close diary");
  await expect(page.getByText("The close diary is unavailable right now.")).toBeVisible();
  });

test("shows what updated, what is missing, and which emails went out", async ({ page }) => {
  const email = (report: string, session_date: string, sent: boolean) =>
    ({ report, session_date, sent, recorded_at: `${session_date}T13:30:00Z` });
  const fake = await fakeSupabase(page, { aal: "aal2", data: {
    snapshot, reference, days: [],
    sweepDays: [{ session_date: "2026-12-11", stored: 18 }, { session_date: "2026-12-10", stored: 74 }],
    emails: [email("morning_brief", "2026-12-10", true), email("morning_brief", "2026-12-11", false)],
  } });
  await open(page);
  await signIn(page);
  await page.getByRole("button", { name: "Status" }).click();
  await expect(page.getByText("Stocks without a price: 1 of 3 (ZZZZ)")).toBeVisible();
  const days = page.getByRole("table", { name: "Recent sessions" });
  await expect(days.getByRole("row", { name: "Fri, Dec 11, 2026" })).toContainText("18 so far");
  await expect(days.getByRole("row", { name: "Thu, Dec 10, 2026" })).toContainText("74 of 77, 3 missing");
  await expect(days.getByRole("row")).toHaveCount(3);
  const emails = page.getByRole("table", { name: "Emails" });
  await expect(emails.getByRole("row")).toHaveText([/Email/, /Dec 11, 2026Failed/, /Dec 10, 2026Sent 8:30 AM ET/]);
  expect(await seriousAccessibilityProblems(page)).toEqual([]);

  fake.data = { ...fake.data, sweepDays: undefined, emails: undefined };
  await openView(page, "All stocks");
  await page.getByRole("button", { name: "Status" }).click();
  await expect(page.getByText("Sweep counts are unavailable right now.")).toBeVisible();
  await expect(page.getByText("Email records are unavailable right now.")).toBeVisible();
});

test("lists new highs and lows of the collected prices", async ({ page }) => {
  const history = [
    { symbol: "AAPL", session_date: "2026-12-11", today: [188, 190.25], week: [189, 190.25], week_days: [2, 1] },
    { symbol: "MSFT", session_date: "2026-12-11", today: [412, 410.5], week: [400, 410.5], week_days: [2, 1] },
  ];
  await fakeSupabase(page, { aal: "aal2", data: { snapshot, reference, days: [], history } });
  await open(page);
  await signIn(page);
  await openView(page, "Highs & lows");
  await expect(page.getByRole("table", { name: "New day high (1)" }).getByRole("row", { name: /AAPL/ }))
    .toContainText("$190.25$188.00+1.20%");
  await expect(page.getByRole("table", { name: "New day low (1)" }).getByRole("row", { name: /MSFT/ })).toBeVisible();
  await expect(page.getByRole("table", { name: "New 2-session high (1)" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "New 2-session low (0)" })).toBeVisible();

  await page.setViewportSize({ width: 320, height: 720 });
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("lists stocks that swung across the last close since this morning", async ({ page }) => {
  const stored = (screen: string, cutoff: string, prices: Record<string, number>) => ({
    screen, session_date: cutoff.slice(0, 10), cutoff,
    rows: Object.entries(prices).map(([symbol, close]) => ({ symbol, close, bar_end: cutoff })),
  });
  const baselines = [
    stored("movers", "2026-12-11T14:35:00Z", { AAPL: 200, MSFT: 390 }),
    stored("close", "2026-12-10T20:55:00Z", { AAPL: 195, MSFT: 400 }),
  ];
  await fakeSupabase(page, { aal: "aal2", data: { snapshot, reference, days: [], baselines } });
  await open(page);
  await signIn(page);
  await openView(page, "Today");
  await page.getByLabel("List").selectOption("reversals");
  await expect(page.getByRole("table", { name: "Down this morning, up now (1 of 1)" }).getByRole("row", { name: /MSFT/ }))
    .toContainText("-2.50%$410.50");
  await expect(page.getByRole("table", { name: "Up this morning, down now (1 of 1)" }).getByRole("row", { name: /AAPL/ }))
    .toContainText("+2.56%$190.25");
  await expect(page.getByText("1% or more on one side", { exact: false })).toBeVisible();
  expect(await seriousAccessibilityProblems(page)).toEqual([]);

  await page.setViewportSize({ width: 320, height: 720 });
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("lists breakouts from the first half hour's range", async ({ page }) => {
  const range = [
    { symbol: "AAPL", session_date: "2026-12-11", low: 185, high: 188, prices: 6 },
    { symbol: "MSFT", session_date: "2026-12-11", low: 411, high: 415, prices: 6 },
  ];
  await fakeSupabase(page, { aal: "aal2", data: { snapshot, reference, days: [], range } });
  await open(page);
  await signIn(page);
  await openView(page, "Today");
  await page.getByLabel("List").selectOption("breakouts");
  await expect(page.getByRole("table", { name: "Above the first half hour (1 of 1)" }).getByRole("row", { name: /AAPL/ }))
    .toContainText("$188.00$190.25+1.20%");
  // MSFT's shown price is old, so it is left out rather than called a breakout.
  await expect(page.getByRole("heading", { name: "Below the first half hour (0 of 0)" })).toBeVisible();
  await expect(page.getByText("2 without enough prices to compare are left out.", { exact: false })).toBeVisible();
  expect(await seriousAccessibilityProblems(page)).toEqual([]);

  await page.setViewportSize({ width: 320, height: 720 });
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("lists the gaps that have closed today", async ({ page }) => {
  const stored = (screen: string, cutoff: string, close: number) => ({
    screen, session_date: cutoff.slice(0, 10), cutoff, rows: [{ symbol: "AAPL", close, bar_end: cutoff }],
  });
  const baselines = [stored("movers", "2026-12-11T14:35:00Z", 200), stored("close", "2026-12-10T20:55:00Z", 190)];
  const history = [{ symbol: "AAPL", session_date: "2026-12-11", today: [200, 189.5, 190.25], week: [200], week_days: [1] }];
  await fakeSupabase(page, { aal: "aal2", data: { snapshot, reference, days: [], baselines, history } });
  await open(page);
  await signIn(page);
  await openView(page, "Today");
  await page.getByLabel("List").selectOption("closed-gaps");
  await expect(page.getByRole("table", { name: "Gaps closed (1 of 1)" }).getByRole("row", { name: /AAPL/ }))
    .toContainText("$190.00$200.00+5.26%$190.25");
  expect(await seriousAccessibilityProblems(page)).toEqual([]);

  await page.setViewportSize({ width: 320, height: 720 });
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("ranks today's recoveries from the lowest stored price", async ({ page }) => {
  const history = [
    { symbol: "AAPL", session_date: "2026-12-11", today: [188, 180, 190.25], week: [188, 190.25], week_days: [1, 1] },
    { symbol: "MSFT", session_date: "2026-12-11", today: [412, 410.5], week: [412, 410.5], week_days: [1, 1] },
  ];
  await fakeSupabase(page, { aal: "aal2", data: { snapshot, reference, days: [], history } });
  await open(page);
  await signIn(page);
  await openView(page, "Today");
  await expect(page.getByLabel("List")).toHaveValue("recoveries");
  await expect(page.getByRole("table", { name: "Biggest recoveries (1 of 1)" }).getByRole("row", { name: /AAPL/ }))
    .toContainText("$180.00$190.25+5.69%");
  await expect(page.getByText("lowest stored five-minute price", { exact: false })).toBeVisible();
  expect(await seriousAccessibilityProblems(page)).toEqual([]);

  await page.setViewportSize({ width: 320, height: 720 });
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("lists the stocks on more than one list, and names what it could not count", async ({ page }) => {
  const history = [
    { symbol: "AAPL", session_date: "2026-12-11", today: [188, 180, 190.25], week: [188, 190.25], week_days: [1, 1] },
  ];
  const moves = [{ symbol: "AAPL", cutoff: snapshot.cutoff, move: 1.3, usual: 0.2, samples: 300 }];
  await fakeSupabase(page, { aal: "aal2", data: { snapshot, reference, days: [], history, moves } });
  await open(page);
  await signIn(page);
  await openView(page, "Today");
  await page.getByLabel("List").selectOption("signals");
  await expect(page.getByRole("table", { name: "On more than one list (1 of 1)" }).getByRole("row", { name: /AAPL/ }))
    .toContainText("New day high · Big climb from the day’s low · Unusual 5-minute move up");
  await expect(page.getByText(/^Not counted right now:.*gaps/)).toBeVisible();
  expect(await seriousAccessibilityProblems(page)).toEqual([]);

  await page.setViewportSize({ width: 320, height: 720 });
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("ranks the past hour's moves with the times compared", async ({ page }) => {
  const start = new Date(Date.parse(snapshot.cutoff) - 3_600_000).toISOString();
  const hour = [{ latest_cutoff: snapshot.cutoff, cutoff: start, rows: [{ symbol: "AAPL", close: 200, bar_end: start }] }];
  await fakeSupabase(page, { aal: "aal2", data: { snapshot, reference, days: [], hour } });
  await open(page);
  await signIn(page);
  await openView(page, "Today");
  await page.getByLabel("List").selectOption("hour");
  await expect(page.getByRole("table", { name: "Biggest moves (1 of 1)" }).getByRole("row", { name: /AAPL/ }))
    .toContainText("$200.00$190.25-4.88%");
  await expect(page.getByText("left out", { exact: false })).toBeVisible();
  expect(await seriousAccessibilityProblems(page)).toEqual([]);

  await page.setViewportSize({ width: 320, height: 720 });
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("lists stocks ending near their high or low", async ({ page }) => {
  const history = [
    { symbol: "AAPL", session_date: "2026-12-11", today: [180, 188, 190.25], week: [188, 190.25], week_days: [1, 1] },
    { symbol: "MSFT", session_date: "2026-12-11", today: [412, 410.5], week: [412, 410.5], week_days: [1, 1] },
  ];
  await fakeSupabase(page, { aal: "aal2", data: { snapshot, reference, days: [], history } });
  await open(page);
  await signIn(page);
  await openView(page, "Today");
  await page.getByLabel("List").selectOption("finishes");
  await expect(page.getByRole("table", { name: "Near the high (1 of 1)" }).getByRole("row", { name: /AAPL/ }))
    .toContainText("$180.00$190.25$190.25100%");
  await expect(page.getByRole("table", { name: "Near the low (1 of 1)" }).getByRole("row", { name: /MSFT/ }))
    .toContainText("0%");
  await expect(page.getByText("not the exchange’s official figures", { exact: false })).toBeVisible();
  expect(await seriousAccessibilityProblems(page)).toEqual([]);

  await page.setViewportSize({ width: 320, height: 720 });
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("lists stocks that climbed bit by bit", async ({ page }) => {
  // AAPL climbs in even steps to its shown price; MSFT has too few prices.
  const climb = Array.from({ length: 12 }, (_, index) => 179.25 + index);
  const history = [
    { symbol: "AAPL", session_date: "2026-12-11", today: climb, week: [188, 190.25], week_days: [1, 1] },
    { symbol: "MSFT", session_date: "2026-12-11", today: [412, 410.5], week: [412, 410.5], week_days: [1, 1] },
  ];
  await fakeSupabase(page, { aal: "aal2", data: { snapshot, reference, days: [], history } });
  await open(page);
  await signIn(page);
  await openView(page, "Today");
  await page.getByLabel("List").selectOption("steady");
  await expect(page.getByRole("table", { name: "Steady climbers (1 of 1)" }).getByRole("row", { name: /AAPL/ }))
    .toContainText("$179.25$190.25+6.14%9% of the rise");
  expect(await seriousAccessibilityProblems(page)).toEqual([]);

  await page.setViewportSize({ width: 320, height: 720 });
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("follows the previous session's biggest moves, and names both days", async ({ page }) => {
  const closes = [["09", 180, 420], ["10", 189, 399]].map(([day, aapl, msft]) => ({
    session_date: `2026-12-${day}`, cutoff: `2026-12-${day}T21:00:00Z`, closes: { AAPL: aapl, MSFT: msft },
  }));
  const fake = await fakeSupabase(page, { aal: "aal2", data: { snapshot, reference, days: [] } });
  await open(page);
  await signIn(page);
  await openView(page, "Today");
  await page.getByLabel("List").selectOption("day-after");
  await expect(page.getByText("Stored daily prices are unavailable right now.")).toBeVisible();
  fake.data.closes = closes;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("table", { name: "Jumped on Thu, Dec 10, 2026 (1)" }).getByRole("row", { name: /AAPL/ }))
    .toContainText("+5.00%$189.00$190.25+0.66%");
  await expect(page.getByRole("table", { name: "Dropped on Thu, Dec 10, 2026 (1)" }).getByRole("row", { name: /MSFT/ }))
    .toContainText("-5.00%$399.00");
  await expect(page.getByText("on Fri, Dec 11, 2026", { exact: false })).toBeVisible();
  expect(await seriousAccessibilityProblems(page)).toEqual([]);

  await page.setViewportSize({ width: 320, height: 720 });
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("shows sectors speeding up or fading, and says when history is short", async ({ page }) => {
  // The end, middle and start of two ten-session spans that end on December 11.
  const closes = [["2026-11-12", 200, 400], ["2026-11-27", 200, 400], ["2026-12-11", 190, 420]].map(
    ([date, aapl, msft]) => ({
      session_date: date, cutoff: `${date}T21:00:00Z`, closes: { AAPL: aapl, MSFT: msft },
    }));
  const splits = [{ fetched_at: "2026-12-10T22:00:00Z", rows: [] }];
  const fake = await fakeSupabase(page, { aal: "aal2", data: { snapshot, reference, days: [], splits } });
  await open(page, "2026-12-11T21:03:00Z");
  await signIn(page);
  await openView(page, "Sector trends");
  await expect(page.getByText("Stored daily prices are unavailable right now.")).toBeVisible();
  fake.data.closes = closes.slice(1);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Not enough history yet.", { exact: false })).toBeVisible();
  await expect(page.getByRole("table")).toHaveCount(0);

  fake.data.closes = closes;
  await page.reload();
  await openView(page, "Sector trends");
  await expect(page.getByRole("table", { name: "Sector trends" }).getByRole("row", { name: /^Information/ }))
    .toContainText("0.00%0.00%0.00No change");
  expect(await seriousAccessibilityProblems(page)).toEqual([]);

  await page.setViewportSize({ width: 320, height: 720 });
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

  // Without a split list nothing is ranked.
  fake.data.splits = [];
  await page.reload();
  await openView(page, "Sector trends");
  await expect(page.getByText("need a current stock split list", { exact: false })).toBeVisible();
  await expect(page.getByRole("table")).toHaveCount(0);
});

test("lists stocks up several sessions in a row, and says when it cannot", async ({ page }) => {
  const days = ["11", "10", "09", "08", "07"].map((day) => ({ session_date: `2026-12-${day}`, status: "collecting" }));
  const history = [{ symbol: "AAPL", session_date: "2026-12-11", today: [],
    week: [150, 160, 170, 180, 190.25], week_days: [5, 4, 3, 2, 1] }];
  const fake = await fakeSupabase(page, { aal: "aal2", data: { snapshot, reference, days, history } });
  await open(page);
  await signIn(page);
  await openView(page, "Streaks");
  await expect(page.getByRole("table", { name: "Up in a row (1)" }).getByRole("row", { name: /AAPL/ }))
    .toContainText("4++26.83%$190.25");
  await expect(page.getByText("No stock is down 3 sessions in a row.")).toBeVisible();
  expect(await seriousAccessibilityProblems(page)).toEqual([]);

  await page.setViewportSize({ width: 320, height: 720 });
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

  fake.data = { ...fake.data, days: days.slice(0, 2) };
  await page.reload();
  await openView(page, "Streaks");
  await expect(page.getByText("Stored now: 2.", { exact: false })).toBeVisible();
  await expect(page.getByRole("table")).toHaveCount(0);
});

test("ranks the jumpiest and calmest stocks", async ({ page }) => {
  const line = (symbol: string, high: number) => ({
    symbol, session_date: "2026-12-11", today: [],
    week: [100, high, 100, 100, 100, 100, 100], week_days: [2, 2, 2, 2, 2, 2, 2],
  });
  await fakeSupabase(page, {
    aal: "aal2", data: { snapshot, reference, days: [], history: [line("AAPL", 101), line("MSFT", 108)] },
  });
  await open(page);
  await signIn(page);
  await openView(page, "Calm or jumpy");
  await expect(page.getByRole("table", { name: "Jumpiest" }).getByRole("row", { name: /MSFT/ }))
    .toContainText("8.00%$410.50");
  await expect(page.getByRole("table", { name: "Calmest" }).getByRole("row", { name: /AAPL/ }))
    .toContainText("1.00%");
  await expect(page.getByText("averaged over 1 session.", { exact: false })).toBeVisible();
  expect(await seriousAccessibilityProblems(page)).toEqual([]);

  await page.setViewportSize({ width: 320, height: 720 });
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("lists stocks that have gone quiet, and says when it cannot", async ({ page }) => {
  // The fifteen full trading days through December 11, newest first.
  const dates = ["12-11", "12-10", "12-09", "12-08", "12-07", "12-04", "12-03", "12-02", "12-01", "11-30",
    "11-25", "11-24", "11-23", "11-20", "11-19"].map((day) => `2026-${day}`);
  const ranges = dates.map((session_date, age) => ({
    session_date, cutoff: `${session_date}T21:00:00Z`,
    ranges: { AAPL: [100, age < 5 ? 101 : 104, 13], MSFT: [100, 102, 13] },
  }));
  const fake = await fakeSupabase(page, { aal: "aal2", data: { snapshot, reference, days: [] } });
  // After the close of the newest day below.
  await open(page, "2026-12-11T21:30:00Z");
  await signIn(page);
  await openView(page, "Gone quiet");
  await expect(page.getByText("Stored price ranges are unavailable right now.")).toBeVisible();

  fake.data = { ...fake.data, ranges: ranges.slice(0, 6) };
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("so it needs 15. Stored now: 6.", { exact: false })).toBeVisible();

  fake.data = { ...fake.data, ranges };
  await page.reload();
  await openView(page, "Gone quiet");
  const table = page.getByRole("table", { name: "Gone quiet (1)" });
  await expect(table.getByRole("row", { name: /AAPL/ })).toContainText("1.00%4.00%25%$190.25");
  await expect(table.getByRole("row", { name: /MSFT/ })).toHaveCount(0);
  await expect(page.getByText("A quiet stretch does not mean a move is coming", { exact: false })).toBeVisible();
  expect(await seriousAccessibilityProblems(page)).toEqual([]);

  await page.setViewportSize({ width: 320, height: 720 });
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("lists this week's earnings as estimates, and says when the view is missing", async ({ page }) => {
  const stored = {
    from_date: "2026-12-07", to_date: "2026-12-20", fetched_at: "2026-12-10T22:00:00Z",
    rows: [
      { symbol: "MSFT", date: "2026-12-11", hour: "amc" },
      { symbol: "AAPL", date: "2026-12-09", hour: "" },
      { symbol: "AAPL", date: "2026-12-16", hour: "bmo" },
    ],
  };
  const fake = await fakeSupabase(page, { aal: "aal2", data: { snapshot, reference, days: [] } });
  await open(page);
  await signIn(page);
  await openView(page, "Earnings");
  await expect(page.getByText("Earnings dates are unavailable right now.")).toBeVisible();

  fake.data.earnings = [stored];
  await openView(page, "All stocks");
  await openView(page, "Earnings");
  const table = page.getByRole("table", { name: /^Reporting / });
  // Next week's report is left out.
  await expect(table.getByRole("row")).toHaveText([/Expected date/, /^AAPL.*Time not given/, /^MSFT.*\(today\).*After the close/]);
  await expect(page.getByText("treat each one as an estimate")).toBeVisible();
});

test("warns about a split above every view and under its symbol, and says when the view is missing", async ({ page }) => {
  const fake = await fakeSupabase(page, { aal: "aal2", data: { snapshot, reference, days: [] } });
  await open(page);
  await signIn(page);
  await expect(page.getByText("Stock split warnings are unavailable right now.")).toBeVisible();

  fake.data.splits = [{ fetched_at: "2026-12-10T22:00:00Z",
    rows: [{ symbol: "AAPL", ex_date: "2026-12-10", old_rate: 1, new_rate: 4 }] }];
  await page.reload();
  const warning = page.getByText("Stock splits: AAPL 4-for-1 split Dec 10.");
  await expect(warning).toBeVisible();
  await expect(page.getByRole("rowheader", { name: /^AAPL/ })).toContainText("4-for-1 split Dec 10");
  await openView(page, "Earnings");
  await expect(warning).toBeVisible();
  await page.setViewportSize({ width: 320, height: 720 });
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("shows how far each price is below its 90-day high across a split, and says when it cannot", async ({ page }) => {
  const closes = (count: number) => ["04", "07", "08", "09", "10"].slice(0, count).map((day, index) => ({
    session_date: `2026-12-${day}`, cutoff: `2026-12-${day}T21:00:00Z`,
    // AAPL's first close is from before a 4-for-1 split; MSFT is above every earlier close.
    closes: { AAPL: index === 0 ? 1000 : 200, MSFT: 400 },
  }));
  const list = (fetched_at: string) =>
    [{ fetched_at, rows: [{ symbol: "AAPL", ex_date: "2026-12-07", old_rate: 1, new_rate: 4 }] }];
  const fake = await fakeSupabase(page, { aal: "aal2", data: { snapshot, reference, days: [] } });
  await open(page);
  await signIn(page);
  const note = page.getByText(/^“From 90-day high” /);
  const apple = page.getByRole("row", { name: /^AAPL/ });
  await expect(note).toHaveText("“From 90-day high” is unavailable right now: the saved daily prices could not be read.");

  fake.data.closes = closes(5);
  await page.reload();
  await expect(note).toHaveText("“From 90-day high” is unavailable: stock splits could not be checked.");

  fake.data.splits = [];
  await page.reload();
  await expect(note).toHaveText("“From 90-day high” is unavailable until a stock split list is stored.");

  fake.data.splits = list("2026-12-01T22:00:00Z");
  await page.reload();
  await expect(note).toHaveText("“From 90-day high” is unavailable while the stock split list is old.");
  await expect(apple).not.toContainText("-23.90%");

  fake.data.splits = list("2026-12-10T22:00:00Z");
  fake.data.closes = closes(4);
  await page.reload();
  await expect(note).toHaveText(
    "“From 90-day high” has not enough days yet: it needs 5 earlier trading days, and 4 are saved.");

  fake.data.closes = closes(5);
  await page.reload();
  await expect(note).toHaveText("“From 90-day high” covers only 5 saved trading days so far, not yet a full 90 days.");
  // 190.25 against a high of 250, which the split turned 1000 into.
  await expect(apple).toContainText("-23.90%");
  await expect(page.getByRole("row", { name: /^MSFT/ })).toContainText("At high");
  await page.setViewportSize({ width: 320, height: 720 });
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("reads the closes again after a failure and for a new session, without a page reload", async ({ page }) => {
  const closes = (high: number) => ["04", "07", "08", "09", "10"].map((day) => ({
    session_date: `2026-12-${day}`, cutoff: `2026-12-${day}T21:00:00Z`, closes: { AAPL: high },
  }));
  const splits = [{ fetched_at: "2026-12-11T12:00:00Z", rows: [] }];
  const fake = await fakeSupabase(page, { aal: "aal2", data: { snapshot, reference, days: [], splits } });
  await open(page);
  await signIn(page);
  const apple = page.getByRole("row", { name: /^AAPL/ });
  await expect(page.getByText("the saved daily prices could not be read.")).toBeVisible();

  // The sweep on screen stays the same.
  fake.data.closes = closes(250);
  await page.clock.runFor(61_000);
  await expect(apple).toContainText("-23.90%");

  // The next session: Friday's close now counts, and the new high comes with it.
  fake.data.closes = [...closes(250), { session_date: "2026-12-11", cutoff: "2026-12-11T21:00:00Z", closes: { AAPL: 380.5 } }];
  fake.data.snapshot = {
    ...snapshot, session_date: "2026-12-14", session_open: "2026-12-14T14:30:00Z",
    session_close: "2026-12-14T21:00:00Z", cutoff: "2026-12-14T16:00:00Z", published_at: "2026-12-14T16:00:40Z",
    rows: snapshot.rows.map((row) => row.bar_end === null ? row : { ...row, bar_end: "2026-12-14T16:00:00Z" }),
  };
  await page.clock.runFor(61_000);
  await expect(apple).toContainText("-50.00%");
});

test("ranks stocks by the owner's own score, and keeps the choices", async ({ page }) => {
  const cutoff = "2026-12-10T20:55:00Z";
  const baselines = [{ screen: "close", session_date: "2026-12-10", cutoff, rows: [
    { symbol: "AAPL", close: 152.2, bar_end: cutoff }, { symbol: "MSFT", close: 400, bar_end: cutoff },
  ] }];
  const value = (symbol: string, pe_ratio: number | null) =>
    ({ symbol, market_cap: 1e12, pe_ratio, fetched_at: "2026-12-11T12:00:00Z" });
  const fundamentals = [value("AAPL", 30), value("MSFT", -4)];
  await fakeSupabase(page, { aal: "aal2", data: { snapshot, reference, days: [], baselines, fundamentals } });
  await open(page);
  await signIn(page);
  await openView(page, "My score");
  const table = page.getByRole("table", { name: /Stocks by your score/ });
  await expect(table.getByRole("rowheader")).toHaveText(["AAPL"]);
  await page.getByText("Not ranked (2)").click();
  await expect(page.getByText("MSFT: no current price move, P/E is zero or negative")).toBeVisible();

  const pe = page.getByRole("group", { name: /^P\/E/ });
  await pe.getByLabel("How much it matters").selectOption("Off");
  // MSFT still has only an older bar, so turning Price move off is what ranks it.
  await page.getByRole("group", { name: /^Price move/ }).getByLabel("How much it matters").selectOption("Off");
  await expect(table.getByRole("rowheader")).toHaveText(["AAPL", "MSFT"]);
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  await page.setViewportSize({ width: 320, height: 720 });
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

  await page.reload();
  await openView(page, "My score");
  await expect(pe.getByLabel("How much it matters")).toHaveValue("0");
});

test("shows each sector since the last close, and filters by the pressed one", async ({ page }) => {
  const stored = (screen: string, cutoff: string) => ({
    screen, session_date: cutoff.slice(0, 10), cutoff, rows: [{ symbol: "AAPL", close: 152.2, bar_end: cutoff }],
  });
  const baselines = [stored("close", "2026-12-10T20:55:00Z")];
  await fakeSupabase(page, { aal: "aal2", data: { snapshot, reference, days: [], baselines } });
  await open(page);
  await signIn(page);
  const block = page.getByRole("button", { name: /^Info Tech/ });
  await expect(block).toHaveText("Info Tech▲ +25.00%");
  await expect(page.getByRole("region", { name: /^S&P 500 since the last close/ })).toContainText("▲ 1 up ▼ 0 down 0 unchanged 2 not compared");
  // One stock has a last close, too few of the three to stand for the S&P 500.
  await expect(page.getByRole("columnheader", { name: "vs sector" })).toBeVisible();
  await expect(page.getByRole("row", { name: /AAPL/ })).toContainText("0.00 pts");
  // Closed until asked for, so the table stays where it was.
  await expect(page.getByText("Up under 1%")).toBeHidden();
  await page.getByText("Size of moves").click();
  await expect(page.getByRole("listitem").filter({ hasText: "Unchanged" })).toHaveText("Unchanged0");
  await block.click();
  await expect(block).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("Filters (1)")).toBeVisible();
  await expect(page.getByRole("table").getByRole("rowheader")).toHaveText(["AAPL", "MSFT"]);
  await block.click();
  await expect(page.getByRole("table").getByRole("rowheader")).toHaveText(["AAPL", "MSFT", "ZZZZ"]);

  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  await page.setViewportSize({ width: 320, height: 720 });
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("colours a block per stock by the chosen measure", async ({ page }) => {
  const baselines = [{ screen: "close", session_date: "2026-12-10", cutoff: "2026-12-10T20:55:00Z",
    rows: [{ symbol: "AAPL", close: 152.2, bar_end: "2026-12-10T20:55:00Z" }] }];
  await fakeSupabase(page, { aal: "aal2", data: { snapshot, reference, days: [], baselines } });
  await open(page);
  await signIn(page);
  const map = page.locator(".stock-blocks");
  await map.getByText("Stock blocks").click();
  await expect(map.getByRole("listitem").filter({ hasText: "AAPL" })).toHaveText("AAPL▲ +25.00%");
  await expect(map.getByRole("listitem").filter({ hasText: "MSFT" })).toHaveText("MSFT—");
  await page.getByRole("button", { name: /^Info Tech/ }).click();
  await expect(map.getByRole("listitem")).toHaveCount(2);
  for (const measure of ["cap", "pe", "close"]) {
    await map.getByLabel("Colour by").selectOption(measure);
    expect(await seriousAccessibilityProblems(page)).toEqual([]);
  }
  await page.getByRole("button", { name: "Light theme" }).click();
  await map.getByLabel("Colour by").selectOption("cap");
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  await page.setViewportSize({ width: 320, height: 720 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("flags an unusual 5-minute move, and drops the column without the view", async ({ page }) => {
  const move = (symbol: string, value: number) => ({ symbol, cutoff: snapshot.cutoff, move: value, usual: 0.2, samples: 300 });
  const fake = await fakeSupabase(page, {
    aal: "aal2", data: { snapshot, reference, days: [], moves: [move("AAPL", 1.3), move("MSFT", -0.1)] },
  });
  await open(page);
  await signIn(page);
  const table = page.getByRole("table");
  await expect(table.getByRole("row", { name: /AAPL/ })).toContainText("+1.30%⚡ 6.5× usual");
  await expect(table.getByRole("row", { name: /MSFT/ })).toContainText("-0.10%");
  await expect(table.getByRole("row", { name: /MSFT/ })).not.toContainText("usual");
  expect(await seriousAccessibilityProblems(page)).toEqual([]);

  fake.data = { ...fake.data, moves: undefined };
  await page.reload();
  await expect(page.getByText("Unusual-move flags are unavailable right now.")).toBeVisible();
  await expect(table.getByRole("columnheader", { name: "Last 5 min" })).toHaveCount(0);
  await expect(table.getByRole("row", { name: /AAPL/ })).toContainText("$190.25");
});

test("keeps keyboard focus when an automatic reload removes the focused sector block", async ({ page }) => {
  const cutoff = "2026-12-10T20:55:00Z";
  const baselines = [{ screen: "close", session_date: "2026-12-10", cutoff,
    rows: ["AAPL", "MSFT"].map((symbol) => ({ symbol, close: 152.2, bar_end: cutoff })) }];
  const sectors = [reference[0], { ...reference[1], sector: "Energy" }];
  const current = { ...snapshot, rows: snapshot.rows.map((row) => row.close === null ? row : { ...row, bar_end: snapshot.cutoff }) };
  const fake = await fakeSupabase(page, { aal: "aal2", data: { snapshot: current, reference: sectors, days: [], baselines } });
  await open(page);
  await signIn(page);

  const tech = page.getByRole("button", { name: /^Info Tech/ });
  await page.getByRole("button", { name: /^Energy/ }).focus();
  fake.data = { ...fake.data, reference: sectors.slice(0, 1) };
  await page.clock.fastForward("01:00");
  await expect(tech).toBeFocused();

  // The whole strip goes, so focus moves to the Filters button.
  fake.data = { ...fake.data, reference: [] };
  await page.clock.fastForward("01:00");
  await expect(page.locator(".filters-panel summary")).toBeFocused();
});

test("ranks one sector's stocks against its typical move", async ({ page }) => {
  const cutoff = "2026-12-10T20:55:00Z";
  const baselines = [{ screen: "close", session_date: "2026-12-10", cutoff,
    rows: [{ symbol: "AAPL", close: 152.2, bar_end: cutoff }] }];
  await fakeSupabase(page, { aal: "aal2", data: { snapshot, reference, days: [], baselines } });
  await open(page);
  await signIn(page);
  await openView(page, "Sector");
  await page.getByRole("combobox", { name: "Sector" }).selectOption("Information Technology");
  const table = page.getByRole("table", { name: /^Information Technology/ });
  await expect(table.getByRole("row", { name: /AAPL/ })).toContainText("+25.00%0.00 pts$190.25");
  await expect(page.getByText("Typical (median) move: +25.00%. 1 up, 0 down, 1 of 2 compared.")).toBeVisible();

  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  await page.setViewportSize({ width: 320, height: 720 });
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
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
  const fundamentals = [{ symbol: "AAPL", market_cap: 3_000_000_000_000, pe_ratio: 31.25, eps: -1.25, dividend_yield: 0.45,
    week52_low: 150, week52_high: 200, revenue_growth: -8.25, net_margin: 26.4, debt_to_equity: 1.45, fetched_at: "2026-12-10T22:00:00Z" }];
  const fake = await fakeSupabase(page, { aal: "aal2", data: { snapshot, reference, days: [], fundamentals } });
  await open(page);
  await signIn(page);
  const apple = page.getByRole("row", { name: /AAPL/ });
  await expect(apple).toContainText("$3T");
  await expect(apple).toContainText("31.25");
  await expect(apple).toContainText("0.45%");
  await expect(apple).toContainText("-$1.25");
  for (const figure of ["-8.25%", "26.4%", "1.45"]) await expect(apple).toContainText(figure);
  await page.getByRole("button", { name: "AAPL", exact: true }).click();
  const numbers = page.locator(".stock-page dl");
  await expect(numbers).toContainText("Sales growth-8.25%");
  await expect(numbers).toContainText("Profit margin26.4%");
  await expect(numbers).toContainText("Debt to equity1.45");
  await page.reload();
  await expect(page.getByText("Market cap, P/E and dividend yield from Finnhub, fetched Thu, Dec 10, 2026.")).toBeVisible();
  // $190.25 between $150 and $200.
  await expect(apple.getByRole("img", { name: "AAPL price is 81% of the way up its range: 52-week low $150.00, high $200.00" })).toBeVisible();
  await expect(apple).toContainText("81%");
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  await page.setViewportSize({ width: 320, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  // Without a stored high the column says so; the other figures stay.
  fake.data.fundamentals = [{ ...fundamentals[0], week52_high: null, fetched_at: "2026-12-10T22:01:00Z" }];
  await page.reload();
  await expect(apple).toContainText("Unavailable");
  fake.data.fundamentals = [{ ...fundamentals[0], week52_high: 250, fetched_at: "2026-12-10T22:02:00Z" }];
  await page.reload();
  await expect(apple).toContainText("-23.90%");
  fake.data.fundamentals = [{ ...fundamentals[0], week52_high: 190, fetched_at: "2026-12-10T22:03:00Z" }];
  await page.reload();
  await expect(apple).toContainText("At high");

  // A database without the newest columns still shows the older figures.
  const { revenue_growth, net_margin, debt_to_equity, ...older } = fundamentals[0];
  fake.data.fundamentals = [{ ...older, fetched_at: "2026-12-10T22:04:00Z" }];
  await page.reload();
  await expect(apple).toContainText("31.25");
  for (const figure of [revenue_growth, net_margin, debt_to_equity]) await expect(apple).not.toContainText(String(figure));

  fake.data.fundamentals = undefined;
  await page.reload();
  await expect(page.getByText("Market cap, P/E and dividend yield are unavailable right now.")).toBeVisible();
  await expect(apple).toContainText("$190.25");
});

test("downloads names once, and market cap and P/E only when newly published", async ({ page }) => {
  const day = (fetched_at: string, pe_ratio: number) => [{ symbol: "AAPL", market_cap: 3e12, pe_ratio, fetched_at }];
  const known = [...reference, { symbol: "ZZZZ", name: "Zed Co", sector: "Energy" }];
  const fake = await fakeSupabase(page, { aal: "aal2", data: {
    snapshot, reference: known, days: [], fundamentals: day("2026-12-10T22:00:00Z", 31.25),
  } });
  const asked = (view: string) => fake.calls.filter((call) => call === `GET /rest/v1/${view}`).length;
  await open(page);
  await signIn(page);
  const apple = page.getByRole("row", { name: /AAPL/ });
  await expect(apple).toContainText("31.25");
  expect([asked("private_reference"), asked("private_fundamentals")]).toEqual([1, 2]);

  await page.reload();
  await expect(apple).toContainText("31.25");
  // Only the one-row "is there anything newer" request.
  expect([asked("private_reference"), asked("private_fundamentals")]).toEqual([1, 3]);

  // A new publish shows up, and a stock the saved copy lacks brings the names down again.
  fake.data.fundamentals = day("2026-12-11T22:00:00Z", 29.5);
  fake.data.reference = [...known, { symbol: "NEWC", name: "New Co", sector: "Energy" }];
  fake.data.snapshot = { ...snapshot, symbol_count: 4, rows: [...snapshot.rows, { symbol: "NEWC", close: null, bar_end: null }] };
  await page.reload();
  await expect(apple).toContainText("29.5");
  await expect(page.getByRole("row", { name: /NEWC/ })).toContainText("New Co");
  expect([asked("private_reference"), asked("private_fundamentals")]).toEqual([2, 5]);

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain("New Co");
  expect(await page.evaluate(() => localStorage.getItem("stock-vision:figures"))).toBeNull();
});

test("a stalled fundamentals request never holds back prices", async ({ page }) => {
  await fakeSupabase(page, { aal: "aal2", holdFundamentals: new Promise(() => {}) });
  await open(page);
  await signIn(page);
  await expect(page.getByRole("row", { name: /AAPL/ })).toContainText("$190.25");
  await expect(page.getByText("Loading market cap, P/E and dividend yield…")).toBeVisible();
});

test("compares two stocks from the loaded snapshot", async ({ page }) => {
  await fakeSupabase(page, { aal: "aal2", data: { snapshot, reference, days: [], fundamentals: [
    { symbol: "AAPL", market_cap: 3000000000000, pe_ratio: 30, fetched_at: "2026-12-10T22:00:00Z" },
    { symbol: "MSFT", market_cap: 2000000000000, pe_ratio: 40, fetched_at: "2026-12-10T22:00:00Z" },
  ] } });
  await open(page);
  await signIn(page);
  await openView(page, "Compare");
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

test("draws the compared stocks and one more from the same start", async ({ page }) => {
  const closes = [["2026-12-09", 180, 400, 10], ["2026-12-10", 186, 404, 10], ["2026-12-11", 189, 396, 11]]
    .map(([date, AAPL, MSFT, ZZZZ]) => ({ session_date: date, cutoff: `${date}T21:00:00Z`, closes: { AAPL, MSFT, ZZZZ } }));
  await fakeSupabase(page, { aal: "aal2", data: { snapshot, reference, days: [], closes } });
  await open(page);
  await signIn(page);
  await openView(page, "Compare");
  await page.getByRole("combobox", { name: "First stock" }).selectOption("AAPL");
  await page.getByRole("combobox", { name: "Second stock" }).selectOption("MSFT");
  await page.getByRole("combobox", { name: "Third stock" }).selectOption("ZZZZ");
  await expect(page.getByRole("img", { name: /^Price change of AAPL, MSFT, ZZZZ over 3 stored sessions/ })).toBeVisible();
  const table = page.getByRole("table", { name: "Change of each stock on the chart" });
  await expect(table.getByRole("row", { name: /AAPL/ })).toContainText("+5.0%");
  await expect(table.getByRole("row", { name: /MSFT/ })).toContainText("-1.0%");
  expect(await seriousAccessibilityProblems(page)).toEqual([]);

  await page.setViewportSize({ width: 320, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("retries the price chart when the stored prices cannot be read", async ({ page }) => {
  const fake = await fakeSupabase(page, { aal: "aal2", data: { snapshot, reference, days: [] } });
  await open(page);
  await signIn(page);
  await openView(page, "Compare");
  await expect(page.getByText("Stored daily prices are unavailable right now.")).toBeVisible();
  fake.data.closes = [["2026-12-09", 180, 400], ["2026-12-10", 189, 396]]
    .map(([date, AAPL, MSFT]) => ({ session_date: date, cutoff: `${date}T21:00:00Z`, closes: { AAPL, MSFT } }));
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("table", { name: "Change of each stock on the chart" })).toBeVisible();
});

test("the time machine slides back to an earlier half hour and returns to the latest", async ({ page }) => {
  const baselines = [{ screen: "close", session_date: "2026-12-10", cutoff: "2026-12-10T21:00:00Z",
    rows: [{ symbol: "AAPL", close: 200, bar_end: "2026-12-10T21:00:00Z" }, { symbol: "MSFT", close: 400, bar_end: "2026-12-10T21:00:00Z" }] }];
  // Apple was up half an hour in and is down now.
  const candles = [{ symbol: "AAPL", session_date: "2026-12-11", close: 210 }, { symbol: "MSFT", session_date: "2026-12-11", close: 404 }];
  await fakeSupabase(page, { data: { snapshot, reference, days: [], baselines, candles } });
  await open(page);
  await signIn(page);
  await enterCode(page);
  await openView(page, "Time machine");

  const slider = page.getByRole("slider", { name: /Time on/ });
  await expect(slider).toHaveAttribute("aria-valuetext", "11:00 AM ET");
  const asked = page.waitForRequest((request) => request.url().includes("private_day_candles"));
  await slider.press("Home");
  expect(new URL((await asked).url()).searchParams.get("slot")).toBe("eq.0");
  await expect(slider).toHaveAttribute("aria-valuetext", "10:00 AM ET");
  await expect(page.getByText("▲ 2 up")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Biggest moves since the last close, at 10:00 AM ET" })).toBeVisible();
  await expect(page.locator(".board li").first()).toContainText("+5.00%");
  expect(await seriousAccessibilityProblems(page)).toEqual([]);

  await slider.press("End");
  await expect(slider).toHaveAttribute("aria-valuetext", "11:00 AM ET");
  await expect(page.getByText("▼ 1 down")).toBeVisible();
});

/** The time machine over a session whose half hours the test answers one at a time. */
async function openTimeMachine(page: Page, answer: (slot: number, route: Route) => unknown) {
  const baselines = [{ screen: "close", session_date: "2026-12-10", cutoff: "2026-12-10T21:00:00Z",
    rows: [{ symbol: "AAPL", close: 200, bar_end: "2026-12-10T21:00:00Z" }, { symbol: "MSFT", close: 400, bar_end: "2026-12-10T21:00:00Z" }] }];
  const fake = await fakeSupabase(page, { data: { snapshot, reference, days: [], baselines } });
  const asked: number[] = [];
  await page.route("**/rest/v1/private_day_candles*", (route) => {
    if (route.request().method() === "OPTIONS") return route.fallback();
    const slot = Number(new URL(route.request().url()).searchParams.get("slot")!.replace("eq.", ""));
    asked.push(slot);
    return answer(slot, route);
  });
  await open(page);
  await signIn(page);
  await enterCode(page);
  await openView(page, "Time machine");
  return { fake, asked, slider: page.getByRole("slider", { name: /Time on/ }) };
}

const half = (route: Route, apple: number, session_date = "2026-12-11") => route.fulfill({
  json: [{ symbol: "AAPL", session_date, close: apple }, { symbol: "MSFT", session_date, close: 404 }],
  headers: { "access-control-allow-origin": "*" },
});

test("the time machine's right end keeps following new prices", async ({ page }) => {
  const { fake, slider } = await openTimeMachine(page, (_, route) => half(route, 210));
  await slider.press("Home");
  await slider.press("End");
  fake.data = { ...fake.data, snapshot: { ...snapshot, cutoff: "2026-12-11T16:35:00Z", published_at: "2026-12-11T16:35:40Z" } };
  await page.clock.fastForward("01:01");
  await expect(slider).toHaveAttribute("aria-valuetext", "11:35 AM ET");
  await expect(page.getByText("(latest)")).toBeVisible();
});

test("a slow half hour never replaces the one picked after it", async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  const { slider } = await openTimeMachine(page, async (slot, route) => {
    if (slot === 0) await held;
    await half(route, slot === 0 ? 210 : 220);
  });
  await slider.press("Home");
  await expect(page.getByText("Loading that time’s prices…")).toBeVisible();
  // The latest board stays, under its own time, while the earlier one downloads.
  await expect(page.getByRole("heading", { name: /Biggest moves .* at 11:00 AM ET/ })).toBeVisible();
  await slider.press("ArrowRight");
  await expect(page.locator(".board li").first()).toContainText("+10.00%");
  release();
  await page.waitForLoadState("networkidle");
  await expect(slider).toHaveAttribute("aria-valuetext", "10:30 AM ET");
  await expect(page.locator(".board li").first()).toContainText("+10.00%");
});

test("the time machine says when a half hour fails, is empty or is another day's, and asks again", async ({ page }) => {
  let mode: "fail" | "empty" | "other" | "good" = "fail";
  const { asked, slider } = await openTimeMachine(page, (_, route) => {
    const headers = { "access-control-allow-origin": "*" };
    if (mode === "fail") return route.fulfill({ status: 500, json: { message: "down" }, headers });
    if (mode === "empty") return route.fulfill({ json: [], headers });
    return half(route, 210, mode === "other" ? "2026-12-14" : "2026-12-11");
  });
  await slider.press("Home");
  await expect(page.getByText("Prices for this time are unavailable right now.")).toBeVisible();
  await expect(page.locator(".board")).toHaveCount(0);
  for (const [next, words] of [["empty", "No prices were collected in that half hour."],
    ["other", "Prices for this time are unavailable right now."]] as const) {
    mode = next;
    await slider.press("End");
    await slider.press("Home");
    await expect(page.getByText(words)).toBeVisible();
  }
  mode = "good";
  await slider.press("End");
  await slider.press("Home");
  await expect(page.getByRole("heading", { name: /at 10:00 AM ET/ })).toBeVisible();
  const count = asked.length;
  await slider.press("End");
  await slider.press("Home");
  await expect(page.getByRole("heading", { name: /at 10:00 AM ET/ })).toBeVisible();
  expect(asked.length).toBe(count);
});

test("the time machine keeps opened panels while sliding and fits a narrow phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  const { slider } = await openTimeMachine(page, (_, route) => half(route, 210));
  await page.getByText("Stock blocks").click();
  await page.getByText("Size of moves").click();
  await slider.press("Home");
  await expect(page.getByRole("heading", { name: /at 10:00 AM ET/ })).toBeVisible();
  await expect(page.locator(".stock-blocks")).toHaveAttribute("open", "");
  await expect(page.locator(".pulse-sizes")).toHaveAttribute("open", "");
  await expect(slider).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("a new session puts the time machine back on the latest prices", async ({ page }) => {
  const { fake, slider } = await openTimeMachine(page, (_, route) => half(route, 210));
  await slider.press("Home");
  await expect(page.getByRole("heading", { name: /at 10:00 AM ET/ })).toBeVisible();
  fake.data = { ...fake.data, snapshot: { ...snapshot,
    session_date: "2026-12-14", session_open: "2026-12-14T14:30:00Z", session_close: "2026-12-14T21:00:00Z",
    cutoff: "2026-12-14T14:35:00Z", published_at: "2026-12-14T14:35:40Z",
    rows: snapshot.rows.map((row) => row.close === null ? row : { ...row, bar_end: "2026-12-14T14:35:00Z" }) } };
  await page.clock.fastForward("01:01");
  await expect(slider).toHaveAttribute("aria-valuetext", "9:35 AM ET");
  await expect(slider).toBeDisabled();
  await expect(page.getByText("The first half hour of this session is not over yet.")).toBeVisible();
});

test("opens a stock's page from the table, and returns to the same list", async ({ page }) => {
  const history = [{ symbol: "AAPL", session_date: "2026-12-11", today: [188, 186, 190.25], week: [180, 190.25], week_days: [2, 1] }];
  const fundamentals = [{ symbol: "AAPL", market_cap: 2_900_000_000_000, pe_ratio: 31.5, fetched_at: "2026-12-11T12:00:00Z" }];
  const candle = { session_date: "2026-12-11", slot: 0, starts_at: "2026-12-11T14:30:00Z", open: 188, high: 191, low: 186, close: 190 };
  const candles = [candle, { ...candle, slot: 1, starts_at: "2026-12-11T15:00:00Z", open: 190, close: 187 }];
  await fakeSupabase(page, { data: { snapshot, reference, days: [], history, fundamentals, candles } });
  await open(page);
  await signIn(page);
  await enterCode(page);

  const table = page.getByRole("table");
  await table.getByRole("button", { name: "AAPL", exact: true }).click();
  await expect(page.getByRole("heading", { name: /AAPL Apple Inc/ })).toBeFocused();
  await expect(table).toHaveCount(0);
  await expect(page.getByRole("img", { name: "AAPL price today" })).toBeVisible();
  await expect(page.getByText("First $188.00 · Low $186.00 · High $190.25 · Last $190.25")).toBeVisible();
  await expect(page.getByRole("img", { name: "AAPL price over five sessions" })).toBeVisible();
  await expect(page.getByRole("img", { name: "AAPL half-hour candles: 1 rose, 1 fell, 0 unchanged" })).toBeVisible();
  await expect(page.getByText("not the exchange's figures")).toBeVisible();
  const numbers = page.locator(".stock-page dl");
  await expect(numbers).toContainText("$2.9T");
  await expect(numbers).toContainText("31.5");
  await expect(numbers).toContainText("Since last closeUnavailable");
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  await page.setViewportSize({ width: 320, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

  await page.getByRole("button", { name: "Back to the list" }).click();
  await expect(table.getByRole("button", { name: "AAPL", exact: true })).toBeFocused();

  // A stock with no lines or numbers still opens, and switching views closes it.
  await table.getByRole("button", { name: "ZZZZ", exact: true }).click();
  await expect(page.getByText("No price line to show.").first()).toBeVisible();
  await openSection(page, "My watchlist");
  await expect(page.getByRole("button", { name: "Back to the list" })).toHaveCount(0);
});

test("says what a company does, with its source, and links only web addresses", async ({ page }) => {
  const company = { symbol: "AAPL", website: "https://example.test/home", industry: "Made-up devices",
    description: "Makes made-up devices.", article: "https://en.wikipedia.org/wiki/Example",
    fetched_at: "2026-12-10T21:30:00Z" };
  // A script link is never offered, and text without its Wikipedia link is not shown.
  const unsafe = { ...company, symbol: "MSFT", website: "javascript:alert(1)",
    article: "https://en.wikipedia.org.example.test/wiki/Example" };
  const fake = await fakeSupabase(page, { data: { snapshot, reference, days: [], companies: [company, unsafe] } });
  await open(page);
  await signIn(page);
  await enterCode(page);

  const table = page.getByRole("table");
  const section = page.getByRole("region", { name: "About" });
  await table.getByRole("button", { name: "AAPL", exact: true }).click();
  await expect(section).toContainText("Makes made-up devices.");
  await expect(section).toContainText("Made-up devices");
  await expect(section.getByRole("link", { name: "example.test" })).toHaveAttribute("href", "https://example.test/home");
  await expect(section.getByRole("link", { name: "Wikipedia" })).toHaveAttribute("href", company.article);
  await expect(section.getByRole("link", { name: "CC BY-SA 4.0" })).toBeVisible();
  await expect(section).toContainText("Fetched Thu, Dec 10, 2026.");
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  await page.setViewportSize({ width: 320, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

  await page.getByRole("button", { name: "Back to the list" }).click();
  await table.getByRole("button", { name: "MSFT", exact: true }).click();
  await expect(section).toContainText("No description is stored for this company.");
  await expect(section.getByRole("link")).toHaveCount(0);

  await page.getByRole("button", { name: "Back to the list" }).click();
  await table.getByRole("button", { name: "ZZZZ", exact: true }).click();
  await expect(section).toContainText("Company details have not been loaded yet.");

  // Without the migration the view is missing, and the rest of the page still works.
  delete fake.data.companies;
  await page.getByRole("button", { name: "Back to the list" }).click();
  await table.getByRole("button", { name: "AAPL", exact: true }).click();
  await expect(section).toContainText("Company details are unavailable right now.");
});

test("says on a stock's page when to own it for the next dividend", async ({ page }) => {
  const dividends = { fetched_at: "2026-12-10T22:00:00Z",
    rows: [{ symbol: "AAPL", ex_date: "2026-12-21", payable_date: "2027-01-08", rate: 0.27, special: false }] };
  const fake = await fakeSupabase(page, { data: { snapshot, reference, days: [], dividends } });
  await open(page);
  await signIn(page);
  await enterCode(page);
  const table = page.getByRole("table");
  const numbers = page.locator(".stock-page dl");

  await table.getByRole("button", { name: "AAPL", exact: true }).click();
  await expect(numbers).toContainText("Next dividendBuy by Fri, Dec 18, 2026 to get $0.27 a share, paid Fri, Jan 8, 2027.");
  await expect(page.getByText("Dividends from Alpaca, fetched Thu, Dec 10, 2026.")).toBeVisible();
  await page.getByRole("button", { name: "Back to the list" }).click();
  await table.getByRole("button", { name: "MSFT", exact: true }).click();
  await expect(numbers).toContainText("Next dividendNone announced.");

  // An unreadable view says so, and never shows a date it cannot vouch for.
  delete fake.data.dividends;
  await page.getByRole("button", { name: "Back to the list" }).click();
  await table.getByRole("button", { name: "AAPL", exact: true }).click();
  await expect(numbers).toContainText("Next dividendUnavailable");
});

test("shows how many analysts say buy, hold or sell, and how that changed", async ({ page }) => {
  const month = (period: string, buy: number, hold: number, sell: number) => ({ period, buy, hold, sell });
  const ratings = [
    { symbol: "AAPL", fetched_at: "2026-12-10T21:30:00Z",
      months: [month("2026-09-01", 10, 8, 2), month("2026-12-01", 15, 4, 1), month("bad", 1, 1, 1)] },
    { symbol: "MSFT", fetched_at: "2026-09-01T21:30:00Z", months: [month("2026-09-01", 1, 0, 0)] },
  ];
  await fakeSupabase(page, { data: { snapshot, reference, days: [], ratings } });
  await open(page);
  await signIn(page);
  await enterCode(page);

  const table = page.getByRole("table").first();
  await table.getByRole("button", { name: "AAPL", exact: true }).click();
  const section = page.getByRole("region", { name: "Analyst ratings" });
  await expect(section).toContainText("Of 20 analyst ratings in December 2026, 15 are buy, 4 hold and 1 sell.");
  await expect(section).toContainText("A larger share says buy than in September 2026: 75% now, 50% then.");
  await expect(section.getByRole("row")).toHaveCount(3);
  await expect(section.getByRole("row").nth(1)).toContainText("December 2026");
  await expect(section).toContainText("Counts from Finnhub, checked Thu, Dec 10, 2026. Not advice.");
  await expect(section).not.toContainText("These are old");
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  await page.setViewportSize({ width: 320, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

  await page.getByRole("button", { name: "Back to the list" }).click();
  await table.getByRole("button", { name: "MSFT", exact: true }).click();
  await expect(section).toContainText("Of 1 analyst rating in September 2026, 1 is buy, 0 hold and 0 sell.");
  await expect(section).not.toContainText("share");
  await expect(section).toContainText("These are old; newer counts have not arrived.");
});

test("says when analyst ratings are missing or cannot be read", async ({ page }) => {
  const ratings = [{ symbol: "AAPL", fetched_at: "2026-12-10T21:30:00Z", months: [] }];
  await fakeSupabase(page, { data: { snapshot, reference, days: [], ratings } });
  await open(page);
  await signIn(page);
  await enterCode(page);

  const table = page.getByRole("table");
  await table.getByRole("button", { name: "AAPL", exact: true }).click();
  const section = page.getByRole("region", { name: "Analyst ratings" });
  await expect(section).toContainText("Finnhub lists no analyst ratings for this stock.");
  await page.getByRole("button", { name: "Back to the list" }).click();
  await table.getByRole("button", { name: "MSFT", exact: true }).click();
  await expect(section).toContainText("Analyst ratings have not been loaded yet.");
});

test("keeps the stock page when the ratings view is not there yet", async ({ page }) => {
  await fakeSupabase(page, { data: { snapshot, reference, days: [] } });
  await page.route("**/rest/v1/private_analyst_ratings**", (route) => route.fulfill({
    status: 404, contentType: "application/json", headers: { "access-control-allow-origin": "*" },
    body: JSON.stringify({ message: "relation does not exist" }),
  }));
  await open(page);
  await signIn(page);
  await enterCode(page);

  await page.getByRole("table").getByRole("button", { name: "AAPL", exact: true }).click();
  await expect(page.getByRole("region", { name: "Analyst ratings" }))
    .toContainText("Analyst ratings are unavailable right now.");
  await expect(page.getByRole("heading", { name: "News" })).toBeVisible();
});

test("lists a stock's stored headlines, and says when there are none", async ({ page }) => {
  const story = { headline: "Made-up story about Apple", source: "Example Wire",
    url: "https://example.test/apple", published_at: "2026-12-10T15:00:00Z" };
  const news = [{ symbol: "AAPL", fetched_at: "2026-12-10T21:30:00Z",
    items: [story, { ...story, headline: "Unsafe link", url: "javascript:alert(1)" }] }];
  await fakeSupabase(page, { data: { snapshot, reference, days: [], news } });
  await open(page);
  await signIn(page);
  await enterCode(page);

  const table = page.getByRole("table");
  await table.getByRole("button", { name: "AAPL", exact: true }).click();
  const section = page.getByRole("region", { name: "News" });
  const link = section.getByRole("link", { name: "Made-up story about Apple" });
  await expect(link).toHaveAttribute("href", "https://example.test/apple");
  await expect(link).toHaveAttribute("rel", "noopener noreferrer");
  await expect(section).toContainText("Example Wire · Thu, Dec 10, 2026");
  await expect(section).toContainText("Headlines from Finnhub, fetched Thu, Dec 10, 2026.");
  await expect(section.getByRole("link")).toHaveCount(1);
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  await page.setViewportSize({ width: 320, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

  await page.getByRole("button", { name: "Back to the list" }).click();
  await table.getByRole("button", { name: "MSFT", exact: true }).click();
  await expect(section).toContainText("Headlines have not been loaded yet.");
});

const quarters = (...pairs: unknown[][]) => pairs.map(([actual, estimate], at) => ({
  period: `2026-0${9 - at}-28`, actual, estimate,
}));

test("says whether a company usually beats or misses expected earnings", async ({ page }) => {
  const fetched_at = "2026-12-11T12:00:00Z";
  const surprises = [
    { symbol: "AAPL", fetched_at, items: quarters([1.5, 1.2], [1.4, 1.3], [1.3, 1.25], [1.004, 1.0049]) },
    { symbol: "MSFT", fetched_at: "2026-11-01T12:00:00Z", items: quarters([-0.5, -0.2], [0, 0.1], [1, 2]) },
    { symbol: "ZZZZ", fetched_at, items: quarters([2, 1], [2, 1], [1, 2], [1, 2]) },
  ];
  await fakeSupabase(page, { data: { snapshot, reference, days: [], surprises } });
  await open(page);
  await signIn(page);
  await enterCode(page);

  const table = page.getByRole("table");
  const section = page.getByRole("region", { name: "Earnings against expectations" });
  const show = async (symbol: string) => {
    await table.getByRole("button", { name: symbol, exact: true }).click();
  };
  const back = () => page.getByRole("button", { name: "Back to the list" }).click();

  await show("AAPL");
  await expect(section).toContainText("Usually beats: above the expected profit in 3 of the last 4 reported quarters.");
  await expect(section.getByRole("listitem")).toHaveCount(4);
  await expect(section.getByRole("listitem").first()).toContainText("Beat: $1.50 a share, $1.20 expected");
  await expect(section.getByRole("listitem").last()).toContainText("Met: $1.00 a share, $1.00 expected");
  await expect(section).not.toContainText("This is old");
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  await page.setViewportSize({ width: 320, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

  await back();
  await show("MSFT");
  await expect(section).toContainText("Usually misses: below the expected profit in 3 of the last 3 reported quarters.");
  await expect(section.getByRole("listitem").first()).toContainText("Missed: −$0.50 a share, −$0.20 expected");
  await expect(section).toContainText("This is old; the weekly refresh may have stopped.");

  await back();
  await show("ZZZZ");
  await expect(section).toContainText("Mixed record: above it in 2 and below it in 2 of the last 4 reported quarters.");
});

test("gives no verdict on thin, missing or unreadable past earnings", async ({ page }) => {
  const fetched_at = "2026-12-11T12:00:00Z";
  const surprises = [
    { symbol: "AAPL", fetched_at, items: [...quarters([2, 1]), { period: "soon", actual: 1, estimate: 1 }, null] },
    { symbol: "MSFT", fetched_at, items: [] },
    { symbol: "ZZZZ", fetched_at: "soon", items: [] },
  ];
  await fakeSupabase(page, { data: { snapshot, reference, days: [], surprises } });
  await open(page);
  await signIn(page);
  await enterCode(page);

  const section = page.getByRole("region", { name: "Earnings against expectations" });
  for (const [symbol, text] of [
    ["AAPL", "Too few quarters to say what is usual: above it in 1 and below it in 0 of the last 1 reported quarter."],
    ["MSFT", "No past quarters with an expected figure were found at the last fetch."],
    ["ZZZZ", "Past earnings are unavailable right now."],
  ]) {
    await page.getByRole("table").getByRole("button", { name: symbol, exact: true }).click();
    await expect(section).toContainText(text);
    await page.getByRole("button", { name: "Back to the list" }).click();
  }
});

test("calls nothing usual without three quarters on one side", async ({ page }) => {
  const fetched_at = "2026-12-11T12:00:00Z";
  const surprises = [
    { symbol: "AAPL", fetched_at, items: quarters([2, 1], [2, 1], [1, 1]) },
    { symbol: "MSFT", fetched_at, items: quarters([2, 1], [2, 1]) },
    { symbol: "ZZZZ", fetched_at, items: quarters([1, 1], [1, 1], [1, 1], [1, 1]) },
  ];
  await fakeSupabase(page, { data: { snapshot, reference, days: [], surprises } });
  await open(page);
  await signIn(page);
  await enterCode(page);

  const section = page.getByRole("region", { name: "Earnings against expectations" });
  for (const [symbol, text] of [
    ["AAPL", "Mixed record: above it in 2 and below it in 0 of the last 3 reported quarters."],
    ["MSFT", "Too few quarters to say what is usual: above it in 2 and below it in 0 of the last 2 reported quarters."],
    ["ZZZZ", "Mixed record: above it in 0 and below it in 0 of the last 4 reported quarters."],
  ]) {
    await page.getByRole("table").getByRole("button", { name: symbol, exact: true }).click();
    await expect(section).toContainText(text);
    await expect(section).not.toContainText("Usually");
    await page.getByRole("button", { name: "Back to the list" }).click();
  }
});

test("says when past earnings have not been loaded for a stock", async ({ page }) => {
  await fakeSupabase(page, { data: { snapshot, reference, days: [], surprises: [] } });
  await open(page);
  await signIn(page);
  await enterCode(page);
  await page.getByRole("table").getByRole("button", { name: "AAPL", exact: true }).click();
  await expect(page.getByRole("region", { name: "Earnings against expectations" }))
    .toContainText("Past earnings have not been loaded yet.");
});

test("lists a stock's SEC filings and always links to the full list", async ({ page }) => {
  const report = { form: "10-Q/A", filed: "2026-12-09", url: "https://www.sec.gov/Archives/made-up" };
  const filings = [{ symbol: "AAPL", fetched_at: "2026-12-01T21:30:00Z",
    items: [report, { ...report, url: "https://www.sec.gov.example.test/a" }, { ...report, form: "4" }] },
  { symbol: "MSFT", fetched_at: "2026-12-11T12:00:00Z", items: [] }];
  await fakeSupabase(page, { data: { snapshot, reference, days: [], filings } });
  await open(page);
  await signIn(page);
  await enterCode(page);

  const table = page.getByRole("table");
  await table.getByRole("button", { name: "AAPL", exact: true }).click();
  const section = page.getByRole("region", { name: "SEC filings" });
  const link = section.getByRole("link", { name: "Quarterly report, amended (10-Q/A)" });
  await expect(link).toHaveAttribute("href", report.url);
  await expect(link).toHaveAttribute("rel", "noopener noreferrer");
  await expect(section).toContainText("Filed Wed, Dec 9, 2026");
  await expect(section).toContainText("This is old; the daily fetch may have stopped.");
  await expect(section.getByRole("link")).toHaveCount(2);
  await expect(section.getByRole("link", { name: "All filings by this company on sec.gov" }))
    .toHaveAttribute("href", "https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=AAPL");
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  await page.setViewportSize({ width: 320, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

  await page.getByRole("button", { name: "Back to the list" }).click();
  await table.getByRole("button", { name: "MSFT", exact: true }).click();
  await expect(section).toContainText("No annual, quarterly or current reports were found at the last fetch.");
  await expect(section.getByRole("link")).toHaveCount(1);
});

test("says when SEC filings cannot be read and keeps the link to them", async ({ page }) => {
  await fakeSupabase(page, { data: { snapshot, reference, days: [] } });
  await open(page);
  await signIn(page);
  await enterCode(page);
  await page.getByRole("table").getByRole("button", { name: "AAPL", exact: true }).click();
  const section = page.getByRole("region", { name: "SEC filings" });
  await expect(section).toContainText("Filings are unavailable right now.");
  await expect(section.getByRole("link")).toHaveCount(1);
});

test("lists a stock's insider buys and sales with their totals", async ({ page }) => {
  const trade = { name: "Made Up Person", kind: "buy", date: "2026-11-20", filed: "2026-11-23", shares: 1200, price: 12.34 };
  const none = { buys: 0, bought: 0, sales: 0, sold: 0 };
  const insiders = [{ symbol: "AAPL", fetched_at: "2026-11-24T21:30:00Z",
    totals: { buys: 1, bought: 14808, sales: 2, sold: 30_000_000 },
    items: [trade, { ...trade, kind: "sale", shares: 1 }, { ...trade, kind: "award", name: "Left Out" }] },
  { symbol: "MSFT", fetched_at: "2026-12-11T12:00:00Z", totals: none, items: [] }];
  await fakeSupabase(page, { data: { snapshot, reference, days: [], insiders } });
  await open(page);
  await signIn(page);
  await enterCode(page);

  const table = page.getByRole("table");
  await table.getByRole("button", { name: "AAPL", exact: true }).click();
  const section = page.getByRole("region", { name: "Insider buying and selling" });
  await expect(section).toContainText("In the 180 days before Tue, Nov 24, 2026: 1 buy worth $14.81K and 2 sales worth $30M.");
  await expect(section.getByRole("listitem")).toHaveCount(2);
  await expect(section.getByRole("listitem").first()).toContainText(
    "Made Up Person bought 1,200 shares at about $12.34 ($14.81K) · Traded Fri, Nov 20, 2026, reported Mon, Nov 23, 2026");
  await expect(section.getByRole("listitem").last()).toContainText("sold 1 share at about $12.34");
  await expect(section).toContainText("This is old; the fetch may have stopped.");
  await expect(section).toContainText("Insiders are officers, directors and owners of more than 10%.");
  const all = section.getByRole("link", { name: "All insider reports for this company on sec.gov" });
  await expect(all).toHaveAttribute("href", "https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&type=4&CIK=AAPL");
  await expect(all).toHaveAttribute("rel", "noopener noreferrer");
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  await page.setViewportSize({ width: 320, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

  await page.getByRole("button", { name: "Back to the list" }).click();
  await table.getByRole("button", { name: "MSFT", exact: true }).click();
  await expect(section).toContainText("Finnhub listed no insider buys or sales for the 180 days before Fri, Dec 11, 2026.");
  await expect(section.getByRole("listitem")).toHaveCount(0);
  await expect(section).not.toContainText("This is old");
});

test("says when insider trades are not loaded or cannot be read", async ({ page }) => {
  const fake = await fakeSupabase(page, { data: { snapshot, reference, days: [], insiders: [] } });
  await open(page);
  await signIn(page);
  await enterCode(page);
  const table = page.getByRole("table");
  await table.getByRole("button", { name: "AAPL", exact: true }).click();
  const section = page.getByRole("region", { name: "Insider buying and selling" });
  await expect(section).toContainText("Insider trades have not been loaded yet.");

  delete fake.data.insiders;
  await page.getByRole("button", { name: "Back to the list" }).click();
  await table.getByRole("button", { name: "MSFT", exact: true }).click();
  await expect(section).toContainText("Insider trades are unavailable right now.");
  await expect(section.getByRole("link")).toHaveCount(1);
});

test("draws today and five-day price lines, and keeps prices without them", async ({ page }) => {
  const fake = await fakeSupabase(page, { aal: "aal2" });
  await open(page);
  await signIn(page);
  await expect(page.getByText("Price lines are unavailable right now.")).toBeVisible();
  await expect(page.getByRole("row", { name: /AAPL/ })).toContainText("$190.25");

  fake.data.history = [{ symbol: "AAPL", session_date: "2026-12-11",
    today: [180, 190.25], week: [200, 180, 190.25], week_days: [2, 1, 1] }];
  await page.clock.fastForward("01:01");
  const row = page.getByRole("row", { name: /AAPL/ });
  await expect(row.getByRole("img", { name: "AAPL price today" })).toBeVisible();
  await expect(row).toContainText("▲ +5.69%");
  await expect(row).toContainText("▼ -4.87%");
  await expect(page.getByRole("row", { name: /MSFT/ }).getByRole("img")).toHaveCount(0);
  expect(await seriousAccessibilityProblems(page)).toEqual([]);

  await page.setViewportSize({ width: 320, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

// Six made-up stocks plus copies of the first, enough to go past one 50-row page.
const sampleStocks = (copies: number) => [
  ["DEMOA", "Demo Alpha", "Technology", 100, 1000000000, 25],
  ["DEMOB", "Demo Beta", "Healthcare", 50, 500000000, null],
  ["DEMOC", "Demo Gamma", "Industrials", 25, null, 15],
  ["DEMOD", "Demo Delta", "Technology", 75, 750000000, 25],
  ["DEMOE", "Demo Epsilon", "Energy", 20, 200000000, 10],
  ["DEMOF", "Demo Zeta", "Healthcare", 40, 400000000, 20],
  ...Array.from({ length: copies }, (_, index) => [`TEST${String(index + 1).padStart(2, "0")}`, "Demo Alpha",
    index === copies - 1 ? "Utilities" : "Technology", 100, 1000000000, 25]),
] as [string, string, string, number, number | null, number | null][];

type Sample = ReturnType<typeof sampleStocks>;

// Each comparison price sits above or below today's, so both directions of change appear.
const baselineRows = (sample: Sample, shift: number) => sample.map(([symbol, , , price], index) =>
  ({ symbol, close: price * (1 + ((index % 9) - 4) / 100 + shift) }));

async function openSample(page: Page, copies = 45) {
  const sample = sampleStocks(copies) as Sample;
  const fake = await fakeSupabase(page, { aal: "aal2", data: {
    snapshot: { ...snapshot, symbol_count: sample.length, fresh: sample.length, missing: 0,
      rows: sample.map(([symbol, , , close]) => ({ symbol, close, bar_end: "2026-12-11T16:00:00Z" })) },
    reference: sample.map(([symbol, name, sector]) => ({ symbol, name, sector })),
    days: [],
    fundamentals: sample.map(([symbol, , , , market_cap, pe_ratio]) =>
      ({ symbol, market_cap, pe_ratio, fetched_at: "2026-12-10T22:00:00Z" })),
    baselines: [
      { screen: "movers", session_date: "2026-12-11", cutoff: "2026-12-11T14:35:00Z", rows: baselineRows(sample, 0.001) },
      { screen: "close", session_date: "2026-12-10", cutoff: "2026-12-10T20:55:00Z", rows: baselineRows(sample, 0.002) },
    ],
  } });
  await open(page);
  await signIn(page);
  await expect(page.getByRole("table")).toBeVisible();
  return fake;
}

test("combines search and sector filters and resets to the first page", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await openSample(page);

  const search = page.getByRole("searchbox", { name: "Symbol or company" });
  const sector = page.getByRole("combobox", { name: "Sector" });
  const status = page.getByRole("status");
  const next = page.getByRole("button", { name: "Next" });
  const previous = page.getByRole("button", { name: "Previous" });

  await next.click();
  await expect(status).toHaveText("Showing 51–51 of 51 stocks.");
  await sector.selectOption("Healthcare");
  await expect(status).toHaveText("Showing 1–2 of 2 stocks.");
  await expect(previous).toBeDisabled();

  await search.fill("beTA");
  await expect(page.getByRole("rowheader")).toHaveText("DEMOB");
  await expect(status).toHaveText("Showing 1–1 of 1 stock.");
  await search.fill("Alpha");
  await expect(page.getByText("No stocks found.")).toBeVisible();
  await expect(status).toHaveText("Showing 0–0 of 0 stocks.");
  await expect(next).toBeDisabled();

  await page.getByRole("button", { name: "Clear filters" }).press("Enter");
  await expect(search).toHaveValue("");
  await expect(sector).toHaveValue("");
  await expect(status).toHaveText("Showing 1–50 of 51 stocks.");
  await expect(next).toBeEnabled();
  const pageOverflows = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  expect(pageOverflows).toBe(false);
});

test("combines financial ranges with search and sector and shows invalid bounds", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await openSample(page);

  const price = page.getByRole("group", { name: "Price (USD)" });
  const minimumPrice = price.getByLabel("Minimum");
  const maximumPrice = price.getByLabel("Maximum");
  const minimumCap = page.getByRole("group", { name: "Market cap (USD)" }).getByLabel("Minimum");
  const maximumPE = page.getByRole("group", { name: "P/E ratio" }).getByLabel("Maximum");
  const search = page.getByRole("searchbox", { name: "Symbol or company" });
  const sector = page.getByRole("combobox", { name: "Sector" });
  const status = page.getByRole("status");
  const alert = page.getByRole("alert");

  await page.getByRole("button", { name: "Next" }).click();
  await expect(status).toHaveText("Showing 51–51 of 51 stocks.");
  await maximumPrice.fill("75");
  await expect(status).toHaveText("Showing 1–5 of 5 stocks.");
  await expect(page.getByRole("button", { name: "Previous" })).toBeDisabled();

  await minimumCap.fill("0.45B");
  await expect(status).toHaveText("Showing 1–2 of 2 stocks.");
  await minimumCap.fill("0");
  await expect(status).toHaveText("Showing 1–4 of 4 stocks.");
  await search.fill("demo");
  await sector.selectOption("Healthcare");
  await expect(status).toHaveText("Showing 1–2 of 2 stocks.");
  await maximumPE.fill("20");
  await expect(page.getByRole("rowheader")).toHaveText("DEMOF");
  await expect(search).toHaveValue("demo");
  await expect(sector).toHaveValue("Healthcare");

  await minimumPrice.fill("80");
  await expect(alert).toContainText("Each minimum must be at most its maximum");
  await expect(page.getByRole("table")).toHaveCount(0);
  await minimumPrice.fill("40");
  await expect(alert).toHaveCount(0);
  await expect(page.getByRole("rowheader")).toHaveText("DEMOF");

  await maximumPrice.fill("invalid");
  await expect(alert).toContainText("Enter finite numbers");
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(maximumPrice).toHaveValue("");
  await expect(minimumCap).toHaveValue("");
  await expect(maximumPE).toHaveValue("");
  await expect(status).toHaveText("Showing 1–50 of 51 stocks.");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("lists stocks that only just fail one number filter", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await openSample(page);
  const near = page.getByRole("region", { name: "Just missed" });
  await expect(near).toBeHidden();
  await page.getByRole("group", { name: "Price (USD)" }).getByLabel("Maximum").fill("70");
  await expect(page.getByRole("status")).toContainText("just missed a filter, listed below the pages.");
  await expect(near.getByRole("listitem").first()).toContainText("your maximum is $70.00");
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT, fullPage: true });
  await near.getByRole("button").first().click();
  await page.getByRole("button", { name: "Back to the list" }).click();
  await expect(near.getByRole("button").first()).toBeFocused();
});

test("sorts by keyboard, keeps missing values last, and preserves ties between pages", async ({ page }) => {
  const fake = await openSample(page);
  const status = page.getByRole("status");
  const symbols = page.getByRole("rowheader");
  const next = page.getByRole("button", { name: "Next" });
  const search = page.getByRole("searchbox", { name: "Symbol or company" });
  const minimumPrice = page.getByRole("group", { name: "Price (USD)" }).getByLabel("Minimum");
  const marketCap = page.getByRole("columnheader", { name: "Market cap (USD)" });
  const marketCapSort = marketCap.getByRole("button");

  await search.fill("demo");
  await minimumPrice.fill("20");
  await next.click();
  await expect(status).toHaveText("Showing 51–51 of 51 stocks.");
  await marketCapSort.press("Enter");
  await expect(marketCap).toHaveAttribute("aria-sort", "ascending");
  await expect(status).toHaveText("Showing 1–50 of 51 stocks.");
  await expect(marketCapSort).toBeFocused();
  await expect(symbols.first()).toHaveText("DEMOE");
  await expect(search).toHaveValue("demo");
  await expect(minimumPrice).toHaveValue("20");
  await next.click();
  await expect(symbols).toHaveText("DEMOC");

  await marketCapSort.press("Space");
  await expect(marketCap).toHaveAttribute("aria-sort", "descending");
  await expect(symbols.first()).toHaveText("DEMOA");
  await next.click();
  await expect(symbols).toHaveText("DEMOC");

  const sector = page.getByRole("columnheader", { name: "Sector" });
  await sector.getByRole("button").click();
  await expect(sector).toHaveAttribute("aria-sort", "ascending");
  await expect(page.locator("th[aria-sort]")).toHaveCount(1);
  await expect(status).toHaveText("Showing 1–50 of 51 stocks.");
  await expect(symbols.last()).toHaveText("TEST44");
  await next.click();
  await expect(symbols).toHaveText("TEST45");

  await page.getByRole("combobox", { name: "Sector" }).selectOption("Healthcare");
  await expect(symbols).toHaveText(["DEMOB", "DEMOF"]);
  await expect(sector).toHaveAttribute("aria-sort", "ascending");
  await page.getByRole("columnheader", { name: "Price (USD)" }).getByRole("button").click();
  await expect(symbols).toHaveText(["DEMOF", "DEMOB"]);

  // Equal prices straddle the page break, and the store sends them in reverse order.
  const stored = fake.data.snapshot as typeof snapshot;
  fake.data = { ...fake.data, snapshot: { ...stored, rows: [...stored.rows].reverse() },
    reference: [...fake.data.reference].reverse() };
  await page.reload();
  await page.getByRole("button", { name: "Price (USD)", exact: true }).click();
  await expect(symbols.last()).toHaveText("TEST44");
  await next.click();
  await expect(symbols).toHaveText("TEST45");
});

test("has no serious accessibility problems on a wide or a narrow screen", async ({ page }) => {
  await openSample(page);
  await expect(page.getByRole("table").getByRole("rowheader", { name: "DEMOA" })).toBeVisible();
  expect(await seriousAccessibilityProblems(page)).toEqual([]);

  await page.setViewportSize({ width: 320, height: 720 });
  expect(await seriousAccessibilityProblems(page)).toEqual([]);

  await page.getByRole("combobox", { name: "Sector" }).selectOption("Utilities");
  await expect(page.getByRole("status")).toHaveText("Showing 1–1 of 1 stock.");
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
});

test("groups watched stocks, filters by group from page two, and keeps them after reload", async ({ page }) => {
  await openSample(page);
  await page.evaluate((symbols) => localStorage.setItem("stock-vision:watchlist:v1", JSON.stringify(symbols)),
    sampleStocks(45).map(([symbol]) => symbol as string));
  await page.reload();
  await openView(page, "My watchlist (51)");

  const first = page.getByRole("combobox", { name: "Group for DEMOA" });
  await first.fill("Core");
  await first.press("Enter");
  await expect(first).toBeFocused();

  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByRole("rowheader")).toHaveText("TEST45");
  const filter = page.getByRole("combobox", { name: "Group", exact: true });
  await filter.selectOption("g:Core");
  await expect(page.getByRole("rowheader")).toHaveText("DEMOA");
  // The longest, widest group name still fits a narrow phone.
  const wide = "W".repeat(30);
  await first.fill(wide);
  await first.press("Enter");
  await filter.selectOption(`g:${wide}`);
  await page.setViewportSize({ width: 320, height: 720 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.setViewportSize({ width: 1280, height: 720 });
  await first.fill("Core");
  await first.press("Enter");
  await filter.selectOption("g:Core");
  expect(await seriousAccessibilityProblems(page)).toEqual([]);

  await page.reload();
  await openView(page, "My watchlist (51)");
  await expect(page.getByRole("combobox", { name: "Group for DEMOA" })).toHaveValue("Core");
  const [download] = await Promise.all([
    page.waitForEvent("download"), page.getByRole("button", { name: "Export CSV" }).click(),
  ]);
  const saved = await readFile(await download.path(), "utf8");
  expect(saved).toContain("P/E ratio,Dividend yield (%),Past-year profit per share (USD),Sales growth (%),Profit margin (%),Debt to equity,From 52-week high (%),From 90-day high (%),Bar ended,Today,5 days,P/E vs peers,Target price,Look again,Group,Note\r\n");
  expect(saved).toMatch(/\nDEMOA,.*,Core,\r\n/);

  // Enter on a row that leaves the shown group keeps focus in the watchlist controls.
  await page.getByRole("combobox", { name: "Group", exact: true }).selectOption("g:Core");
  const kept = page.getByRole("combobox", { name: "Group for DEMOA" });
  await kept.fill("Later");
  await kept.press("Enter");
  await expect(page.getByRole("button", { name: "My watchlist (51)" })).toBeFocused();
  await page.getByRole("combobox", { name: "Group", exact: true }).selectOption("g:Later");
  await page.getByRole("combobox", { name: "Group for DEMOA" }).fill("Core");
  await page.getByRole("combobox", { name: "Group for DEMOA" }).press("Enter");

  // So does Tab, which would otherwise land on the leaving row's own button.
  await page.getByRole("combobox", { name: "Group", exact: true }).selectOption("g:Core");
  await page.getByRole("combobox", { name: "Group for DEMOA" }).fill("Later");
  await page.getByRole("combobox", { name: "Group for DEMOA" }).press("Tab");
  await expect(page.getByRole("button", { name: "My watchlist (51)" })).toBeFocused();
  await page.getByRole("combobox", { name: "Group", exact: true }).selectOption("g:Later");
  await page.getByRole("combobox", { name: "Group for DEMOA" }).fill("Core");
  await page.getByRole("combobox", { name: "Group for DEMOA" }).press("Enter");

  // And Shift+Tab onto a sort button, which goes when the group's only stock leaves it.
  await page.getByRole("combobox", { name: "Group", exact: true }).selectOption("g:Core");
  await page.getByRole("combobox", { name: "Group for DEMOA" }).fill("Later");
  await page.getByRole("combobox", { name: "Group for DEMOA" }).press("Shift+Tab");
  await expect(page.getByRole("button", { name: "My watchlist (51)" })).toBeFocused();
  await page.getByRole("combobox", { name: "Group", exact: true }).selectOption("g:Later");
  await page.getByRole("combobox", { name: "Group for DEMOA" }).fill("Core");
  await page.getByRole("combobox", { name: "Group for DEMOA" }).press("Enter");

  // Also when a search hides the group's other stocks, so the edit empties the table.
  await page.getByRole("combobox", { name: "Group for TEST45" }).or(page.getByRole("button", { name: "Next" })).first().waitFor();
  await page.getByRole("combobox", { name: "Group", exact: true }).selectOption("");
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("combobox", { name: "Group for TEST45" }).fill("Core");
  await page.getByRole("combobox", { name: "Group for TEST45" }).press("Enter");
  await page.getByRole("combobox", { name: "Group", exact: true }).selectOption("g:Core");
  await page.getByRole("searchbox").fill("DEMOA");
  await expect(page.getByRole("status")).toHaveText("Showing 1–1 of 1 stock.");
  await page.getByRole("combobox", { name: "Group for DEMOA" }).fill("Later");
  await page.getByRole("combobox", { name: "Group for DEMOA" }).press("Shift+Tab");
  await expect(page.getByRole("button", { name: "My watchlist (51)" })).toBeFocused();
  await page.getByRole("searchbox").fill("");

  // Removing the group's only stock falls back to all of them.
  await page.getByRole("combobox", { name: "Group", exact: true }).selectOption("g:Core");
  await page.getByRole("button", { name: "Remove TEST45 from watchlist" }).click();
  await expect(page.getByRole("status")).toHaveText("Showing 1–50 of 50 stocks.");
  await expect(page.getByRole("combobox", { name: "Group", exact: true })).toHaveValue("");
  expect(await page.evaluate(() => localStorage.getItem("stock-vision:watchlist-groups:v1"))).toBe('{"DEMOA":"Later"}');
});

test("keeps a note per watched stock, exports it, and drops it with the stock", async ({ page }) => {
  await openSample(page, 0);
  await page.getByRole("button", { name: "Watch DEMOA" }).click();
  await openView(page, "My watchlist (1)");
  const note = page.getByRole("textbox", { name: "Note for DEMOA" });
  await note.fill("=waiting on earnings, then decide");
  await note.press("Enter");
  await expect(note).toBeFocused();
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  await page.setViewportSize({ width: 320, height: 720 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.setViewportSize({ width: 1280, height: 720 });

  await page.reload();
  await openView(page, "My watchlist (1)");
  await expect(note).toHaveValue("=waiting on earnings, then decide");
  const [download] = await Promise.all([
    page.waitForEvent("download"), page.getByRole("button", { name: "Export CSV" }).click(),
  ]);
  expect(await readFile(await download.path(), "utf8")).toContain(`"'=waiting on earnings, then decide"\r\n`);

  const dated = () => page.evaluate(() => localStorage.getItem("stock-vision:watchlist-note-days:v1"));
  expect(await dated()).toMatch(/^\{"DEMOA":\{"day":"\d{4}-\d{2}-\d{2}","note":"=waiting on earnings, then decide"\}\}$/);
  await page.getByRole("button", { name: "Remove DEMOA from watchlist" }).click();
  expect(await page.evaluate(() => localStorage.getItem("stock-vision:watchlist-notes:v1"))).toBe("{}");
  expect(await dated()).toBe("{}");
});

test("keeps a target price per watched stock and drops it with the stock", async ({ page }) => {
  await openSample(page, 0);
  await page.getByRole("button", { name: "Watch DEMOA" }).click();
  await openView(page, "My watchlist (1)");
  const target = page.getByRole("textbox", { name: "Target price for DEMOA" });
  await target.fill("nope");
  await target.press("Enter");
  await expect(target).toHaveAttribute("aria-invalid", "true");
  await target.fill("1");
  await target.press("Enter");
  await expect(target).toBeFocused();
  await expect(target).toHaveAccessibleDescription(/% above target$/);
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  await page.setViewportSize({ width: 320, height: 720 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.setViewportSize({ width: 1280, height: 720 });

  await page.reload();
  await openView(page, "My watchlist (1)");
  await expect(target).toHaveValue("1");
  await page.getByRole("button", { name: "Remove DEMOA from watchlist" }).click();
  expect(await page.evaluate(() => localStorage.getItem("stock-vision:watchlist-targets:v1"))).toBe("{}");
});

test("lists a watched stock first once its look-again date has arrived", async ({ page }) => {
  await openSample(page, 0);
  await page.getByRole("button", { name: "Watch DEMOA" }).click();
  await page.getByRole("button", { name: "Watch DEMOB" }).click();
  await openView(page, "My watchlist (2)");
  const date = page.getByLabel("Look again date for DEMOB");
  await date.fill("2000-01-02");
  await date.press("Enter");
  await expect(date).toBeFocused();
  const first = page.getByRole("row").nth(1).getByRole("rowheader");
  await expect(first).toHaveText("DEMOA"); // Editing never moves the row under the user.
  expect(await seriousAccessibilityProblems(page)).toEqual([]);

  await page.reload();
  await openView(page, "My watchlist (2, 1 due)");
  await expect(first).toHaveText("DEMOB");
  await expect(page.getByRole("row").nth(1)).toContainText("Due");
  await page.setViewportSize({ width: 320, height: 720 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.getByRole("button", { name: "Remove DEMOB from watchlist" }).click();
  expect(await page.evaluate(() => localStorage.getItem("stock-vision:watchlist-dates:v1"))).toBe("{}");
});

test("exports every row of the filtered, sorted view, not only the page shown", async ({ page }) => {
  await openSample(page, 110);
  await page.getByRole("searchbox").fill("alpha"); // DEMOA and its 110 copies, not DEMOB to DEMOF.
  await page.getByRole("button", { name: "Symbol", exact: true }).click(); // descending
  await expect(page.getByRole("status")).toHaveText("Showing 1–50 of 111 stocks.");
  const button = page.getByRole("button", { name: "Export CSV" });
  const [download] = await Promise.all([page.waitForEvent("download"), button.press("Enter")]);
  expect(download.suggestedFilename()).toBe("stock-vision.csv");
  const lines = (await readFile(await download.path(), "utf8")).trimEnd().split("\r\n");
  expect(lines).toHaveLength(112);
  expect(lines[0]).toBe("\uFEFFSymbol,Company,Sector,Price (USD),Market cap (USD),P/E ratio,Dividend yield (%),Past-year profit per share (USD),Sales growth (%),Profit margin (%),Debt to equity,From 52-week high (%),From 90-day high (%),Bar ended,Today,5 days,P/E vs peers");
  // Every matching symbol, once each, in the sorted order.
  const matching = sampleStocks(110).filter(([, name]) => name === "Demo Alpha").map(([symbol]) => symbol as string);
  expect(lines.slice(1).map((line) => line.split(",")[0])).toEqual(matching.sort().reverse());
  await expect(button).toBeFocused();

  await page.getByRole("searchbox").fill("no such company");
  await expect(button).toBeDisabled();

  await page.getByRole("searchbox").fill("");
  await expect(button).toBeEnabled();
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
});

test("switches to a readable light theme and remembers it", async ({ page }) => {
  await openSample(page);
  const toggle = page.getByRole("button", { name: "Light theme" });
  const background = () => page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor);
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  expect(await background()).toBe("rgb(14, 23, 38)");
  await toggle.press("Enter");
  expect(await background()).toBe("rgb(247, 249, 252)");

  await page.reload();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  expect(await background()).toBe("rgb(247, 249, 252)");
  await page.getByRole("button", { name: "Watch DEMOA" }).click();
  for (const view of ["My watchlist (1)", "Today’s movers"]) {
    await openView(page, view);
    await expect(page.getByRole("table")).toBeVisible();
    await page.getByRole("row").nth(1).hover();
    expect(await seriousAccessibilityProblems(page)).toEqual([]);
  }
  await toggle.click();
  expect(await background()).toBe("rgb(14, 23, 38)");
});

test("shortens table rows and remembers it", async ({ page }) => {
  await openSample(page);
  const toggle = page.getByRole("button", { name: "Compact rows" });
  const height = async () => (await page.locator("tbody tr").first().boundingBox())!.height;
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  const normal = await height();
  await toggle.press("Enter");
  const compact = await height();
  expect(compact).toBeLessThan(normal * 0.75);
  expect(await seriousAccessibilityProblems(page)).toEqual([]);

  await page.reload();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect.poll(height).toBe(compact);
  await toggle.click();
  expect(await height()).toBe(normal);
});

test("moves and pins columns by keyboard, per screen, and keeps them after reload", async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 720 });
  await openSample(page);
  const headers = page.locator("thead th");
  await expect(headers.first()).toBeVisible();
  await page.getByText("Columns", { exact: true }).press("Enter");

  const left = page.getByRole("button", { name: "Move left: Price (USD)" });
  await left.press("Enter");
  await expect(left).toBeFocused();
  const announced = page.locator(".columns-panel [aria-live]");
  await expect(announced).toHaveText("Price (USD) moved left, now column 3.");
  await left.press("Enter");
  await expect(announced).toHaveText("Price (USD) moved left, now column 2.");
  await expect(left).toHaveAttribute("aria-disabled", "true");
  await expect(left).toBeFocused();
  const pin = page.getByRole("button", { name: "Pin: P/E ratio" });
  await pin.press("Enter");
  await expect(pin).toBeFocused();
  await expect(headers).toHaveText(["Symbol", "P/E ratio", "Price (USD)", "Today", "5 days", "Company", "Sector", "Market cap (USD)", "Dividend yield (%)", "Past-year profit per share (USD)", "Sales growth (%)", "Profit margin (%)", "Debt to equity", "From 52-week high (%)", "From 90-day high (%)", "P/E vs peers", "Watchlist"]);

  // Pinned columns stay put when the table scrolls sideways.
  const pinned = page.locator("tbody tr").first().locator(".pinned").nth(1);
  const before = (await pinned.boundingBox())!.x;
  await page.locator(".table-scroll").evaluate((element) => element.scrollTo({ left: 400 }));
  expect((await pinned.boundingBox())!.x).toBeCloseTo(before, 0);
  // Only the last column that stays put carries the edge line.
  await expect(page.locator("thead th[data-edge]")).toHaveText("P/E ratio");
  expect(await seriousAccessibilityProblems(page)).toEqual([]);

  // Sorting and the export follow the new order.
  await page.getByRole("button", { name: "Price (USD)", exact: true }).click();
  const [download] = await Promise.all([
    page.waitForEvent("download"), page.getByRole("button", { name: "Export CSV" }).click(),
  ]);
  expect(await readFile(await download.path(), "utf8")).toContain("Symbol,P/E ratio,Price (USD),Company");

  await page.reload();
  await expect(headers).toHaveText(["Symbol", "P/E ratio", "Price (USD)", "Today", "5 days", "Company", "Sector", "Market cap (USD)", "Dividend yield (%)", "Past-year profit per share (USD)", "Sales growth (%)", "Profit margin (%)", "Debt to equity", "From 52-week high (%)", "From 90-day high (%)", "P/E vs peers", "Watchlist"]);
  await openView(page, "Today’s movers");
  await expect(headers.nth(1)).toHaveText("Change (%)");

  await page.setViewportSize({ width: 320, height: 720 });
  await openView(page, "All stocks");
  await expect(headers.nth(1)).toHaveCSS("position", "static");
  await expect(page.locator("thead th[data-edge]")).toHaveText("Symbol"); // the phone unsticks the pins
  await page.getByText("Columns", { exact: true }).click();
  await page.getByRole("button", { name: "Reset columns" }).click();
  await expect(headers.nth(1)).toHaveText("Company");
  await expect(page.locator("[data-edge]")).toHaveCount(0);
});

test("unsticks a pinned column that would leave no room to scroll", async ({ page }) => {
  await page.setViewportSize({ width: 645, height: 720 });
  await openSample(page);
  const headers = page.locator("thead th");
  await expect(headers.first()).toBeVisible();
  await page.getByText("Columns", { exact: true }).click();
  await page.getByRole("button", { name: "Pin: Company" }).click();
  await page.getByRole("button", { name: "Pin: Price (USD)" }).click();
  await expect(headers.nth(1)).toHaveCSS("position", "sticky");
  await expect(headers.nth(2)).toHaveCSS("position", "static");
  // A wider window has room for both again.
  await page.setViewportSize({ width: 1200, height: 720 });
  await expect(headers.nth(2)).toHaveCSS("position", "sticky");
});

test("saves, applies, and deletes filters across screens and keeps them after reload", async ({ page }) => {
  await openSample(page);
  const search = page.getByLabel("Symbol or company");
  const minimumCap = page.getByRole("group", { name: "Market cap (USD)" }).getByLabel("Minimum");
  const sorted = page.locator("th[aria-sort]");
  await search.fill("Demo");
  await minimumCap.fill("1");
  await page.getByRole("button", { name: "P/E ratio", exact: true }).click();
  await page.getByText("Saved filters", { exact: true }).press("Enter");
  const name = page.getByLabel("Name", { exact: true });
  await name.fill("Large");
  await name.press("Enter");
  await expect(page.getByRole("button", { name: "Apply: Large" })).toBeVisible();

  // A change screen has no market cap, so its range and a sort it cannot show are dropped.
  await openView(page, "Today’s movers");
  await search.fill("");
  await page.getByRole("button", { name: "Apply: Large" }).click();
  await expect(search).toHaveValue("Demo");
  await expect(sorted).toHaveText("Change (%)");
  // The saved market-cap minimum is hidden here, so DEMOC (no market cap) still shows.
  await expect(page.getByRole("rowheader", { name: "DEMOC" })).toBeVisible();
  await name.fill("Movers");
  await page.getByRole("button", { name: "Save filter" }).click();

  // Back on the standard table, a change sort falls back to symbol order.
  await page.reload();
  await page.getByText("Saved filters", { exact: true }).click();
  await page.getByRole("button", { name: "Apply: Movers" }).click();
  await expect(sorted).toHaveText("Symbol");
  await expect(sorted).toHaveAttribute("aria-sort", "ascending");
  await page.getByRole("button", { name: "Apply: Large" }).click();
  await expect(minimumCap).toHaveValue("1");
  await expect(sorted).toHaveText("P/E ratio");
  expect(await seriousAccessibilityProblems(page)).toEqual([]);

  await page.getByRole("button", { name: "Delete: Large" }).press("Enter");
  await expect(name).toBeFocused();
  await page.reload();
  await page.getByText("Saved filters", { exact: true }).click();
  await expect(page.getByRole("button", { name: "Apply: Movers" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Apply: Large" })).toHaveCount(0);
});

test("says so when another tab has filled the last saved filter", async ({ page }) => {
  await openSample(page);
  await page.getByText("Saved filters", { exact: true }).click();
  // Written by this page itself, so no storage event tells the panel, as before one arrives.
  await page.evaluate(() => localStorage.setItem("stock-vision:filters:v1",
    JSON.stringify(Array.from({ length: 20 }, (_, index) => ({ name: `f${index}` })))));
  const name = page.getByLabel("Name", { exact: true });
  await name.fill("One more");
  await name.press("Enter");
  await expect(page.locator(".saved-filters").getByRole("status"))
    .toHaveText("You have 20 saved filters. Delete one first.");
  await expect(name).toHaveValue("One more");
});

test("does not claim a filter was saved when the browser refuses to keep it", async ({ page }) => {
  await page.addInitScript(() => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      // Only the filters: the sign-in itself must still be kept.
      if (key === "stock-vision:filters:v1") throw new DOMException("full", "QuotaExceededError");
      setItem.call(this, key, value);
    };
  });
  await openSample(page);
  await page.getByText("Saved filters", { exact: true }).click();
  const name = page.getByLabel("Name", { exact: true });
  await name.fill("Mine");
  await name.press("Enter");
  const note = page.locator(".saved-filters").getByRole("status");
  await expect(note).toHaveText("Mine is kept for this visit only.");
  await expect(page.getByRole("alert")).toHaveText("This browser wouldn't save your filters.");
  await page.getByRole("button", { name: "Delete: Mine" }).click();
  await expect(note).toHaveText("Mine is deleted for this visit only.");
});

test("keeps the filters behind a button that counts them", async ({ page }) => {
  await openSample(page);
  const panel = page.locator(".filters-panel");
  const summary = panel.locator("summary");
  const minimum = page.getByRole("group", { name: "Price (USD)" }).getByLabel("Minimum");
  await expect(summary).toHaveText("Filters");
  await minimum.fill(" ");
  await expect(summary).toHaveText("Filters");
  await minimum.fill("x");
  await summary.press("Enter");
  await expect(minimum).toBeHidden();
  await expect(summary).toHaveText("Filters (1)");
  // Closing the panel must not hide why nothing shows.
  await expect(page.getByRole("alert")).toContainText("Enter finite numbers");
  await summary.press("Enter");
  await minimum.fill("20");
  await page.getByRole("combobox", { name: "Sector" }).selectOption("Technology");
  await expect(summary).toHaveText("Filters (2)");
  // Closed, the button still counts what narrows the table.
  await summary.press("Enter");
  await expect(minimum).toBeHidden();
  await expect(summary).toHaveText("Filters (2)");
  await expect(page.getByRole("status")).toHaveText("Showing 1–46 of 46 stocks.");
  await summary.press("Enter");
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(summary).toHaveText("Filters");
});

test("shows the biggest moves as tiles on All stocks only", async ({ page }) => {
  await openSample(page);
  const board = page.getByRole("region", { name: /^Change from the first collected price/ });
  await expect(board).toContainText("first collected price");
  const moves = (await board.locator("li span").allTextContents()).map((text) => Math.abs(parseFloat(text)));
  expect(moves).toHaveLength(7);
  expect(moves).toEqual([...moves].sort((a, b) => b - a));
  for (const text of await board.locator("li span").allTextContents()) expect(text).toMatch(/^[+-]/);
  for (const scheme of ["dark", "light"]) {
    if (scheme === "light") await page.getByRole("button", { name: "Light theme" }).click();
    for (const width of [1280, 645, 320]) {
      await page.setViewportSize({ width, height: 720 });
      expect(await seriousAccessibilityProblems(page)).toEqual([]);
      // The tiles wrap or stack; the page never scrolls sideways.
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      // Unequal widths only on one row; wrapped tiles are equal, so size can't mislead.
      const boxes = await board.locator("li").evaluateAll((tiles) => tiles.map((tile) => {
        const box = tile.getBoundingClientRect();
        return { top: box.top, width: Math.round(box.width) };
      }));
      if (width === 1280) expect(new Set(boxes.map((box) => box.top)).size).toBe(1);
      else expect(new Set(boxes.map((box) => box.width)).size).toBe(1);
    }
  }
  await openView(page, "Today’s movers");
  await expect(board).toHaveCount(0);

});

test("shows movers beside the watchlist, side by side when there is room", async ({ page }) => {
  await openSample(page);
  await page.getByRole("button", { name: /^Watch / }).first().click();
  await openView(page, "Movers and watchlist");
  const movers = page.getByRole("table", { name: "Biggest movers (10)" });
  const mine = page.getByRole("table", { name: "My watchlist (1)" });
  const moves = (await movers.locator("tbody td:last-child").allTextContents()).map((text) => Math.abs(parseFloat(text)));
  expect(moves).toEqual([...moves].sort((a, b) => b - a));
  await expect(mine.locator("tbody tr")).toHaveCount(1);
  for (const width of [1280, 320]) {
    await page.setViewportSize({ width, height: 720 });
    const [left, right] = [await movers.boundingBox(), await mine.boundingBox()];
    if (width === 1280) expect(right!.x).toBeGreaterThan(left!.x + left!.width);
    else expect(right!.y).toBeGreaterThan(left!.y + left!.height);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    expect(await seriousAccessibilityProblems(page)).toEqual([]);
  }
  const symbol = mine.getByRole("button");
  const name = await symbol.textContent();
  await symbol.click();
  await page.getByRole("button", { name: "Back to the list" }).click();
  // The ticker is in both lists; focus goes back to the one it was opened from.
  await expect(mine.getByRole("button", { name: name! })).toBeFocused();
});

test("tells a typed group apart from the built-in choices", async ({ page }) => {
  await openSample(page);
  await page.getByRole("button", { name: "Watch DEMOA" }).click();
  await page.getByRole("button", { name: "Watch DEMOB" }).click();
  await openView(page, "My watchlist (2)");
  await page.getByRole("combobox", { name: "Group for DEMOA" }).fill("All groups");
  await page.getByRole("combobox", { name: "Group for DEMOA" }).press("Enter");
  await expect(page.getByRole("combobox", { name: "Group", exact: true }).locator("option").nth(1))
    .toHaveText("All groups (your group)");
  // A second space would not show in the list, so it is the same group.
  await page.getByRole("combobox", { name: "Group for DEMOB" }).fill("All  groups");
  await page.getByRole("combobox", { name: "Group for DEMOB" }).press("Enter");
  await expect(page.getByRole("combobox", { name: "Group", exact: true }).locator("option"))
    .toHaveText(["All groups", "All groups (your group)"]);
  await page.getByRole("combobox", { name: "Group for DEMOB" }).fill("All groups (your group)");
  await page.getByRole("combobox", { name: "Group for DEMOB" }).press("Enter");

  const options = page.getByRole("combobox", { name: "Group", exact: true }).locator("option");
  // Built-in choice first, then the two typed names with labels that differ from it and each other.
  await expect(options).toHaveText(["All groups", "All groups (your group) (your group)", "All groups (your group)"]);
});

test("drops a market-cap range on a change view that hides it", async ({ page }) => {
  await openSample(page);
  const minimumCap = page.getByRole("group", { name: "Market cap (USD)" }).getByLabel("Minimum");
  const excluded = page.getByRole("rowheader", { name: "DEMOC" }); // No market cap.
  const change = page.getByRole("columnheader", { name: "Change (%)" });
  await minimumCap.fill("1");
  await expect(page.getByRole("status")).toHaveText("Showing 1–50 of 50 stocks.");
  await openView(page, "Today’s movers");
  await expect(change).toHaveAttribute("aria-sort", "descending");
  const changeCells = page.locator("tbody td").filter({ hasText: /^[+-]?\d+\.\d\d%$/ });
  const changes = async () => (await changeCells.allTextContents()).map(parseFloat);
  await expect(page.getByRole("status")).toContainText("Showing"); // Old rows stay until the new load.
  await expect(changeCells).toHaveCount(50); // Comparison prices load on their own.
  const down = await changes();
  expect(new Set(down).size).toBeGreaterThan(1);
  expect(down).toEqual([...down].sort((a, b) => b - a));
  await change.getByRole("button").click();
  await expect(change).toHaveAttribute("aria-sort", "ascending");
  await expect(page.getByRole("status")).toContainText("Showing"); // Old rows stay until the new load.
  await expect(changeCells).toHaveCount(50); // Comparison prices load on their own.
  const up = await changes();
  expect(up).toEqual([...up].sort((a, b) => a - b));
  expect(up[0]).toBeLessThan(down[0]);
  await change.getByRole("button").click();
  await expect(page.getByRole("group", { name: "Market cap (USD)" })).toHaveCount(0);
  await page.getByRole("searchbox").fill("DEMOC");
  await expect(excluded).toBeVisible();
  await change.getByRole("button").click();
  await expect(change).toHaveAttribute("aria-sort", "ascending");
  await page.setViewportSize({ width: 320, height: 720 });
  const box = await change.boundingBox();
  expect(box!.x + box!.width).toBeLessThanOrEqual(320);
  await openView(page, "All stocks");
  await expect(page.getByRole("columnheader", { name: "Symbol" })).toHaveAttribute("aria-sort", "ascending");
  await expect(minimumCap).toHaveValue("");
  await expect(excluded).toBeVisible();
});

test("returns to the previous page when results shrink", async ({ page }) => {
  const fake = await openSample(page, 95); // 101 stocks: three pages.
  const status = page.getByRole("status").filter({ hasText: "Showing" });
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await expect(status).toHaveText("Showing 101–101 of 101 stocks.");
  // The next snapshot has one stock fewer, so page three is empty.
  const before = fake.data.snapshot as typeof snapshot;
  fake.data = { ...fake.data, snapshot: { ...before, symbol_count: 100, fresh: 100, rows: before.rows.slice(0, 100) },
    reference: fake.data.reference.slice(0, 100) };
  await page.clock.fastForward("01:01");
  await expect(status).toHaveText("Showing 51–100 of 100 stocks.");
  await expect(page.getByRole("button", { name: "Next" })).toBeDisabled();
});

test("goes back to page one when a filter or view changes, even if later pages still have rows", async ({ page }) => {
  await openSample(page, 110); // 116 stocks, so every change below still leaves more than one page.
  const status = page.getByRole("status").filter({ hasText: "Showing" });
  const symbols = sampleStocks(110).map(([symbol]) => symbol as string);
  await page.evaluate((all) => {
    localStorage.setItem("stock-vision:watchlist:v1", JSON.stringify(all));
    localStorage.setItem("stock-vision:watchlist-groups:v1",
      JSON.stringify(Object.fromEntries(all.slice(0, 60).map((symbol) => [symbol, "Core"]))));
  }, symbols);
  await page.reload();
  const fromPageTwo = async (change: () => Promise<unknown>, total: number) => {
    await page.getByRole("button", { name: "Next" }).click();
    await expect(status).toContainText("Showing 51–");
    await change();
    await expect(status).toHaveText(`Showing 1–50 of ${total} stocks.`);
  };
  const search = page.getByRole("searchbox", { name: "Symbol or company" });
  const price = page.getByRole("group", { name: "Price (USD)" });
  await expect(status).toHaveText("Showing 1–50 of 116 stocks.");
  await fromPageTwo(() => page.getByRole("combobox", { name: "Sector" }).selectOption("Technology"), 111);
  await fromPageTwo(() => search.fill("alpha"), 110); // DEMOA and the copies still in Technology.
  await fromPageTwo(() => price.getByLabel("Minimum").fill("30"), 110);
  await fromPageTwo(() => price.getByLabel("Maximum").fill("200"), 110);
  await fromPageTwo(() => page.getByRole("button", { name: "Clear filters" }).click(), 116);
  await fromPageTwo(() => openView(page, "Today’s movers"), 116);
  await fromPageTwo(() => openView(page, "My watchlist (116)"), 116);
  await fromPageTwo(() => page.getByRole("combobox", { name: "Group", exact: true }).selectOption("g:Core"), 60);
  await page.getByRole("combobox", { name: "Group", exact: true }).selectOption("");
  await page.getByText("Saved filters", { exact: true }).click();
  await page.getByLabel("Name", { exact: true }).fill("Everything");
  await page.getByRole("button", { name: "Save filter" }).click();
  await fromPageTwo(() => page.getByRole("button", { name: "Apply: Everything" }).click(), 116);
});

test("compares two stocks with fundamentals, with unequal bars on a phone", async ({ page }) => {
  await openSample(page);
  await openView(page, "Compare");

  const first = page.getByRole("combobox", { name: "First stock" });
  await expect(first).toBeVisible();
  await expect(page.getByRole("button", { name: "Export CSV" })).toHaveCount(0);
  await first.selectOption("TEST45");
  await expect(page.getByRole("heading", { name: /TEST45 against Utilities/ })).toBeVisible();
  await expect(page.getByRole("img", { name: /Market cap and P\/E ratio of \d+ stocks, with TEST45/ })).toBeVisible();
  expect(await seriousAccessibilityProblems(page)).toEqual([]);

  await expect(page.getByText(/ times the size of | about the same size /)).toBeVisible();
  await expect(page.getByRole("row", { name: /^P\/E higher than, its sector/ })).toBeVisible();
  await page.setViewportSize({ width: 320, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  // Unequal values keep unequal bars on a phone.
  await first.selectOption("DEMOB");
  const widths = await page.locator(".sector-card").first().locator("dl").nth(1).locator(".bar")
    .evaluateAll((bars) => bars.map((bar) => bar.getBoundingClientRect().width));
  expect(widths[1]).toBeLessThan(widths[0]);

  await openView(page, "All stocks");
  await expect(page.getByRole("button", { name: "Export CSV" })).toBeVisible();
});

test("pages back with Previous and filters the watchlist by sector", async ({ page }) => {
  await openSample(page, 95); // 101 stocks: from page three, Previous is not the same as page one.
  const symbols = page.getByRole("rowheader");
  const status = page.getByRole("status").filter({ hasText: "Showing" });
  await page.getByRole("button", { name: "Watch DEMOA" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Watch TEST95" }).click();
  await page.getByRole("button", { name: "Previous" }).click();
  await expect(status).toHaveText("Showing 51–100 of 101 stocks.");
  await page.getByRole("button", { name: "Previous" }).click();
  await expect(symbols.first()).toHaveText("DEMOA");
  await openView(page, "My watchlist (2)");
  await expect(symbols).toHaveText(["DEMOA", "TEST95"]);
  await page.getByRole("combobox", { name: "Sector" }).selectOption("Utilities");
  await expect(symbols).toHaveText(["TEST95"]);
});

test("never shows the old view's rows under a change view's headings", async ({ page }) => {
  await openSample(page);
  await expect(page.getByRole("region", { name: /^Change from/ })).toBeVisible(); // Comparison prices are in.
  // Old rows have no change yet, so any "Unavailable" under the Change heading is a stale row.
  await page.evaluate(() => {
    new MutationObserver(() => {
      const headers = [...document.querySelectorAll("thead th")];
      const column = headers.findIndex((th) => th.textContent?.includes("Change (%)"));
      if (column < 0) return;
      for (const row of document.querySelectorAll<HTMLTableRowElement>("tbody tr")) {
        if (row.cells[column]?.textContent === "Unavailable") document.body.dataset.stale = "yes";
      }
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
  });
  await openView(page, "Today’s movers");
  await expect(page.getByRole("columnheader", { name: "Change (%)" })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Showing" })).toBeVisible();
  await expect(page.locator("body")).not.toHaveAttribute("data-stale");
});

test("never shows one change view's rows under the other's headings", async ({ page }) => {
  await openSample(page);
  await expect(page.getByRole("region", { name: /^Change from/ })).toBeVisible(); // Comparison prices are in.
  await openView(page, "Since last close");
  await expect(page.getByRole("status").filter({ hasText: "Showing" })).toBeVisible();
  // The two views compare against different prices, so a last-close price under the movers heading is stale.
  await page.evaluate(() => {
    const read = (heading: string) => {
      const column = [...document.querySelectorAll("thead th")].findIndex((th) => th.textContent?.includes(heading));
      if (column < 0) return [];
      return [...document.querySelectorAll<HTMLTableRowElement>("tbody tr")]
        .map((row) => `${row.cells[0].textContent} ${row.cells[column].textContent}`);
    };
    const before = new Set(read("Previous session"));
    document.body.dataset.before = String(before.size);
    new MutationObserver(() => {
      if (read("First price today").some((row) => before.has(row))) document.body.dataset.stale = "yes";
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
  });
  await expect(page.locator("body")).toHaveAttribute("data-before", "50");
  await openView(page, "Today’s movers");
  await expect(page.getByRole("columnheader", { name: "First price today (USD)" })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Showing" })).toBeVisible();
  await expect(page.locator("body")).not.toHaveAttribute("data-stale");
});

test("tests a screen against stored sessions and says how few they are", async ({ page }) => {
  const day = (date: string, AAPL: number, MSFT: number) =>
    ({ session_date: date, cutoff: `${date}T21:00:00Z`, closes: { AAPL, MSFT } });
  const fake = await fakeSupabase(page);
  await open(page);
  await signIn(page);
  await page.getByLabel("6-digit code from your authenticator app").fill("123456");
  await page.getByRole("button", { name: "Verify" }).click();

  await openView(page, "Backtest");
  await expect(page.getByText("Stored daily prices are unavailable right now.")).toBeVisible();
  fake.data.closes = [day("2026-12-09", 180, 400), day("2026-12-10", 189, 396), day("2026-12-11", 190.25, 410.5)];
  await page.getByRole("button", { name: "Try again" }).click();

  await expect(page.getByLabel("Screen")).toHaveValue("gainers");
  await expect(page.getByText("This covers 1 session. A few sessions prove little.")).toBeVisible();
  const picks = page.getByRole("table", { name: "Backtest picks" });
  await expect(picks.getByRole("row", { name: /AAPL \+0\.66% \$189\.00 \$190\.25/ })).toBeVisible();
  await page.getByLabel("Screen").selectOption("losers");
  await expect(picks.getByRole("row", { name: /MSFT \+3\.66% \$396\.00 \$410\.50/ })).toBeVisible();
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  });

test("measures movers from the last visit saved in this browser", async ({ page }) => {
  await openSample(page);
  await openView(page, "Since last visit");
  await expect(page.getByText("no earlier visit to compare with yet")).toBeVisible();
  // Make the saved visit old and its prices different, as after a day away.
  await page.evaluate(() => {
    const visit = JSON.parse(localStorage.getItem("stock-vision:last-visit:v1")!);
    visit.seenAt = 0;
    visit.latest.cutoff = "2026-12-10T21:00:00Z";
    visit.latest.session_date = "2026-12-10";
    for (const symbol of Object.keys(visit.latest.prices)) visit.latest.prices[symbol] *= symbol === "DEMOB" ? 0.92 : 1 + ((Object.keys(visit.latest.prices).indexOf(symbol) % 7) - 3) / 100;
    localStorage.setItem("stock-vision:last-visit:v1", JSON.stringify(visit));
  });
  await page.reload();
  await openView(page, "Since last visit");
  await expect(page.getByRole("region", { name: "Biggest moves since your last visit" })).toContainText("DEMOB");
  await expect(page.getByRole("row").nth(1)).toContainText("DEMOB");
  await expect(page.getByRole("columnheader", { name: "Price at last visit (USD)" })).toBeVisible();
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  if (process.env.SHOTS) {
    await page.screenshot({ path: `${process.env.SHOTS}/visit-wide.png` });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: `${process.env.SHOTS}/visit-phone.png` });
  }
});

test("shows the session's volume beside the price, and a dash without one", async ({ page }) => {
  const fake = await fakeSupabase(page, {
    data: { snapshot, reference, days: [], volume: [{ cutoff: snapshot.cutoff, volumes: { AAPL: 1234567 } }] },
  });
  await open(page);
  await signIn(page);
  await page.getByLabel("6-digit code from your authenticator app").fill("123456");
  await page.getByRole("button", { name: "Verify" }).click();

  const table = page.getByRole("table");
  await expect(table.getByRole("columnheader", { name: "Volume" })).toBeVisible();
  await expect(table.getByRole("row", { name: /AAPL/ })).toContainText("1.2M");
  await expect(table.getByRole("row", { name: /MSFT/ })).toContainText("—");
  await expect(page.getByText("Volume is shares traded so far this session", { exact: false })).toBeVisible();
  expect(await seriousAccessibilityProblems(page)).toEqual([]);

  // Without the view there is no column.
  fake.data.volume = undefined;
  await page.reload();
  await expect(page.getByText("Volume is unavailable right now.")).toBeVisible();
  await expect(table.getByRole("columnheader", { name: "Volume" })).toHaveCount(0);
});

test("sets and removes a price alert on a ticker", async ({ page }) => {
  const fake = await fakeSupabase(page, { aal: "aal2", alerts: [{ symbol: "MSFT", above: null, below: 400 }] });
  await open(page);
  await signIn(page);
  await page.getByRole("button", { name: "Watch AAPL" }).click();
  await openView(page, "Alerts");

  const panel = page.getByRole("region", { name: "Price alerts" });
  await expect(panel.getByRole("listitem")).toHaveText(["MSFT at or below $400.00Remove"]);
  await panel.getByLabel("Ticker").selectOption("AAPL");
  await panel.getByRole("button", { name: "Save alert" }).click();
  await expect(panel.getByText("Enter a price or a percent above 0, or tick the unusual-move box.")).toBeVisible();
  await panel.getByLabel("At or above (USD)").fill("200");
  await panel.getByRole("button", { name: "Save alert" }).click();
  await expect(panel.getByText("Alert saved for AAPL.")).toBeVisible();
  expect(fake.alerts).toContainEqual({ symbol: "AAPL", above: 200, below: null, move: null, unusual: false });
  for (const bad of ["0", "-4", "1000", "four"]) {
    await panel.getByLabel("Or a move in a day (%)").fill(bad);
    await panel.getByRole("button", { name: "Save alert" }).click();
    await expect(panel.getByText("Enter a percent above 0 and below 1000, or leave it empty.")).toBeVisible();
  }
  await panel.getByLabel("At or above (USD)").fill("");
  await panel.getByLabel("Or a move in a day (%)").fill("4.5");
  await panel.getByRole("button", { name: "Save alert" }).click();
  await expect(panel.getByText("Alert saved for AAPL.")).toBeVisible();
  expect(fake.alerts).toContainEqual({ symbol: "AAPL", above: null, below: null, move: 4.5, unusual: false });
  await panel.getByLabel("At or above (USD)").fill("200");
  await panel.getByLabel("Or a move in a day (%)").fill("");
  await panel.getByRole("button", { name: "Save alert" }).click();
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  await page.setViewportSize({ width: 320, height: 720 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

  await panel.getByRole("button", { name: "Remove alert for MSFT" }).click();
  await expect(panel.getByRole("listitem")).toHaveText(["AAPL at or above $200.00Remove"]);
  await expect(panel.getByLabel("Ticker")).toBeFocused();
});

test("keeps price levels working before the percent column exists", async ({ page }) => {
  const fake = await fakeSupabase(page, { aal: "aal2", noMoveColumn: true, alerts: [{ symbol: "MSFT", above: null, below: 400 }] });
  await open(page);
  await signIn(page);
  await openView(page, "Alerts");

  const panel = page.getByRole("region", { name: "Price alerts" });
  await expect(panel.getByRole("listitem")).toHaveText(["MSFT at or below $400.00Remove"]);
  await panel.getByLabel("Ticker").selectOption("MSFT");
  await expect(panel.getByLabel("Or a move in a day (%)")).toHaveCount(0);
  await panel.getByLabel("At or above (USD)").fill("500");
  await panel.getByRole("button", { name: "Save alert" }).click();
  await expect(panel.getByText("Alert saved for MSFT.")).toBeVisible();
  expect(fake.alerts).toEqual([{ symbol: "MSFT", above: 500, below: 400 }]);
});

test("switches on unusual-move alerts for one ticker and for the whole watchlist", async ({ page }) => {
  const fake = await fakeSupabase(page, { aal: "aal2", alerts: [{ symbol: "MSFT", above: null, below: 400 }] });
  await open(page);
  await signIn(page);
  await page.getByRole("button", { name: "Watch AAPL" }).click();
  await page.getByRole("button", { name: "Watch MSFT" }).click();
  await openView(page, "Alerts");

  const panel = page.getByRole("region", { name: "Price alerts" });
  const box = panel.getByLabel("Or a move far bigger than usual");
  await panel.getByLabel("Ticker").selectOption("AAPL");
  await expect(box).not.toBeChecked();
  await box.check();
  await panel.getByRole("button", { name: "Save alert" }).click();
  await expect(panel.getByText("Alert saved for AAPL.")).toBeVisible();
  expect(fake.alerts).toContainEqual({ symbol: "AAPL", above: null, below: null, move: null, unusual: true });
  await expect(panel.getByRole("listitem").first()).toContainText("AAPL a move far bigger than usual");

  // Unticked with nothing else set is not an alert.
  await box.uncheck();
  await panel.getByRole("button", { name: "Save alert" }).click();
  await expect(panel.getByText("Enter a price or a percent above 0, or tick the unusual-move box.")).toBeVisible();

  await panel.getByLabel("Ticker").selectOption("MSFT");
  await expect(box).not.toBeChecked();
  await panel.getByRole("button", { name: "Alert on unusual moves for my whole watchlist" }).click();
  await expect(panel.getByText("Unusual-move alerts are on for your watchlist.")).toBeVisible();
  // The level set before is kept, and the open form shows the new tick, so saving keeps it.
  expect(fake.alerts?.find((row) => row.symbol === "MSFT")).toEqual(
    { symbol: "MSFT", above: null, below: 400, unusual: true });
  await expect(box).toBeChecked();
  await expect(panel.getByRole("listitem")).toHaveText([
    "AAPL a move far bigger than usualRemove",
    "MSFT at or below $400.00 or a move far bigger than usualRemove",
  ]);
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  await page.setViewportSize({ width: 320, height: 720 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

  await panel.getByRole("button", { name: "Remove alert for MSFT" }).click();
  await expect(box).not.toBeChecked();
});

test("keeps percent alerts working before the unusual-move column exists", async ({ page }) => {
  const fake = await fakeSupabase(page, { aal: "aal2", noUnusualColumn: true, alerts: [{ symbol: "MSFT", above: null, below: 400 }] });
  await open(page);
  await signIn(page);
  await page.getByRole("button", { name: "Watch AAPL" }).click();
  await openView(page, "Alerts");

  const panel = page.getByRole("region", { name: "Price alerts" });
  await panel.getByLabel("Ticker").selectOption("AAPL");
  await expect(panel.getByLabel("Or a move far bigger than usual")).toHaveCount(0);
  await expect(panel.getByRole("button", { name: "Alert on unusual moves for my whole watchlist" })).toHaveCount(0);
  await panel.getByLabel("Or a move in a day (%)").fill("3");
  await panel.getByRole("button", { name: "Save alert" }).click();
  await expect(panel.getByText("Alert saved for AAPL.")).toBeVisible();
  expect(fake.alerts).toContainEqual({ symbol: "AAPL", above: null, below: null, move: 3 });
});

test("sets quiet hours and a daily alert limit", async ({ page }) => {
  const fake = await fakeSupabase(page, {
    aal: "aal2", alerts: [], limits: { quiet_start: null, quiet_end: null, daily_limit: null },
  });
  await open(page);
  await signIn(page);
  await openView(page, "Alerts");

  const note = page.getByRole("status").filter({ hasText: /quiet|limit|number/i });
  await page.getByLabel("Quiet from (Eastern)").fill("12:00");
  await page.getByRole("button", { name: "Save limits" }).click();
  await expect(note).toHaveText("Enter two different quiet times, or leave both empty.");
  await page.getByLabel("Quiet until (Eastern)").fill("13:00");
  await page.getByLabel("Most alerts a day").fill("5");
  await page.getByRole("button", { name: "Save limits" }).click();
  await expect(note).toHaveText("Alert limits saved.");
  expect(fake.limits).toEqual({ quiet_start: "12:00", quiet_end: "13:00", daily_limit: 5 });
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
});

test("sets and clears the sector alert", async ({ page }) => {
  const fake = await fakeSupabase(page, {
    aal: "aal2", alerts: [], limits: { quiet_start: null, quiet_end: null, daily_limit: 5, sector_move: null },
  });
  await open(page);
  await signIn(page);
  await openView(page, "Alerts");

  const box = page.getByLabel("Sector move (percent)");
  const save = page.getByRole("button", { name: "Save sector alert" });
  const note = page.getByRole("status").filter({ hasText: /sector|percent/i });
  await expect(box).toHaveValue("");
  for (const bad of ["0", "-2", "51", "two", "2%", "Infinity"]) {
    await box.fill(bad);
    await save.click();
    await expect(note).toHaveText("Enter a percent above 0, up to 50, or leave it empty.");
  }
  expect(fake.limits?.sector_move).toBeNull();
  await box.fill(" 2.5 ");
  await save.click();
  await expect(note).toHaveText("Sector alert saved.");
  // The other limits are left alone.
  expect(fake.limits).toEqual({ quiet_start: null, quiet_end: null, daily_limit: 5, sector_move: 2.5 });
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  await page.setViewportSize({ width: 320, height: 720 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await box.fill("");
  await save.click();
  await expect(note).toHaveText("Sector alerts are off.");
  expect(fake.limits?.sector_move).toBeNull();
});

test("keeps the other alert limits when the sector alert cannot be read", async ({ page }) => {
  // The settings as they are before this migration: no sector column.
  await fakeSupabase(page, {
    aal: "aal2", alerts: [], limits: { quiet_start: null, quiet_end: null, daily_limit: 5 },
  });
  await open(page);
  await signIn(page);
  await openView(page, "Alerts");

  await expect(page.getByText("Sector alerts are unavailable right now.")).toBeVisible();
  await expect(page.getByLabel("Most alerts a day")).toHaveValue("5");
  await expect(page.getByLabel("Sector move (percent)")).toHaveCount(0);
});

test("ranks the moves over the stored sessions", async ({ page }) => {
  const stored = (symbol: string, from: number) => ({
    symbol, session_date: "2026-12-11", today: [], week: [from, from], week_days: [5, 1],
  });
  const history = [stored("AAPL", 152.2), stored("MSFT", 821)];
  await fakeSupabase(page, { aal: "aal2", data: { snapshot, reference, days: [], history } });
  await open(page);
  await signIn(page);
  await openView(page, "Week movers");
  await expect(page.getByText("over the last 5 stored sessions", { exact: false })).toBeVisible();
  await expect(page.getByRole("table", { name: "Biggest gains" }).getByRole("row", { name: /AAPL/ }))
    .toContainText("$152.20$190.25+25.00%");
  await expect(page.getByRole("table", { name: "Biggest falls" }).getByRole("row", { name: /MSFT/ }))
    .toContainText("-50.00%");
  expect(await seriousAccessibilityProblems(page)).toEqual([]);

  await page.setViewportSize({ width: 320, height: 720 });
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("ranks the moves over one and three months, restated for splits", async ({ page }) => {
  const stored = (session_date: string, closes: Record<string, number>) =>
    ({ session_date, cutoff: `${session_date}T21:00:00Z`, closes });
  const closes = [stored("2026-09-14", { AAPL: 95.125, MSFT: 300 }), stored("2026-11-11", { AAPL: 152.2, MSFT: 2000 })];
  const splits = {
    fetched_at: "2026-12-11T09:00:00Z", rows: [{ symbol: "MSFT", ex_date: "2026-12-01", old_rate: 1, new_rate: 4 }],
  };
  await fakeSupabase(page, { aal: "aal2", data: { snapshot, reference, days: [], closes, splits } });
  await open(page);
  await signIn(page);
  await openView(page, "Month movers");
  const gains = page.getByRole("table", { name: "Biggest gains" });
  const falls = page.getByRole("table", { name: "Biggest falls" });
  await expect(page.getByText("since Wed, Nov 11, 2026", { exact: false })).toBeVisible();
  await expect(gains.getByRole("row", { name: /AAPL/ })).toContainText("$152.20$190.25+25.00%");
  // 2000 before a 4-for-1 split is 500 in today's shares; unadjusted it would read -79.48%.
  await expect(falls.getByRole("row", { name: /MSFT/ })).toContainText(/\$500\.00\$410\.50.*-17\.90%/);
  expect(await seriousAccessibilityProblems(page)).toEqual([]);

  await openView(page, "Three-month movers");
  await expect(page.getByText("since Mon, Sep 14, 2026", { exact: false })).toBeVisible();
  await expect(gains.getByRole("row", { name: /AAPL/ })).toContainText("$95.13$190.25+100.00%");
  await page.setViewportSize({ width: 320, height: 720 });
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("says when a month of prices is not stored yet", async ({ page }) => {
  const closes = [{ session_date: "2026-12-09", cutoff: "2026-12-09T21:00:00Z", closes: { AAPL: 150 } }];
  const splits = { fetched_at: "2026-12-11T09:00:00Z", rows: [] };
  await fakeSupabase(page, { aal: "aal2", data: { snapshot, reference, days: [], closes, splits } });
  await open(page);
  await signIn(page);
  await openView(page, "Month movers");
  await expect(page.getByText("Not enough stored days yet", { exact: false })).toContainText("stored days start Wed, Dec 9, 2026");
  await expect(page.getByRole("table", { name: "Biggest gains" })).toHaveCount(0);
});

test("ranks no month movers without split data, and retries the stored prices", async ({ page }) => {
  // No closes in the fake, so the first load of them fails.
  const data: Fake["data"] = { snapshot, reference, days: [] };
  await fakeSupabase(page, { aal: "aal2", data });
  await open(page);
  await signIn(page);
  await openView(page, "Month movers");
  await expect(page.getByText("Stored daily prices are unavailable right now.")).toBeVisible();
  data.closes = [{ session_date: "2026-11-11", cutoff: "2026-11-11T21:00:00Z", closes: { AAPL: 150 } }];
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("so these moves can’t be checked", { exact: false })).toBeVisible();
  await expect(page.getByRole("table", { name: "Biggest gains" })).toHaveCount(0);
});

test("lists each starter screen's matches under its rule", async ({ page }) => {
  // Made-up stocks: symbol, name, price now, first price today, market cap, P/E.
  const made = [
    ["DEMOA", "Demo Alpha", 104, 100, 320e9, 12], ["DEMOB", "Demo Beta", 48.5, 50, 410e9, 31],
    ["DEMOC", "Demo Gamma", 25.4, 25, 8e9, 9.5], ["DEMOD", "Demo Delta", 70, 75, 250e9, 22],
    ["DEMOE", "Demo Epsilon", 20.9, 20, 75e9, 14], ["DEMOF", "Demo Zeta", 39.9, 40, 4e9, 20],
  ] as const;
  const baselines = [{ screen: "movers", session_date: "2026-12-11", cutoff: "2026-12-11T14:35:00Z",
    rows: made.map(([symbol, , , close]) => ({ symbol, close })) }];
  await fakeSupabase(page, { aal: "aal2", data: {
    snapshot: { ...snapshot, symbol_count: made.length, fresh: made.length, missing: 0,
      rows: made.map(([symbol, , close]) => ({ symbol, close, bar_end: "2026-12-11T16:00:00Z" })) },
    reference: made.map(([symbol, name]) => ({ symbol, name, sector: "Technology" })),
    days: [], baselines,
    fundamentals: made.map(([symbol, , , , market_cap, pe_ratio], index) =>
      ({ symbol, market_cap, pe_ratio, dividend_yield: [2.4, 0, 7.1, null, 6, 0.5][index],
        fetched_at: "2026-12-10T22:00:00Z" })),
  } });
  await open(page);
  await signIn(page);
  await openView(page, "Starter screens");
  const symbols = page.getByRole("rowheader");
  await expect(symbols).toHaveText(["DEMOE", "DEMOA", "DEMOC"]);
  await expect(page.getByText("P/E from 0.01 to 15, and up today.", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Big companies down today" }).click();
  await expect(symbols).toHaveText(["DEMOD", "DEMOB"]);
  await page.getByRole("button", { name: "Dividend payers" }).click();
  await expect(symbols).toHaveText(["DEMOC", "DEMOE", "DEMOA", "DEMOF"]);
  await expect(page.getByRole("row", { name: /DEMOC/ })).toContainText("7.1%High, may not last");
  await expect(page.getByRole("row", { name: /DEMOE/ })).toContainText("High, may not last");
  await expect(page.getByRole("row", { name: /DEMOA/ })).not.toContainText("may not last");
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  await page.setViewportSize({ width: 320, height: 720 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("lists 20-day average crossings only once 20 sessions are stored", async ({ page }) => {
  // Made-up prices: AAPL ended the previous session under a flat $100 average, then rose past it.
  const dates = ["11-12", "11-13", "11-16", "11-17", "11-18", "11-19", "11-20", "11-23", "11-24", "11-25",
    "11-27", "11-30", "12-01", "12-02", "12-03", "12-04", "12-07", "12-08", "12-09", "12-10"];
  const closes = dates.map((date, index) => ({ session_date: `2026-${date}`, cutoff: `2026-${date}T21:00:00Z`,
    closes: { AAPL: index === 19 ? 90 : 100, MSFT: index === 19 ? 490 : 500 } }));
  const fake = await fakeSupabase(page, { aal: "aal2", data: { snapshot, reference, days: [], closes: closes.slice(1) } });
  await open(page);
  await signIn(page);
  await page.getByRole("button", { name: "20-day average" }).click();
  await expect(page.getByText("Stored now: 19.", { exact: false })).toBeVisible();
  await expect(page.getByRole("table")).toHaveCount(0);

  fake.data = { ...fake.data, closes };
  await page.reload();
  await page.getByRole("button", { name: "20-day average" }).click();
  await expect(page.getByRole("table", { name: "Crossed above (1)" }).getByRole("row", { name: /AAPL/ }))
    .toContainText("$99.50$190.25");
  await expect(page.getByText("No stock crossed below its 20-day average.")).toBeVisible();
  expect(await seriousAccessibilityProblems(page)).toEqual([]);

  await page.setViewportSize({ width: 320, height: 720 });
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("retries the crossing list when the stored prices cannot be read", async ({ page }) => {
  const fake = await fakeSupabase(page, { aal: "aal2", data: { snapshot, reference, days: [] } });
  await open(page);
  await signIn(page);
  await page.getByRole("button", { name: "20-day average" }).click();
  await expect(page.getByText("Stored daily prices are unavailable right now.")).toBeVisible();
  fake.data.closes = [];
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Stored now: 0.", { exact: false })).toBeVisible();
});

test("lists stocks moving against their sector", async ({ page }) => {
  const stock = (symbol: string, close: number) => ({ ...snapshot.rows[0], symbol, close });
  const names = ["AAA", "BBB", "CCC", "DDD"];
  const data = {
    snapshot: { ...snapshot, symbol_count: 4, fresh: 4, missing: 0,
      rows: [stock("AAA", 103), stock("BBB", 98), stock("CCC", 98), stock("DDD", 99)] },
    reference: names.map((symbol) => ({ symbol, name: symbol, sector: "Testing" })),
    days: [],
    baselines: [{ screen: "close", session_date: "2026-12-10", cutoff: "2026-12-10T20:55:00Z",
      rows: names.map((symbol) => ({ symbol, close: 100, bar_end: "2026-12-10T20:55:00Z" })) }],
  };
  await fakeSupabase(page, { aal: "aal2", data });
  await open(page);
  await signIn(page);
  await openView(page, "Today");
  await page.getByLabel("List").selectOption("against-sector");
  await expect(page.getByRole("table", { name: "Up while the sector is down (1)" }).getByRole("row", { name: /AAA/ }))
    .toContainText("+3.00%-1.50%$103.00");
  await expect(page.getByText("No stock is down while the sector is up.")).toBeVisible();
  expect(await seriousAccessibilityProblems(page)).toEqual([]);

  await page.setViewportSize({ width: 320, height: 720 });
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("shows a big board that says when its prices are old", async ({ page }) => {
  const fake = await fakeSupabase(page, { data: { snapshot, reference, days: [], baselines: [
    { screen: "close", session_date: "2026-12-10", cutoff: "2026-12-10T21:00:00Z",
      rows: [{ symbol: "AAPL", close: 200, bar_end: "2026-12-10T21:00:00Z" },
        { symbol: "MSFT", close: 400, bar_end: "2026-12-10T21:00:00Z" }] },
  ] } });
  await open(page);
  await signIn(page);
  await page.getByLabel("6-digit code from your authenticator app").fill("123456");
  await page.getByRole("button", { name: "Verify" }).click();

  await page.getByRole("button", { name: "Big board" }).click();
  const board = page.getByRole("dialog", { name: "S&P 500" });
  await expect(board).toContainText("Live session: snapshots every 5 minutes.");
  await expect(board).toContainText("-4.87%");
  // MSFT's last bar is old, so its price stays off the board.
  await expect(board).not.toContainText("MSFT");
  await expect(board).not.toContainText("Not current prices.");
  expect(await seriousAccessibilityProblems(page)).toEqual([]);

  fake.storeDown = true;
  await page.clock.fastForward("01:00");
  await expect(board.getByRole("alert")).toHaveText("Not current prices. The last reload failed.");
  await page.clock.fastForward("12:00");
  await expect(board).toContainText("Data is stale.");

  await page.getByRole("button", { name: "Close big board" }).click();
  await expect(board).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Big board" })).toBeFocused();
});

test("plots one dot per stock, opens it, and comes back", async ({ page }) => {
  const fetched_at = "2026-12-11T13:00:00Z";
  const fundamentals = [
    { symbol: "AAPL", market_cap: 3e12, pe_ratio: 30, fetched_at },
    { symbol: "MSFT", market_cap: 2e12, pe_ratio: null, fetched_at },
  ];
  await fakeSupabase(page, { aal: "aal2", data: { snapshot, reference, days: [], fundamentals } });
  await open(page);
  await signIn(page);
  await openView(page, "Scatter plot");
  // No close to compare with, so the change axis says so instead of leaving every stock out.
  await expect(page.getByText("Change since last close is unavailable right now.")).toBeVisible();

  await page.getByRole("combobox", { name: "Up" }).selectOption("Price");
  await expect(page.getByText("1 of 3 stocks plotted. 2 left out for a missing number.")).toBeVisible();
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  await page.setViewportSize({ width: 320, height: 720 });
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

  await page.locator(".scatter circle").click();
  await expect(page.locator(".scatter")).toHaveCount(0);
  await page.getByRole("button", { name: "Back to the list" }).click();
  await expect(page.getByRole("combobox", { name: "Up" })).toHaveValue("price");
  await expect(page.getByRole("button", { name: "Open", exact: true })).toBeFocused();

  await page.getByRole("combobox", { name: "Open a stock" }).selectOption("MSFT");
  await page.getByRole("button", { name: "Open", exact: true }).press("Enter");
  await expect(page.getByRole("heading", { name: /MSFT/ })).toBeVisible();
});

test("says whether a P/E is high or low for its sector, and never calls a loss cheap", async ({ page }) => {
  const symbols = ["AAPL", "MSFT", "NVDA", "ZZZZ", "YYYY"];
  const pes = [10, 20, 30, -4, null];
  await fakeSupabase(page, { aal: "aal2", data: {
    snapshot: { ...snapshot, symbol_count: 5, rows: symbols.map((symbol) => ({ ...snapshot.rows[0], symbol })) },
    reference: symbols.map((symbol) => ({ ...reference[0], symbol })),
    days: [],
    fundamentals: symbols.map((symbol, index) =>
      ({ symbol, market_cap: 1_000_000_000, pe_ratio: pes[index], fetched_at: "2026-12-10T22:00:00Z" })),
  } });
  await open(page);
  await signIn(page);
  await expect(page.getByRole("columnheader", { name: "P/E vs peers" })).toBeVisible();
  for (const [symbol, words] of [["AAPL", "50% below"], ["MSFT", "At the middle"], ["NVDA", "50% above"],
    ["ZZZZ", "No profit"], ["YYYY", "No P/E"]]) {
    await expect(page.getByRole("row", { name: new RegExp(symbol) })).toContainText(words);
  }
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
});

test("narrows to a company size in one press, and clears on a second", async ({ page }) => {
  await openSample(page);
  const bands = page.getByRole("group", { name: "Company size by market cap" });
  const giant = bands.getByRole("button", { name: "Giant ($200B+)" });
  await giant.click();
  await expect(giant).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("Filters (1)")).toBeVisible();
  await bands.getByRole("button", { name: "Large ($50B–$200B)" }).click();
  await expect(giant).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByText("Filters (2)")).toBeVisible();
  await expect(page.locator("#stock-min_market_cap")).toHaveValue("50B");
  await expect(page.locator("#stock-max_market_cap")).toHaveValue("200B");
  await bands.getByRole("button", { name: "Large ($50B–$200B)" }).click();
  await expect(page.locator("#stock-min_market_cap")).toHaveValue("");
  await expect(page.locator("#stock-max_market_cap")).toHaveValue("");
});

test("explains every data column of the screen without taking sorting away", async ({ page }) => {
  await openSample(page);
  const headers = page.locator("thead th");
  await expect(headers.first()).toBeVisible();
  await page.getByText("About the columns", { exact: true }).press("Enter");
  const terms = page.locator(".about-columns dt");
  // The watchlist buttons' column needs no explanation.
  await expect(terms).toHaveCount(await headers.count() - 1);
  for (const name of await terms.allTextContents()) await expect(headers.filter({ hasText: name })).not.toHaveCount(0);
  expect(await seriousAccessibilityProblems(page)).toEqual([]);

  await page.setViewportSize({ width: 320, height: 720 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await openView(page, "Today\u2019s movers");
  await expect(terms.filter({ hasText: "Change (%)" })).toHaveCount(1);
});

test("keeps research answers per stock in the browser", async ({ page }) => {
  await fakeSupabase(page, { aal: "aal2" });
  await open(page);
  await signIn(page);
  await page.getByRole("button", { name: "MSFT", exact: true }).click();
  const risk = page.getByRole("textbox", { name: "What could go wrong?" });
  await risk.pressSequentially("Made up risk");
  await expect(risk).toHaveValue("Made up risk");
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  await page.setViewportSize({ width: 320, height: 720 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.getByRole("button", { name: "Back to the list" }).click();
  await page.getByRole("button", { name: "AAPL", exact: true }).click();
  await expect(risk).toHaveValue("");
  await page.getByRole("button", { name: "Back to the list" }).click();
  await page.getByRole("button", { name: "MSFT", exact: true }).click();
  await expect(risk).toHaveValue("Made up risk");
});

test("asks about a journal entry 30 days later", async ({ page }) => {
  await fakeSupabase(page, { aal: "aal2" });
  await open(page);
  await signIn(page);
  await page.getByRole("button", { name: "MSFT", exact: true }).click();
  await page.getByRole("radio", { name: "I like it" }).check();
  await page.getByRole("textbox", { name: "Why?" }).fill("Made up reason");
  await page.getByRole("button", { name: "Save to journal" }).click();
  await expect(page.getByText("Saved. You will be asked on")).toBeVisible();
  await openView(page, "Journal");
  await expect(page.getByText("Made up reason")).toBeVisible();
  await expect(page.getByRole("button", { name: /Save answer/ })).toHaveCount(0);

  // Age the entry instead of the clock, which would also expire the sign-in.
  await page.evaluate(() => {
    const key = "stock-vision:journal:v1";
    const [entry] = JSON.parse(localStorage.getItem(key)!) as { day: string }[];
    localStorage.setItem(key, JSON.stringify([{ ...entry, day: "2026-11-01" }]));
    window.dispatchEvent(new StorageEvent("storage", { key }));
  });
  await expect(page.getByRole("button", { name: "Journal (1 due)" })).toBeVisible();
  await page.getByRole("textbox", { name: /Do you still think so about MSFT/ }).fill("Made up answer");
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  await page.setViewportSize({ width: 320, height: 720 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.getByRole("button", { name: "Save answer about MSFT" }).click();
  await expect(page.getByRole("heading", { name: "Decision journal" })).toBeFocused();
  await expect(page.getByText(/Your answer on .*: Made up answer/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Journal", exact: true })).toBeVisible();
});

const JOURNAL_STORE = "stock-vision:journal:v1";
const oldEntry = { symbol: "MSFT", day: "2026-11-01", liked: true, why: "Made up reason", price: 100 };

async function openJournal(page: Page, stored: string) {
  await fakeSupabase(page, { aal: "aal2" });
  await page.addInitScript(([key, text]) => {
    if (localStorage.getItem(key) === null) localStorage.setItem(key, text);
  }, [JOURNAL_STORE, stored]);
  await open(page);
  await signIn(page);
}

const journalStored = (page: Page) =>
  page.evaluate((key) => JSON.parse(localStorage.getItem(key)!) as { why: string; answer?: string }[], JOURNAL_STORE);

test("a journal entry is saved once, only with words, and never carries to another stock", async ({ page }) => {
  await openJournal(page, "[]");
  await page.getByRole("button", { name: "MSFT", exact: true }).click();
  const why = page.getByRole("textbox", { name: "Why?" });
  const save = page.getByRole("button", { name: "Save to journal" });
  await why.fill("Words without a choice");
  await expect(save).toBeDisabled();
  await page.getByRole("radio", { name: "I don't like it" }).check();
  await why.fill("  \n ");
  await expect(save).toBeDisabled();

  // A half-written entry survives the price reload, and stays with its own stock.
  await why.fill("Half written");
  await page.clock.runFor(61_000);
  await expect(why).toHaveValue("Half written");
  await page.getByRole("button", { name: "Back to the list" }).click();
  await page.getByRole("button", { name: "AAPL", exact: true }).click();
  await expect(why).toHaveValue("");
  await expect(page.getByRole("radio", { name: "I don't like it" })).not.toBeChecked();

  await page.getByRole("radio", { name: "I like it" }).check();
  await why.fill("<img src=x onerror=alert(1)> first");
  await save.dblclick();
  await page.getByRole("radio", { name: "I like it" }).check();
  await why.fill(`Second ${"unbroken".repeat(70)}`);
  await save.press("Enter");
  const stored = await journalStored(page);
  expect(stored).toHaveLength(1);
  expect(stored[0].why).toMatch(/^Second unbroken/);

  await openView(page, "Journal");
  await page.setViewportSize({ width: 320, height: 720 });
  await expect(page.locator(".journal-text")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

for (const [name, stored] of [
  ["text that is not JSON", "{oops"],
  ["a list saved as something else", '{"symbol":"MSFT"}'],
  ["dates that do not exist", JSON.stringify([{ ...oldEntry, day: "2026-13-45" }, { ...oldEntry, day: "2026-02-30" }])],
]) {
  test(`a damaged journal (${name}) leaves the page working`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await openJournal(page, stored);
    await openView(page, "Journal");
    await expect(page.getByText("No entries yet.")).toBeVisible();
    expect(errors).toEqual([]);
  });
}

test("asks about a stock that has left the list, and says when the browser won't keep the answer", async ({ page }) => {
  await openJournal(page, JSON.stringify([{ ...oldEntry, symbol: "GONE" }]));
  // Signed in first: the sign-in saves to storage too.
  await openView(page, "Journal (1 due)");
  await page.evaluate(() => {
    Storage.prototype.setItem = () => { throw new Error("full"); };
  });
  await expect(page.getByRole("heading", { name: /^GONE · Liked/ })).toBeVisible();
  await expect(page.getByText("No price now.")).toBeVisible();
  await page.getByRole("textbox", { name: /about GONE/ }).fill("Gone now");
  await page.getByRole("button", { name: "Save answer about GONE" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "wouldn't save your journal" })).toBeVisible();
  await expect(page.getByText(/Your answer on .*: Gone now/)).toBeVisible();
});

test("keeps words the browser refused, and returns to the entry a stock was opened from", async ({ page }) => {
  await openJournal(page, JSON.stringify([oldEntry, { ...oldEntry, day: "2026-12-10" }]));
  await openView(page, "Journal (1 due)");
  const later = page.locator('[data-entry="MSFT|2026-12-10"]').getByRole("button", { name: "MSFT" });
  await later.click();
  await page.getByRole("button", { name: "Back to the list" }).click();
  await expect(later).toBeFocused();

  await later.click();
  await page.evaluate(() => {
    Storage.prototype.setItem = () => { throw new Error("full"); };
  });
  await page.getByRole("radio", { name: "I like it" }).check();
  await page.getByRole("textbox", { name: "Why?" }).fill("Refused words");
  await page.getByRole("button", { name: "Save to journal" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Copy what you wrote" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Why?" })).toHaveValue("Refused words");
});

test("reads, answers and backs up the journal while prices cannot load", async ({ page }) => {
  await fakeSupabase(page, { aal: "aal2", storeDown: true });
  await page.addInitScript(([key, text]) => localStorage.setItem(key, text), [JOURNAL_STORE, JSON.stringify([oldEntry])]);
  await open(page);
  await signIn(page);
  await expect(page.getByText("Private data is unavailable")).toBeVisible();
  await expect(page.getByText("No price now.")).toBeVisible();
  await page.getByRole("textbox", { name: /about MSFT/ }).fill("Answered offline");
  await page.getByRole("button", { name: "Save answer about MSFT" }).click();
  expect((await journalStored(page))[0].answer).toBe("Answered offline");
  await page.getByText("Backup", { exact: true }).click();
  await page.getByRole("button", { name: "Save backup file" }).click();
  await expect(page.getByText(/1 journal entry\./)).toBeVisible();
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
});

test("keeps a half-typed answer when another tab answers first", async ({ page }) => {
  await openJournal(page, JSON.stringify([oldEntry]));
  await openView(page, "Journal (1 due)");
  await page.getByRole("textbox", { name: /about MSFT/ }).fill("Half typed");
  await page.evaluate(([key, text]) => {
    localStorage.setItem(key, text);
    window.dispatchEvent(new StorageEvent("storage", { key }));
  }, [JOURNAL_STORE, JSON.stringify([{ ...oldEntry, answer: "First answer", answered: "2026-12-11" }])]);
  await expect(page.getByText("Not saved, because this was answered first. Your words: Half typed")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Decision journal" })).toBeFocused();
  // Still there after looking at another view.
  await openView(page, "All stocks");
  await openView(page, "Journal");
  await expect(page.getByText("Your words: Half typed")).toBeVisible();
});

test("never writes over an answer this tab has not seen yet, and keeps focus after saving", async ({ page }) => {
  await openJournal(page, JSON.stringify([oldEntry]));
  await openView(page, "Journal (1 due)");
  await page.getByRole("textbox", { name: /about MSFT/ }).fill("Second answer");
  // Written without the storage event, as when another tab's has not arrived yet.
  await page.evaluate(([key, text]) => localStorage.setItem(key, text), [JOURNAL_STORE,
    JSON.stringify([{ ...oldEntry, answer: "First answer", answered: "2026-12-11" }])]);
  await page.getByRole("button", { name: "Save answer about MSFT" }).click();
  await expect(page.getByText("Your words: Second answer")).toBeVisible();
  expect((await journalStored(page))[0].answer).toBe("First answer");

  await page.getByRole("button", { name: "MSFT" }).click();
  await page.getByRole("radio", { name: "I like it" }).check();
  await page.getByRole("textbox", { name: "Why?" }).fill("Again");
  await page.getByRole("button", { name: "Save to journal" }).press("Enter");
  await expect(page.getByRole("status").filter({ hasText: "Saved. You will be asked on" })).toBeFocused();
});

test("a second tab's answer and a restored file reach the open journal at once", async ({ page, context }) => {
  await openJournal(page, JSON.stringify([oldEntry]));
  await openView(page, "Journal (1 due)");
  await page.getByRole("textbox", { name: /about MSFT/ }).fill("Typed here, not saved");
  const other = await context.newPage();
  await other.route("**/*", (route) => route.fulfill({ contentType: "text/html", body: "<p>other tab</p>" }));
  await other.goto(page.url());
  await other.evaluate(([key, entry]) => localStorage.setItem(key, entry), [JOURNAL_STORE,
    JSON.stringify([{ ...oldEntry, answer: "From the other tab", answered: "2026-12-11" }])]);
  await expect(page.getByText(/From the other tab/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Journal", exact: true })).toBeVisible();

  await page.getByText("Backup", { exact: true }).click();
  await page.getByLabel("Restore from a file").setInputFiles({
    name: "backup.json", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ app: "stock-vision-backup", version: 1, data: {
      journal: [{ ...oldEntry, symbol: "AAPL" }],
    } })),
  });
  await expect(page.getByText("Added 1 journal entry.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Journal (1 due)" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: /about AAPL/ })).toHaveValue("");
});

test("guesses the mystery chart and keeps the score in the browser", async ({ page }) => {
  const symbols = ["AAPL", "MSFT", "ZZZZ", "YYYY"];
  const closes = [1, 2, 3].map((day) => ({
    session_date: `2026-12-0${day}`, cutoff: `2026-12-0${day}T21:00:00Z`,
    closes: Object.fromEntries(symbols.map((symbol, index) => [symbol, 100 + day * (index + 1)])),
  }));
  const four = { ...snapshot, symbol_count: 4, fresh: 4, missing: 0,
    rows: symbols.map((symbol) => ({ ...snapshot.rows[0], symbol })) };
  await fakeSupabase(page, {
    aal: "aal2",
    data: { snapshot: four, reference: symbols.map((symbol) => ({ symbol, name: `${symbol} Co`, sector: "Energy" })), days: [], closes },
  });
  await open(page);
  await signIn(page);
  await openView(page, "Mystery chart");
  await expect(page.getByRole("heading", { name: "Which stock is this?" })).toBeVisible();
  await page.getByRole("button", { name: "Show its sector" }).click();
  await expect(page.getByText("Sector: Energy")).toBeVisible();

  const choices = page.locator(".mystery-choices button");
  await expect(choices).toHaveCount(4);
  await choices.first().press("Enter");
  await expect(choices.first()).toBeFocused();
  await choices.nth(1).click({ force: true });
  await expect(page.getByText(/of 1 right/)).toBeVisible();
  await page.setViewportSize({ width: 320, height: 720 });
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

  await page.getByRole("button", { name: "Next chart" }).click();
  await expect(page.getByRole("heading", { name: "Which stock is this?" })).toBeFocused();
  await openView(page, "Calm or jumpy");
  await openView(page, "Mystery chart");
  await expect(page.getByText(/of 1 right/)).toBeVisible();
});

test("shows the stock of the day as its own view", async ({ page }) => {
  await fakeSupabase(page, { aal: "aal2" });
  await open(page);
  await signIn(page);
  await openSection(page, "Stock of the day");
  const view = page.getByRole("button", { name: "Stock of the day" });
  await view.press("Enter");
  await expect(page.getByText("It is not a recommendation.")).toBeVisible();
  await expect(page.locator(".stock-page h3")).toBeVisible();
  await expect(page.getByRole("heading", { name: "News" })).toBeVisible();
  await expect(view).toBeFocused();
  await expect(page.getByRole("button", { name: "Back to the list" })).toHaveCount(0);
  await page.setViewportSize({ width: 320, height: 720 });
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("saves a backup file and restores it without removing what is saved", async ({ page }) => {
  await fakeSupabase(page, { aal: "aal2" });
  await open(page);
  await signIn(page);
  await page.getByRole("button", { name: "Watch MSFT" }).click();
  await page.getByText("Backup", { exact: true }).click();
  const [download] = await Promise.all([
    page.waitForEvent("download"), page.getByRole("button", { name: "Save backup file" }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^stock-vision-backup-\d{4}-\d{2}-\d{2}\.json$/);
  const saved = await readFile(await download.path());

  await page.getByRole("button", { name: "Remove MSFT from watchlist" }).click();
  await page.getByRole("button", { name: "Watch AAPL" }).click();
  const input = page.getByLabel("Restore from a file");
  await input.setInputFiles({ name: "backup.json", mimeType: "application/json", buffer: saved });
  await expect(page.getByText("Added 1 stock.")).toBeVisible();
  await openSection(page, "My watchlist");
  await expect(page.getByRole("button", { name: "My watchlist (2)" })).toBeVisible();

  await input.setInputFiles({ name: "other.json", mimeType: "application/json", buffer: Buffer.from("{}") });
  await expect(page.getByText("That file isn't a Stock Vision backup. Nothing was changed.")).toBeVisible();
  await expect(page.getByRole("button", { name: "My watchlist (2)" })).toBeVisible();
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
});

test("shows how each watchlist group is doing next to the S&P 500", async ({ page }) => {
  const fake = await openSample(page, 0);
  const close = "2026-12-10T20:55:00Z";
  // The group table compares only closes that carry their bar's time.
  fake.data.baselines = [{ screen: "close", session_date: "2026-12-10", cutoff: close,
    rows: baselineRows(sampleStocks(0), 0.002).map((row) => ({ ...row, bar_end: close })) }];
  await page.evaluate(() => {
    localStorage.setItem("stock-vision:watchlist:v1", '["DEMOA","DEMOD","DEMOE","DEMOF"]');
    localStorage.setItem("stock-vision:watchlist-groups:v1",
      '{"DEMOA":"Core","DEMOD":"Core","DEMOE":"Dividend payers"}');
  });
  await page.reload();
  await openView(page, "My watchlist (4)");
  const table = page.getByRole("table", { name: /^How your groups are doing/ });
  await expect(table.getByRole("row")).toHaveText([
    "GroupMoveStocks compared", "Core+2.38%2 of 2", "Dividend payers-0.20%1 of 1", "No group-1.19%1 of 1", "S&P 500+1.32%6",
  ]);
  await page.setViewportSize({ width: 320, height: 720 });
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.setViewportSize({ width: 1000, height: 900 });
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  // The longest, widest group name still fits a narrow phone.
  const wide = "W".repeat(30);
  await page.getByRole("combobox", { name: "Group for DEMOE" }).fill(wide);
  await page.getByRole("combobox", { name: "Group for DEMOE" }).press("Enter");
  await expect(table.getByRole("rowheader", { name: wide })).toBeVisible();
  await page.setViewportSize({ width: 320, height: 720 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("lists a removed stock with its change since removal until it is watched again", async ({ page }) => {
  await fakeSupabase(page, { aal: "aal2" });
  await open(page);
  await signIn(page);
  await page.getByRole("button", { name: "Watch MSFT" }).click();
  await page.getByRole("button", { name: "Remove MSFT from watchlist" }).click();
  await openView(page, "Removed");
  const row = page.getByRole("table", { name: "Removed stocks" }).getByRole("row", { name: /MSFT/ });
  await expect(row).toContainText("0.00%");
  expect(await seriousAccessibilityProblems(page)).toEqual([]);

  await openView(page, "All stocks");
  await page.getByRole("button", { name: "Watch MSFT" }).click();
  await openView(page, "Removed");
  await expect(page.getByText("Nothing here yet.")).toBeVisible();
});

const DROPPED = "stock-vision:watchlist-dropped:v1";
const removedTable = (page: Page) => page.getByRole("table", { name: "Removed stocks" });
const removedRow = (page: Page, symbol: string) => removedTable(page).getByRole("row", { name: new RegExp(symbol) });
const showRemoved = (page: Page) => openView(page, "Removed");
const saveRemoved = (page: Page, value: string) =>
  page.addInitScript(([key, text]) => localStorage.setItem(key, text), [DROPPED, value]);

async function watchAndRemove(page: Page, symbol: string) {
  await page.getByRole("button", { name: `Watch ${symbol}` }).click();
  await page.getByRole("button", { name: `Remove ${symbol} from watchlist` }).click();
}

test("follows a removed stock's price through a rise, a lost price and a dropped listing", async ({ page }) => {
  const fake = await fakeSupabase(page, { aal: "aal2" });
  await open(page);
  await signIn(page);
  await watchAndRemove(page, "MSFT");
  await watchAndRemove(page, "ZZZZ");
  await showRemoved(page);
  await expect(removedRow(page, "ZZZZ").getByRole("cell")).toContainText(["2026", "—", "—", "—"]);

  const priced = (close: number | null, minute: string) => ({ ...snapshot, cutoff: `2026-12-11T16:${minute}:00Z`,
    published_at: `2026-12-11T16:${minute}:40Z`,
    rows: snapshot.rows.map((row) => row.symbol === "MSFT" ? { ...row, close, bar_end: close && row.bar_end }
      : row.symbol === "ZZZZ" ? { ...row, close: 3, bar_end: `2026-12-11T16:${minute}:00Z` } : row) });
  fake.data.snapshot = priced(451.55, "05");
  await page.clock.fastForward(61_000);
  await expect(removedRow(page, "MSFT")).toContainText("+10.00%");
  // No price at removal stays unknown, even once there is one.
  await expect(removedRow(page, "ZZZZ").getByRole("cell")).toContainText(["2026", "—", "$3.00", "—"]);

  // A hair under the old price prints as no change, not as a red loss.
  fake.data.snapshot = priced(410.4999, "10");
  await page.clock.fastForward(61_000);
  await expect(removedRow(page, "MSFT")).toContainText("0.00%");
  await expect(removedRow(page, "MSFT").locator(".loss, .gain")).toHaveCount(0);

  fake.data.snapshot = priced(null, "15");
  await page.clock.fastForward(61_000);
  await expect(removedRow(page, "MSFT").getByRole("cell")).toContainText(["2026", "$410.50", "—", "—"]);

  fake.data.snapshot = { ...snapshot, cutoff: "2026-12-11T16:20:00Z", published_at: "2026-12-11T16:20:40Z",
    rows: snapshot.rows.filter((row) => row.symbol !== "MSFT") };
  await page.clock.fastForward(61_000);
  await expect(removedRow(page, "MSFT").getByRole("cell")).toContainText(["2026", "$410.50", "—", "—"]);
});

test("shows the page and the list when the saved removals are damaged", async ({ page }) => {
  await fakeSupabase(page, { aal: "aal2" });
  await saveRemoved(page, "{not json");
  const errors: Error[] = [];
  page.on("pageerror", (error) => errors.push(error));
  await open(page);
  await signIn(page);
  await showRemoved(page);
  await expect(page.getByText("Nothing here yet.")).toBeVisible();

  // Valid JSON with entries that must not reach the date or number formatting.
  await page.evaluate((key) => {
    localStorage.setItem(key, JSON.stringify({
      AAPL: { day: "2026-99-99", price: 1 }, MSFT: { day: "2026-12-01", price: 400 }, BAD: null,
    }));
    window.dispatchEvent(new StorageEvent("storage", { key }));
  }, DROPPED);
  await expect(removedRow(page, "MSFT")).toContainText("+2.63%");
  await expect(removedTable(page).getByRole("row")).toHaveCount(2);
  expect(errors).toEqual([]);
});

test("still removes the stock and says so when the browser will not save", async ({ page }) => {
  await fakeSupabase(page, { aal: "aal2" });
  await page.addInitScript((key) => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name: string, value: string) {
      if (name === key) throw new DOMException("full", "QuotaExceededError");
      write.call(this, name, value);
    };
  }, DROPPED);
  await open(page);
  await signIn(page);
  await watchAndRemove(page, "MSFT");
  await expect(page.getByRole("button", { name: "Watch MSFT" })).toBeVisible();
  await expect(page.getByRole("alert").filter({ hasText: "wouldn't save your watchlist" })).toBeVisible();
});

test("keeps the removed list in step with another tab, a paste and a restore", async ({ page, context }) => {
  await fakeSupabase(page, { aal: "aal2" });
  await open(page);
  await signIn(page);
  await showRemoved(page);
  await expect(page.getByText("Nothing here yet.")).toBeVisible();

  const other = await context.newPage();
  await fakeSupabase(other, { aal: "aal2" });
  await other.goto("/");
  await signIn(other);
  await watchAndRemove(other, "MSFT");
  await watchAndRemove(other, "AAPL");
  await expect(removedRow(page, "MSFT")).toBeVisible();
  // Newest removal first.
  await expect(removedTable(page).locator("tbody th")).toHaveText(["AAPL", "MSFT"]);

  await openSection(other, "My watchlist");
  await other.getByText("Paste tickers").click();
  await other.getByRole("textbox", { name: /tickers/i }).fill("msft");
  await other.getByRole("button", { name: /^Add/ }).click();
  await expect(removedRow(page, "MSFT")).toHaveCount(0);

  await page.getByText("Backup", { exact: true }).click();
  await page.getByLabel("Restore from a file").setInputFiles({
    name: "backup.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({
      app: "stock-vision-backup", version: 1, data: { dropped: { ZZZZ: { day: "2026-01-02", price: 2 } } },
    })),
  });
  await expect(removedTable(page).locator("tbody th")).toHaveText(["AAPL", "ZZZZ"]);
});

test("fits the removed list on a narrow phone in both themes", async ({ page }) => {
  await fakeSupabase(page, { aal: "aal2" });
  await saveRemoved(page, JSON.stringify({
    AAPL: { day: "2026-09-30", price: 1 }, MSFT: { day: "2026-09-30", price: 900000 },
  }));
  await page.setViewportSize({ width: 320, height: 720 });
  await open(page);
  await signIn(page);
  await showRemoved(page);
  await expect(removedRow(page, "AAPL")).toContainText("+18,925.00%");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  await page.evaluate(() => { document.documentElement.dataset.theme = "light"; });
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
});

test("takes an up or down pick and scores it from the stored closes", async ({ page }) => {
  const closes = [["2026-12-04", 100], ["2026-12-07", 102]].map(([date, price]) => ({
    session_date: date, cutoff: `${date}T21:00:00Z`, closes: { AAPL: price },
  }));
  await page.addInitScript(() => localStorage.setItem("stock-vision:guesses:v1",
    JSON.stringify({ "AAPL 2026-12-07": { up: true } })));
  await fakeSupabase(page, { aal: "aal2", data: { snapshot, reference, days: [], closes } });
  await open(page);
  await signIn(page);
  await openView(page, "Up or down");
  await expect(page.getByText("Right 1 of 1 (100%).")).toBeVisible();
  await expect(page.getByRole("table", { name: /Results/ })).toContainText("+2.00%");

  const ticker = page.getByRole("combobox", { name: "Ticker" });
  await ticker.fill("nope");
  await page.getByRole("button", { name: "Down", exact: true }).press("Enter");
  await expect(page.getByText("Type a ticker from the list first.")).toBeVisible();
  await ticker.fill("msft");
  await page.getByRole("button", { name: "Down", exact: true }).press("Enter");
  await expect(page.getByRole("table", { name: /Waiting/ })).toContainText("MSFT");
  await expect(ticker).toBeFocused();
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  await page.setViewportSize({ width: 320, height: 720 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.getByRole("button", { name: /Remove MSFT/ }).press("Enter");
  await expect(page.getByRole("table", { name: /Waiting/ })).toHaveCount(0);
  await expect(ticker).toBeFocused();
});

const GUESS_STORE = "stock-vision:guesses:v1";
const storedGuesses = (page: Page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "{}"), GUESS_STORE);

async function openGuesses(page: Page, data = { snapshot, reference, days: [], closes: [] as unknown[] }, time?: string) {
  const fake = await fakeSupabase(page, { aal: "aal2", data });
  await open(page, time);
  await signIn(page);
  await openView(page, "Up or down");
  await expect(page.getByRole("heading", { name: "Up or down?" })).toBeVisible();
  return fake;
}

test("locks an up or down pick when the market opens under an old page", async ({ page }) => {
  // Friday, one minute before the open.
  await openGuesses(page, undefined, "2026-12-11T14:29:00Z");
  const ticker = page.getByRole("combobox", { name: "Ticker" });
  await ticker.fill("AAPL");
  await ticker.press("Enter");
  await expect(ticker).toHaveValue("AAPL");
  await page.getByRole("button", { name: "Up", exact: true }).click();
  // The clock passes the open without the page redrawing first.
  await page.clock.setSystemTime("2026-12-11T14:30:01Z");
  await page.getByRole("button", { name: /Remove AAPL/ }).click();
  await expect(page.getByText("The market has opened, so the AAPL pick is locked.")).toBeVisible();
  await ticker.fill("AAPL");
  await page.getByRole("button", { name: "Down", exact: true }).click();
  expect(await storedGuesses(page)).toEqual({ "AAPL 2026-12-11": { up: true }, "AAPL 2026-12-14": { up: false } });
  // The page redraws every 30 seconds, and the button goes.
  await page.clock.fastForward("00:31");
  await expect(page.getByRole("button", { name: /Remove AAPL Fri/ })).toHaveCount(0);
});

test("keeps picks through damaged storage, a blocked save and another tab", async ({ page }) => {
  await page.addInitScript((key) => {
    if (!sessionStorage.getItem("seeded")) localStorage.setItem(key, "{not json");
    sessionStorage.setItem("seeded", "1");
  }, GUESS_STORE);
  await openGuesses(page);
  await expect(page.getByText("No picks scored yet.")).toBeVisible();
  const ticker = page.getByRole("combobox", { name: "Ticker" });
  await ticker.fill("  aapl ");
  await page.getByRole("button", { name: "Up", exact: true }).click();
  expect(await storedGuesses(page)).toEqual({ "AAPL 2026-12-14": { up: true } });
  // Another tab adds a pick and an impossible date: the good one shows, the bad one never breaks the page.
  await page.evaluate((key) => {
    localStorage.setItem(key, JSON.stringify({ "MSFT 2026-12-14": { up: false }, "MSFT 2026-02-31": { up: true } }));
    window.dispatchEvent(new StorageEvent("storage", { key }));
  }, GUESS_STORE);
  await expect(page.getByRole("table", { name: /Waiting/ }).getByRole("row")).toHaveCount(2);
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("full", "QuotaExceededError");
    };
  });
  await ticker.fill("AAPL");
  await page.getByRole("button", { name: "Down", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "wouldn't save your picks" })).toBeVisible();
  await expect(page.getByRole("table", { name: /Waiting/ })).toContainText("AAPL");
});

test("offers to remove a finished pick only after the closes were read without it", async ({ page }) => {
  await page.addInitScript((key) => localStorage.setItem(key, JSON.stringify({ "AAPL 2026-12-10": { up: true } })), GUESS_STORE);
  const fake = await fakeSupabase(page, { aal: "aal2" });
  let broken = true;
  await page.route("**/rest/v1/private_daily_closes*", (route) =>
    broken ? route.fulfill({ status: 500, json: {} }) : route.fulfill({ json: [] }));
  await open(page);
  await signIn(page);
  await openView(page, "Up or down");
  await expect(page.getByText("Closing prices are unavailable right now.")).toBeVisible();
  await expect(page.getByRole("button", { name: /Remove AAPL/ })).toHaveCount(0);
  broken = false;
  await openView(page, "All stocks");
  await openView(page, "Up or down");
  await expect(page.getByText("No closing price stored")).toBeVisible();
  await page.getByRole("button", { name: /Remove AAPL/ }).click();
  expect(await storedGuesses(page)).toEqual({});
  expect(fake.calls.length).toBeGreaterThan(0);
});

test("keeps warnings and reminders in sight with Details closed, down to a narrow phone", async ({ page }) => {
  const fake = await fakeSupabase(page, { aal: "aal2" });
  await page.addInitScript(([key, text]) => localStorage.setItem(key, text), [JOURNAL_STORE, JSON.stringify([oldEntry])]);
  await open(page, "2026-12-11T16:40:00Z");
  await signIn(page);

  const details = page.locator(".source-details");
  await page.getByText("Details", { exact: true }).click();
  await expect(details).not.toHaveAttribute("open");
  await expect(page.getByRole("alert")).toContainText("Data is stale.");
  // Reminders wait in another section, so its button says so.
  await expect(page.getByRole("button", { name: "My stocks (1 due)" })).toBeVisible();

  fake.storeDown = true;
  await page.getByRole("button", { name: "Reload stocks" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Private data is unavailable right now" })).toBeVisible();
  await expect(details).not.toHaveAttribute("open");

  // The keyboard moves through both menu rows and keeps its place.
  const section = page.getByRole("button", { name: "My stocks (1 due)" });
  await section.press("Enter");
  await expect(section).toBeFocused();
  await expect(section).toHaveAttribute("aria-current", "true");
  await page.getByRole("button", { name: "Journal (1 due)" }).press("Enter");
  await expect(page.getByRole("button", { name: "Journal (1 due)" })).toHaveAttribute("aria-pressed", "true");

  await page.getByText("Details", { exact: true }).press("Enter");
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    expect(await seriousAccessibilityProblems(page)).toEqual([]);
  }
});

test("marks a stock when the second price source disagreed today", async ({ page }) => {
  const doubts = [
    { symbol: "AAPL", bar_start: "2026-12-11T15:30:00Z" },
    { symbol: "MSFT", bar_start: "2026-12-10T15:30:00Z" }, // Yesterday's answer says nothing about today.
  ];
  await fakeSupabase(page, { aal: "aal2", data: { snapshot, reference, days: [], doubts } });
  await open(page);
  await signIn(page);

  const table = page.getByRole("table");
  await expect(table.getByRole("row", { name: /AAPL/ })).toContainText("(second source differs)");
  await expect(table.getByRole("row", { name: /MSFT/ })).not.toContainText("second source differs");
  await expect(page.getByText(/only a few stocks are checked at a time/i)).toBeVisible();
});

const sessions = ["2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"];
const dailyCloses = sessions.map((session_date, day) => ({
  session_date, cutoff: `${session_date}T21:00:00Z`, closes: { AAPL: 180 + day },
}));

async function openStock(page: Page, symbol = "AAPL") {
  await open(page);
  await signIn(page);
  await enterCode(page);
  await page.getByRole("table").getByRole("button", { name: symbol, exact: true }).click();
  return page.getByRole("region", { name: "Daily history" });
}

test("marks the days with a note or an alert on a stock's daily chart", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("stock-vision:journal:v1", JSON.stringify([
      { symbol: "AAPL", day: "2026-11-02", liked: true, why: "Old reason", price: 150 },
      { symbol: "AAPL", day: "2026-12-09", liked: false, why: `${"long".repeat(60)} <b>`, price: 181 },
      { symbol: "MSFT", day: "2026-12-09", liked: true, why: "Another stock", price: 400 },
    ]));
    localStorage.setItem("stock-vision:watchlist-notes:v1", JSON.stringify({ AAPL: "Watch the report" }));
    // A Saturday after the last charted session still lands on it.
    localStorage.setItem("stock-vision:watchlist-note-days:v1",
      JSON.stringify({ AAPL: { day: "2026-12-12", note: "Watch the report" } }));
  });
  const alertLog = [
    { subject: "AAPL", side: "above", level: 181, day: "2026-12-09" },
    { subject: "AAPL", side: "move", level: 1, day: "2026-12-09" },
    { subject: "Information Technology", side: "down", level: null, day: "2026-12-10" },
    { subject: "MSFT", side: "below", level: 1, day: "2026-12-10" },
  ];
  await fakeSupabase(page, { data: { snapshot, reference, days: [], closes: dailyCloses, alertLog } });
  const chart = await openStock(page);

  await expect(chart.getByRole("img", { name: /^AAPL price over 4 stored sessions/ })).toBeVisible();
  await expect(chart).toContainText("4 sessions, Tue, Dec 8, 2026 to Fri, Dec 11, 2026.");
  const list = chart.getByRole("list", { name: "Notes and alerts for AAPL" }).getByRole("listitem");
  await expect(list).toHaveCount(6);
  await expect(list.nth(0)).toContainText("Sat, Dec 12, 2026: Watchlist note: Watch the report");
  await expect(list.nth(1)).toContainText("Alert: the Information Technology sector fell past your sector percent.");
  await expect(list.filter({ hasText: "Alert: the price was $181.00 or higher." })).toHaveCount(1);
  await expect(list.filter({ hasText: "Alert: the price moved 1% or more in a day." })).toHaveCount(1);
  await expect(list.filter({ hasText: "You disliked it: longlong" })).toContainText("<b>");
  await expect(list.nth(5)).toContainText("You liked it: Old reason (before the chart starts)");
  await expect(chart).not.toContainText("Another stock");
  // One sign for each kind on each charted day: notes on the 9th and 11th, alerts on the 9th and 10th.
  await expect(chart.locator(".mark.note")).toHaveCount(2);
  await expect(chart.locator(".mark.alert")).toHaveCount(2);
  const plot = (await chart.locator("svg").boundingBox())!;
  const last = (await chart.locator(".mark.note").first().boundingBox())!;
  expect(Math.abs(last.x + last.width / 2 - (plot.x + plot.width))).toBeLessThan(6);

  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  await page.setViewportSize({ width: 320, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("a note saved on the watchlist shows on that stock's chart", async ({ page }) => {
  await fakeSupabase(page, { data: { snapshot, reference, days: [], closes: dailyCloses, alertLog: [] } });
  const chart = await openStock(page);
  await expect(chart).toContainText("No dated notes or alerts for this stock yet.");
  await page.getByRole("button", { name: "Back to the list" }).click();
  await page.getByRole("button", { name: "Watch AAPL" }).click();
  await openView(page, "My watchlist (1)");
  const note = page.getByRole("textbox", { name: "Note for AAPL" });
  await note.fill("Fresh thought");
  await note.press("Enter");
  await page.getByRole("table").getByRole("button", { name: "AAPL", exact: true }).click();
  // Dated on the viewer's own calendar (Tokyo here, already Saturday), and drawn on Friday.
  await expect(chart.getByRole("listitem")).toHaveText(/Sat, Dec 12, 2026: Watchlist note: Fresh thought$/);
  await expect(chart.locator(".mark.note")).toHaveCount(1);
});

test("without the alert log the chart still shows, and a failed read says so", async ({ page }) => {
  const fake = await fakeSupabase(page, { data: { snapshot, reference, days: [], closes: dailyCloses } });
  const chart = await openStock(page);
  await expect(chart.getByRole("img")).toBeVisible();
  await expect(chart).toContainText("No dated notes or alerts for this stock yet.");
  await expect(chart.getByRole("alert")).toHaveCount(0);

  fake.data.alertLog = "broken";
  await page.getByRole("button", { name: "Back to the list" }).click();
  await page.getByRole("table").getByRole("button", { name: "AAPL", exact: true }).click();
  await expect(chart.getByRole("alert")).toHaveText("Alert marks are unavailable right now.");
  await expect(chart.getByRole("img")).toBeVisible();
});

test("says so when there are too few or no daily prices, and still lists the marks", async ({ page }) => {
  const alertLog = [{ subject: "AAPL", side: "above", level: 181, day: "2026-12-09" }];
  const fake = await fakeSupabase(page, { data: { snapshot, reference, days: [], closes: dailyCloses.slice(0, 1), alertLog } });
  const chart = await openStock(page);
  await expect(chart).toContainText("Not enough daily prices to draw a line yet.");
  await expect(chart.getByRole("listitem")).toHaveText(/Alert: the price was \$181\.00 or higher\.$/);

  fake.data.closes = undefined;
  await page.getByRole("button", { name: "Back to the list" }).click();
  await page.getByRole("table").getByRole("button", { name: "AAPL", exact: true }).click();
  await expect(chart).toContainText("Daily prices are unavailable right now.");
  await expect(chart.getByRole("listitem")).toHaveCount(1);
});

const EMAIL_BOX = "Show this watchlist first in my morning email";

async function openEmailBox(page: Page, email: Fake["email"]) {
  const fake = await fakeSupabase(page, { aal: "aal2", email });
  await open(page);
  await signIn(page);
  await page.getByRole("button", { name: "Watch AAPL" }).click();
  await openSection(page, "My watchlist");
  await openView(page, "My watchlist (1)");
  return fake;
}

const writes = (fake: Fake) => fake.calls.filter((call) => call.endsWith("/private_email_watchlist"));

test("sends the watchlist for the morning email only while the box is ticked", async ({ page }) => {
  const fake = await openEmailBox(page, null);
  const box = page.getByRole("checkbox", { name: EMAIL_BOX });
  await expect(box).not.toBeChecked();
  expect(writes(fake)).toEqual([]);

  await box.check();
  await expect.poll(() => fake.email?.symbols).toEqual(["AAPL"]);
  await expect(box).toBeChecked();

  // A stock watched from another view reaches the list too, also after a reload.
  await openSection(page, "Market");
  await page.getByRole("button", { name: "Watch MSFT" }).click();
  await expect.poll(() => fake.email?.symbols).toEqual(["AAPL", "MSFT"]);
  fake.email!.symbols = [];
  await page.reload();
  await expect.poll(() => fake.email?.symbols).toEqual(["AAPL", "MSFT"]);

  await openSection(page, "My watchlist");
  await openView(page, "My watchlist (2)");
  await box.uncheck();
  await expect.poll(() => fake.email).toBeNull();
  await expect(box).not.toBeChecked();
  const sent = writes(fake).length;
  await page.getByRole("button", { name: "Remove MSFT from watchlist" }).click();
  await expect(page.getByRole("button", { name: "My watchlist (1)" })).toBeVisible();
  expect(writes(fake)).toHaveLength(sent);
});

test("leaves another device's email watchlist alone once it has taken over", async ({ page }) => {
  const fake = await openEmailBox(page, null);
  const box = page.getByRole("checkbox", { name: EMAIL_BOX });
  await box.check();
  await expect.poll(() => fake.email?.symbols).toEqual(["AAPL"]);

  fake.email = { device: "another-device", symbols: ["MSFT"] };
  await openSection(page, "Market");
  await page.getByRole("button", { name: "Watch MSFT" }).click();
  // Said from any view, not only from the watchlist.
  await expect(page.getByRole("alert")).toHaveText("This device no longer supplies the morning email's watchlist.");
  expect(fake.email).toEqual({ device: "another-device", symbols: ["MSFT"] });
  await openSection(page, "My watchlist");
  await openView(page, "My watchlist (2)");
  await expect(box).not.toBeChecked();
});

test("keeps the email box off when the store can't take the list", async ({ page }) => {
  // No migration yet: the view does not exist.
  await openEmailBox(page, undefined);
  const box = page.getByRole("checkbox", { name: EMAIL_BOX });
  await box.click();
  await expect(page.getByRole("alert")).toHaveText("The watchlist wasn't added to the morning email. Try again.");
  await expect(box).not.toBeChecked();
});

test("says when a ticked watchlist couldn't be updated or removed, and retries", async ({ page }) => {
  const fake = await openEmailBox(page, null);
  const box = page.getByRole("checkbox", { name: EMAIL_BOX });
  await box.check();
  await expect.poll(() => fake.email?.symbols).toEqual(["AAPL"]);

  fake.storeDown = true;
  await openSection(page, "Market");
  await page.getByRole("button", { name: "Watch MSFT" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "older watchlist" })).toBeVisible();
  await openSection(page, "My watchlist");
  await openView(page, "My watchlist (2)");
  await box.click();
  await expect(page.getByRole("alert").filter({ hasText: "wasn't removed" })).toBeVisible();
  await expect(box).toBeChecked();

  fake.storeDown = false;
  await page.getByRole("button", { name: "Remove MSFT from watchlist" }).click();
  await expect.poll(() => fake.email?.symbols).toEqual(["AAPL"]);
  await expect(page.getByRole("alert").filter({ hasText: "older watchlist" })).toHaveCount(0);
});

const funds = (as_of: string, more: object = {}) => ({
  rows: [["SPY", 101, 100], ["QQQ", 198, 200], ["DIA", 300, 300]].map(([symbol, price, previous]) =>
    ({ symbol, price, previous, day: "2026-12-11", as_of, ...more })),
});

test("shows the index funds above every view, and ages them", async ({ page }) => {
  const fake = await fakeSupabase(page, { data: { snapshot, reference, days: [], indexes: funds("2026-12-11T15:44:00+00:00") } });
  await open(page);
  await signIn(page);
  await enterCode(page);
  const strip = page.getByRole("region", { name: "Index funds" });
  await expect(strip.getByRole("listitem")).toHaveText([
    "S&P 500 SPY $101.00 ▲ +1.00%", "Nasdaq-100 QQQ $198.00 ▼ -1.00%", "Dow DIA $300.00 0.00%",
  ]);
  await expect(strip).toContainText("against the previous close, as of Fri, Dec 11, 2026 10:44 AM ET.");
  await expect(strip).toContainText("From Alpaca, 15 minutes delayed.");
  await expect(strip).not.toContainText("old");
  // Before the outside funds' migration there is no second row and no note about it.
  await expect(strip.getByRole("list")).toHaveCount(1);
  await expect(strip).not.toContainText("commodity");
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  await openView(page, "Today");
  await expect(strip).toBeVisible();

  await page.setViewportSize({ width: 320, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

  // The store stops answering: the figures stay, age with the clock, and say so.
  fake.storeDown = true;
  await page.clock.fastForward("40:00");
  await expect(strip).toContainText("These are old; newer prices are due.");
  await expect(strip.getByRole("listitem").first()).toContainText("$101.00");
});

test("says when a reload of the index funds cannot be read, and keeps the last ones", async ({ page }) => {
  const fake = await fakeSupabase(page, { data: { snapshot, reference, days: [], indexes: funds("2026-12-11T15:44:00+00:00") } });
  await open(page);
  await signIn(page);
  await enterCode(page);
  const strip = page.getByRole("region", { name: "Index funds" });
  await expect(strip).toBeVisible();
  fake.data.indexes = { rows: "damaged" };
  await page.clock.fastForward("01:01");
  await expect(strip).toContainText("They could not be refreshed just now.");
  await expect(strip.getByRole("listitem")).toHaveCount(3);
});

test("says the index funds are unavailable when the first read is damaged", async ({ page }) => {
  await fakeSupabase(page, { data: { snapshot, reference, days: [], indexes: { rows: [] } } });
  await open(page);
  await signIn(page);
  await enterCode(page);
  await expect(page.getByText("Index funds are unavailable right now.")).toBeVisible();
  await expect(page.getByRole("region", { name: "Index funds" })).toHaveCount(0);
});

test("shows the closing figures as the close", async ({ page }) => {
  await fakeSupabase(page, { data: { snapshot, reference, days: [], indexes: funds("2026-12-11T23:00:00+00:00") } });
  // Friday evening; the fake sign-in ends at midnight UTC.
  await open(page, "2026-12-11T23:30:00Z");
  await signIn(page);
  await enterCode(page);
  const strip = page.getByRole("region", { name: "Index funds" });
  await expect(strip).toContainText("at the close Fri, Dec 11, 2026.");
  await expect(strip).not.toContainText("old");
});

test("shows the rate, oil and gold funds under the index funds, labelled as funds", async ({ page }) => {
  const indexes = funds("2026-12-11T15:44:00+00:00");
  indexes.rows.push(...[["TLT", 90, 90.9], ["USO", 80.8, 80], ["GLD", 250, 250]].map(([symbol, price, previous]) =>
    ({ symbol, price, previous, day: "2026-12-11", as_of: "2026-12-11T15:44:00+00:00" })));
  await fakeSupabase(page, { data: { snapshot, reference, days: [], indexes } });
  await open(page);
  await signIn(page);
  await enterCode(page);
  const strip = page.getByRole("region", { name: "Index funds" });
  const outside = strip.getByRole("list", { name: "Rate, oil and gold funds" });
  await expect(outside.getByRole("listitem")).toHaveText([
    "Treasury bond fund TLT $90.00 ▼ -0.99%", "Oil fund USO $80.80 ▲ +1.00%", "Gold fund GLD $250.00 0.00%",
  ]);
  await expect(strip.getByRole("listitem")).toHaveCount(6);
  await expect(strip).toContainText("shown through funds, not the rate or the commodity price itself");
  await expect(strip).toContainText("falls when long-term interest rates rise");
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  await page.setViewportSize({ width: 320, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("has no strip before its migration", async ({ page }) => {
  const fake = await fakeSupabase(page);
  await open(page);
  await signIn(page);
  await enterCode(page);
  await expect(page.getByRole("table")).toBeVisible();
  await expect.poll(() => fake.calls.includes("GET /rest/v1/private_indexes")).toBe(true);
  await expect(page.getByText(/Index funds/)).toHaveCount(0);
});

test("shows the Fed, inflation and jobs days a month at a time", async ({ page }) => {
  await fakeSupabase(page, { aal: "aal2", data: { snapshot, reference, days: [] } });
  // The viewer is in Tokyo, where it is already January 8; the calendar keeps Eastern days.
  await open(page, "2027-01-07T16:00:00Z");
  await signIn(page);
  await openView(page, "Economic calendar");
  const coming = page.getByRole("region", { name: "Fed, inflation and jobs days" }).getByRole("listitem");
  await expect(coming).toHaveText([
    /Jan 8, 2027: Jobs report, 8:30 AM ET$/, /Jan 13, 2027: Inflation report \(CPI\), 8:30 AM ET$/,
    /Jan 27, 2027: Fed rate decision, 2:00 PM ET$/, /Feb 5, 2027: Jobs report/,
  ]);
  const month = page.getByRole("table", { name: "January 2027" });
  await expect(month.getByRole("cell", { name: "8 Jobs" })).toBeVisible();
  await expect(month.locator('[aria-current="date"]')).toHaveText("7 today");

  const previous = page.getByRole("button", { name: "Previous month" });
  await expect(previous).toHaveAttribute("aria-disabled", "true");
  const next = page.getByRole("button", { name: "Next month" });
  await next.focus();
  for (let step = 0; step < 11; step += 1) await page.keyboard.press("Enter");
  await expect(page.getByRole("table", { name: "December 2027" })).toBeVisible();
  await expect(next).toHaveAttribute("aria-disabled", "true");
  await expect(next).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("table", { name: "December 2027" })).toBeVisible();
  await expect(page.getByText(/The saved Fed, inflation and jobs dates/)).toHaveCount(0);

  await page.setViewportSize({ width: 320, height: 720 });
  for (const theme of ["dark", "light"]) {
    if (theme === "light") await page.getByRole("button", { name: "Light theme" }).click();
    expect(await seriousAccessibilityProblems(page)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    const table = page.getByRole("table", { name: "December 2027" });
    expect(await table.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  }
});

test("says on every view when the saved big days are ending, and draws no month once they have", async ({ page }) => {
  await fakeSupabase(page, { aal: "aal2", data: { snapshot, reference, days: [] } });
  await open(page, "2027-12-13T16:00:00Z");
  await signIn(page);
  await expect(page.getByText(/dates end Fri, Dec 31, 2027/)).toBeVisible();
  await openView(page, "Economic calendar");
  await expect(page.getByText("No more saved dates.")).toBeVisible();

  await page.clock.setSystemTime("2028-01-03T16:00:00Z");
  await page.clock.runFor(61_000);
  await expect(page.getByText(/ran out after Fri, Dec 31, 2027/).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Next month" })).toHaveCount(0);
  await expect(page.getByRole("table", { name: /2027/ })).toHaveCount(0);
});

async function openHistory(page: Page, time?: string) {
  await open(page, time);
  await signIn(page);
  await enterCode(page);
  await openView(page, "Alerts");
  return page.getByRole("region", { name: "Alert history" });
}

// Friday Dec 4, then every session to Friday Dec 11.
const historyCloses = ["2026-12-04", "2026-12-07", ...sessions].map((session_date, day) => ({
  session_date, cutoff: `${session_date}T21:00:00Z`, closes: { AAPL: 100 + day * 10, MSFT: 200 - day * 10 },
}));
const historyLog = [
  { subject: "AAPL", side: "move", level: 2, day: "2026-12-11" },
  { subject: "Information Technology", side: "down", level: null, day: "2026-12-04" },
  { subject: "AAPL", side: "above", level: 100, day: "2026-12-04" },
  { subject: "ZZZZ", side: "below", level: 1, day: "2026-12-04" },
];
const historyData = { snapshot, reference, days: [], closes: historyCloses, alertLog: historyLog, splits: [] };

test("lists every alert that went off with what the stock or sector did next", async ({ page }) => {
  await fakeSupabase(page, { data: historyData });
  // Friday after the close.
  const history = await openHistory(page, "2026-12-11T21:30:00Z");
  const items = history.getByRole("list", { name: "Alerts that went off" }).getByRole("listitem");
  await expect(items).toHaveCount(4);
  await expect(items.nth(0)).toContainText("AAPL · Fri, Dec 11, 2026. Alert: the price moved 2% or more in a day.");
  await expect(items.nth(0)).toContainText("1 session later: not yet");
  await expect(items.nth(0)).toContainText("Latest stored price: not yet");
  // AAPL rose 10% and MSFT fell 5%: the sector's middle is 2.50%.
  await expect(items.nth(1)).toContainText("Alert: the Information Technology sector fell past your sector percent.");
  await expect(items.nth(1)).toContainText("1 session later: ▲ +2.50% to Mon, Dec 7, 2026");
  await expect(items.nth(2)).toContainText("1 session later: ▲ +10.00% to Mon, Dec 7, 2026");
  await expect(items.nth(2)).toContainText("5 sessions later: ▲ +50.00% to Fri, Dec 11, 2026");
  await expect(items.nth(2)).toContainText("Latest stored price: ▲ +50.00% to Fri, Dec 11, 2026");
  await expect(items.nth(3)).toContainText("1 session later: no stored price");
  await expect(history).toContainText("not the price at that moment");
  await expect(history.getByRole("alert")).toHaveCount(0);

  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  await page.setViewportSize({ width: 320, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("a stored split is not shown as a fall after an alert", async ({ page }) => {
  const closes = historyCloses.map((day, index) => ({ ...day, closes: { AAPL: index ? 26 : 100 } }));
  const splits = [{ fetched_at: "2026-12-10T22:00:00Z", rows: [{ symbol: "AAPL", ex_date: "2026-12-07", old_rate: 1, new_rate: 4 }] }];
  await fakeSupabase(page, { data: { ...historyData, closes, splits, alertLog: [historyLog[2]] } });
  const history = await openHistory(page);
  await expect(history.getByRole("listitem")).toContainText("1 session later: ▲ +4.00% to Mon, Dec 7, 2026");
});

test("alert history says when it has nothing, is not set up, or cannot be read", async ({ page }) => {
  const fake = await fakeSupabase(page, { data: { ...historyData, alertLog: [] } });
  const history = await openHistory(page);
  await expect(history).toContainText("No alert has gone off yet.");
  await expect(history.getByRole("list")).toHaveCount(0);

  const reopen = async () => {
    await openView(page, "Backtest");
    await openView(page, "Alerts");
  };
  fake.data.alertLog = undefined;
  await reopen();
  await expect(history).toContainText("Alert history starts once its database update is applied.");
  await expect(history.getByRole("alert")).toHaveCount(0);

  fake.data.alertLog = "broken";
  await reopen();
  await expect(history.getByRole("alert")).toHaveText("Alert history is unavailable right now.");

  // The alerts still list when only the prices cannot be read.
  fake.data.alertLog = historyLog;
  fake.data.closes = undefined;
  await reopen();
  await expect(history.getByRole("listitem")).toHaveCount(4);
  await expect(history.getByRole("alert")).toHaveText("Daily prices are unavailable right now, so no moves are shown.");
  await expect(history).not.toContainText("session later");
});

test("says the alert history may be old when a reload fails", async ({ page }) => {
  const fake = await fakeSupabase(page, { data: { ...historyData } });
  const history = await openHistory(page);
  await expect(history.getByRole("listitem")).toHaveCount(4);
  await expect(history.getByRole("alert")).toHaveCount(0);

  fake.data.alertLog = "broken";
  fake.data.snapshot = { ...snapshot, cutoff: "2026-12-11T16:05:00Z", published_at: "2026-12-11T16:05:40Z" };
  await page.clock.fastForward(61_000);
  await expect(history.getByRole("alert")).toHaveText("Alert history couldn't be updated, so this list may be old.");
  await expect(history.getByRole("listitem")).toHaveCount(4);
});

test("alert history warns when stock splits cannot be checked", async ({ page }) => {
  await fakeSupabase(page, { data: { ...historyData, splits: undefined } });
  const history = await openHistory(page);
  await expect(history.getByRole("alert")).toHaveText("Stock splits couldn't be checked, so a split can look like a big move.");
  await expect(history.getByRole("listitem")).toHaveCount(4);
});

const HOME_KEY = "stock-vision-home";
const savedPicks = (page: Page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "[]"), HOME_KEY);

/** Reloading keeps the tab's sign-in, so the page comes straight back. */
async function reopen(page: Page) {
  await page.reload();
  await expect(page.getByRole("group", { name: "Sections" })).toBeVisible();
}

test("opens on the lists and charts picked, in their order, and downloads only those", async ({ page }) => {
  const fake = await fakeSupabase(page, { aal: "aal2", data: {
    snapshot, reference, days: [], diary: [{ session_date: "2026-12-10", summary: "A quiet day." }],
  } });
  await open(page);
  await signIn(page);
  const all = page.getByRole("button", { name: "All stocks" });
  await expect(all).toHaveAttribute("aria-pressed", "true");

  await openView(page, "My page");
  await expect(page.getByText("Nothing picked yet.", { exact: false })).toBeVisible();
  const asked = (view: string) => fake.calls.filter((call) => call === `GET /rest/v1/${view}`).length;
  // The table's 90-day high and RSI read the saved closes once, whatever is picked.
  await expect.poll(() => asked("private_daily_closes")).toBe(1);
  const unpicked = ["private_close_diary", "private_earnings", "private_hour_baseline", "private_opening_range"];
  for (const view of unpicked) expect(asked(view), view).toBe(0);

  await page.getByRole("checkbox", { name: "Gaps", exact: true }).check();
  await page.getByRole("checkbox", { name: "Close diary" }).check();
  await expect(page.getByText("A quiet day.")).toBeVisible();
  await expect(page.locator(".home-head h3")).toHaveText(["Gaps", "Close diary"]);
  const up = page.getByRole("button", { name: "Move up Close diary" });
  await up.press("Enter");
  await expect(page.locator(".home-head h3")).toHaveText(["Close diary", "Gaps"]);
  await expect(up).toBeFocused();
  await expect(up).toHaveAttribute("aria-disabled", "true");
  await up.press("Enter");
  await expect(page.locator(".home-head h3")).toHaveText(["Close diary", "Gaps"]);
  for (const view of unpicked.slice(1)) expect(asked(view), view).toBe(0);

  await reopen(page);
  await expect(page.getByRole("button", { name: "My page" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".home-head h3")).toHaveText(["Close diary", "Gaps"]);
  // Picked already, so the choices start closed.
  await expect(page.getByRole("checkbox", { name: "Gaps", exact: true })).toBeHidden();
  // Another view is one press away, and coming back keeps the picks.
  await openView(page, "All stocks");
  await expect(page.getByRole("table")).toBeVisible();
  await openView(page, "My page");

  await page.getByText("Choose what’s here").click();
  await page.getByRole("checkbox", { name: "Close diary" }).uncheck();
  await page.getByRole("checkbox", { name: "Gaps", exact: true }).uncheck();
  await reopen(page);
  await expect(all).toHaveAttribute("aria-pressed", "true");
});

test("every choice can be picked together, survives a reload, and fits a phone with nothing to show", async ({ page }) => {
  await fakeSupabase(page, { aal: "aal2" });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await open(page);
  await signIn(page);
  await openView(page, "My page");
  const boxes = page.locator(".home input[type=checkbox]");
  await expect(boxes.first()).toBeVisible();
  const count = await boxes.count();
  for (let at = 0; at < count; at++) await boxes.nth(at).check();
  // A new list whose id cannot be saved would be missing here.
  await reopen(page);
  await expect(page.locator(".home-block")).toHaveCount(count);
  await expect(page.locator(".home").getByText(/^Loading/)).toHaveCount(0);
  const ids = await page.locator("[id]").evaluateAll((all) => all.map(({ id }) => id));
  expect(ids.filter((id, at) => ids.indexOf(id) !== at)).toEqual([]);
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  await page.getByRole("button", { name: "Light theme" }).click();
  await page.setViewportSize({ width: 320, height: 720 });
  await page.getByText("Choose what’s here").click();
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  expect(errors).toEqual([]);
});

test("a stock opened from a picked list comes back to it", async ({ page }) => {
  await page.addInitScript((key) => {
    localStorage.setItem(key, JSON.stringify(["side"]));
    localStorage.setItem("stock-vision:watchlist:v1", JSON.stringify(["AAPL"]));
  }, HOME_KEY);
  await fakeSupabase(page, { aal: "aal2" });
  await open(page);
  await signIn(page);
  const stock = page.locator(".home").getByRole("button", { name: "AAPL", exact: true });
  await stock.click();
  await page.getByRole("button", { name: "Back to the list" }).click();
  await expect(stock).toBeFocused();
});

test("keeps picks it cannot show, warns when they cannot be saved, and follows another tab", async ({ page }) => {
  await page.addInitScript((key) => {
    if (!sessionStorage.getItem("seeded")) localStorage.setItem(key, JSON.stringify(["newer-list"]));
    sessionStorage.setItem("seeded", "yes");
  }, HOME_KEY);
  await fakeSupabase(page, { aal: "aal2" });
  await open(page);
  await signIn(page);
  // Nothing this version can show, so it opens as before.
  await expect(page.getByRole("button", { name: "All stocks" })).toHaveAttribute("aria-pressed", "true");
  await openView(page, "My page");
  await page.getByRole("checkbox", { name: "Gaps", exact: true }).check();
  expect(await savedPicks(page)).toEqual(["newer-list", "gaps"]);

  await page.evaluate((key) => {
    localStorage.setItem(key, JSON.stringify(["diary"]));
    window.dispatchEvent(new StorageEvent("storage", { key }));
  }, HOME_KEY);
  await expect(page.locator(".home-head h3")).toHaveText(["Close diary"]);
  await expect(page.getByRole("checkbox", { name: "Gaps", exact: true })).not.toBeChecked();

  await page.evaluate(() => { Storage.prototype.setItem = () => { throw new Error("full"); }; });
  await page.getByRole("checkbox", { name: "Gaps", exact: true }).check();
  await expect(page.getByRole("alert").filter({ hasText: "wouldn't save your picks" })).toBeVisible();
  await expect(page.locator(".home-head h3")).toHaveText(["Close diary", "Gaps"]);
});

const FILTER_DEVICE = "stock-vision:filter-alerts:v1";
const criteria = (changes: Record<string, unknown> = {}) => ({
  q: "", sector: "", min_price: null, max_price: null, min_market_cap: null, max_market_cap: null,
  min_pe_ratio: null, max_pe_ratio: null, min_dividend_yield: null, max_dividend_yield: null, ...changes,
});
const entry = (name: string, ranges: Record<string, string> = {}, q = "") =>
  ({ name, q, sector: "", ranges, sortBy: "symbol", sortDir: "asc" });

/** Signs in with these filters saved in the browser, and opens "Alerts". */
async function openFilterAlerts(page: Page, saved: unknown[], setup: Partial<Fake> = {}, device?: string) {
  await page.addInitScript(([filters, id, key]) => {
    // Once only, so a reload keeps what the page changed.
    if (localStorage.getItem("seeded")) return;
    localStorage.setItem("seeded", "yes");
    localStorage.setItem("stock-vision:filters:v1", filters!);
    if (id) localStorage.setItem(key!, JSON.stringify(id));
  }, [JSON.stringify(saved), device ?? "", FILTER_DEVICE]);
  const fake = await fakeSupabase(page, { aal: "aal2", alerts: [], filterAlerts: [], ...setup });
  await open(page);
  await signIn(page);
  await openView(page, "Alerts");
  return fake;
}

const filterSection = (page: Page) => page.getByRole("region", { name: "Saved filter alerts" });
const alertBox = (page: Page, name: string) => page.getByRole("checkbox", { name: `Alert me for “${name}”` });

test("switches a saved filter alert on and off, storing only that filter", async ({ page }) => {
  const fake = await openFilterAlerts(page, [
    entry("Cheap", { max_price: "100", min_market_cap: "2B" }, " Co "), entry("Private"),
  ]);
  const box = alertBox(page, "Cheap");
  await expect(box).not.toBeChecked();
  expect(fake.filterAlerts).toEqual([]);

  await box.click();
  await expect(box).toBeChecked();
  await expect(filterSection(page).getByRole("status")).toHaveText("Alert on for Cheap.");
  expect(fake.filterAlerts).toEqual([
    { name: "Cheap", device: expect.any(String), ...criteria({ q: "co", max_price: 100, min_market_cap: 2e9 }) },
  ]);
  await expect(alertBox(page, "Private")).not.toBeChecked();
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  await page.setViewportSize({ width: 320, height: 720 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

  await box.click();
  await expect(box).not.toBeChecked();
  await expect(filterSection(page).getByRole("status")).toHaveText("Alert off for Cheap.");
  expect(fake.filterAlerts).toEqual([]);
});

test("keeps the stored alert in step when its filter is saved again or deleted", async ({ page }) => {
  const fake = await openFilterAlerts(page, [entry("Cheap", { max_price: "100" })], {
    filterAlerts: [{ name: "Cheap", device: "mine", ...criteria({ max_price: 100 }) }],
  }, "mine");
  await expect(alertBox(page, "Cheap")).toBeChecked();

  // The same change the "Saved filters" panel writes, then a reload.
  await page.evaluate((saved) => localStorage.setItem("stock-vision:filters:v1", saved),
    JSON.stringify([entry("Cheap", { max_price: "80" })]));
  await page.reload();
  await expect.poll(() => fake.filterAlerts?.[0]?.max_price).toBe(80);

  await page.evaluate(() => localStorage.setItem("stock-vision:filters:v1", "[]"));
  await page.reload();
  await expect.poll(() => fake.filterAlerts).toEqual([]);
});

test("follows a filter re-saved from the stock table without opening Alerts again", async ({ page }) => {
  const fake = await openFilterAlerts(page, [entry("Cheap", { max_price: "100" })]);
  await alertBox(page, "Cheap").click();
  await expect(alertBox(page, "Cheap")).toBeChecked();
  await openSection(page, "Market");
  await page.getByLabel("Symbol or company").fill("aapl");
  await page.getByText("Saved filters", { exact: true }).click();
  await page.getByLabel("Name", { exact: true }).fill("Cheap");
  await page.getByRole("button", { name: "Save filter" }).click();
  await expect.poll(() => fake.filterAlerts?.[0]?.q).toBe("aapl");
  expect(fake.filterAlerts?.[0]?.max_price).toBeNull();
  // A new name is offered under Alerts without a reload.
  await page.getByLabel("Name", { exact: true }).fill("Second");
  await page.getByRole("button", { name: "Save filter" }).click();
  await openView(page, "Alerts");
  await expect(alertBox(page, "Second")).not.toBeChecked();
  await openSection(page, "Market");
  await page.getByText("Saved filters", { exact: true }).click();
  await page.getByRole("button", { name: "Delete: Cheap" }).click();
  await expect.poll(() => fake.filterAlerts).toEqual([]);
});

test("leaves another browser's filter alerts alone until asked", async ({ page }) => {
  const other = [
    { name: "Cheap", device: "other", ...criteria({ max_price: 50 }) },
    { name: "Theirs", device: "other", ...criteria() },
  ];
  const fake = await openFilterAlerts(page, [entry("Cheap", { max_price: "100" })], { filterAlerts: other });
  await expect(alertBox(page, "Cheap")).toBeChecked();
  await expect(filterSection(page)).toContainText("Another browser’s version is in use.");
  await expect(filterSection(page)).toContainText("“Theirs”, on from another browser");
  expect(fake.filterAlerts).toEqual(other);

  await page.getByRole("button", { name: "Turn off alert for Theirs" }).click();
  await expect(page.getByRole("heading", { name: "Saved filter alerts" })).toBeFocused();
  await expect.poll(() => fake.filterAlerts?.map((row) => row.name)).toEqual(["Cheap"]);
  await alertBox(page, "Cheap").click();
  await expect(alertBox(page, "Cheap")).not.toBeChecked();
  await alertBox(page, "Cheap").click();
  await expect.poll(() => fake.filterAlerts?.[0]?.max_price).toBe(100);
  await expect(filterSection(page)).not.toContainText("Another browser’s version");
});

test("refuses a filter alert for a range the page refuses", async ({ page }) => {
  const fake = await openFilterAlerts(page, [entry("Broken", { min_price: "9", max_price: "1" })]);
  await alertBox(page, "Broken").click({ force: true });
  await expect(filterSection(page)).toContainText("cannot send alerts");
  await expect(alertBox(page, "Broken")).not.toBeChecked();
  expect(fake.filterAlerts).toEqual([]);
});

test("switches off its own alert once the filter is no longer valid", async ({ page }) => {
  const fake = await openFilterAlerts(page, [entry("Broken", { min_price: "abc" })], {
    filterAlerts: [{ name: "Broken", device: "mine", ...criteria({ min_price: 1 }) }],
  }, "mine");
  await expect.poll(() => fake.filterAlerts).toEqual([]);
  await expect(alertBox(page, "Broken")).not.toBeChecked();
});

test("says so when a filter alert cannot be saved", async ({ page }) => {
  const fake = await openFilterAlerts(page, [entry("Cheap")], { filterWritesFail: true });
  await alertBox(page, "Cheap").click();
  await expect(filterSection(page).getByRole("status")).toHaveText("The alert for Cheap wasn't switched on. Try again.");
  await expect(alertBox(page, "Cheap")).not.toBeChecked();
  expect(fake.filterAlerts).toEqual([]);
});

test("says so when a stored alert cannot follow its filter", async ({ page }) => {
  await openFilterAlerts(page, [entry("Cheap", { max_price: "80" })], {
    filterWritesFail: true, filterAlerts: [{ name: "Cheap", device: "mine", ...criteria({ max_price: 100 }) }],
  }, "mine");
  await expect(filterSection(page).getByRole("status")).toContainText("still has an older filter");

  // It also shows outside Alerts, where a filter is edited.
  await openView(page, "Backtest");
  await expect(page.getByRole("alert").filter({ hasText: "Saved filter alerts" })).toContainText("older filter");
});

test("keeps the other alerts when filter alerts have no migration yet", async ({ page }) => {
  await openFilterAlerts(page, [entry("Cheap")], { filterAlerts: undefined });
  await expect(filterSection(page).getByRole("alert")).toHaveText("Saved filter alerts are unavailable right now.");
  await expect(filterSection(page).getByRole("checkbox")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Price alerts" })).toBeVisible();
});

const typicalRows = (symbol: string, days: number) =>
  [0, 0.5, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6, 0.2, 0.2, 0.2, 0.3]
    .map((move, mark) => ({ symbol, mark, days, move }));

async function openTypical(page: Page, typical: NonNullable<Fake["data"]["typical"]> | undefined) {
  await fakeSupabase(page, { data: { snapshot, reference, days: [], typical } });
  await open(page);
  await signIn(page);
  await enterCode(page);
  await page.getByRole("table").getByRole("button", { name: "AAPL", exact: true }).click();
  return page.getByRole("region", { name: "A typical day" });
}

test("a stock's page shows its typical day with the days it rests on", async ({ page }) => {
  // Another stock's rows must not show here.
  const section = await openTypical(page, [...typicalRows("AAPL", 20), ...typicalRows("MSFT", 40)]);
  await expect(section.getByRole("img", { name: "AAPL average day: +0.30% from 9:35 AM to 3:55 PM" })).toBeVisible();
  await expect(section).toContainText("Average of 20 full days");
  await expect(section).toContainText("Strongest stretch 9:35 to 10:00 (+0.50 points), weakest 2:00 to 2:30 (-0.40 points)");
  await expect(section).toContainText("can easily be chance");
  await section.getByText("Figures for each time").click();
  await expect(section.getByRole("row", { name: "3:55 +0.30%" })).toBeVisible();
  await expect(section.getByRole("row")).toHaveCount(15);
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  await page.setViewportSize({ width: 320, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

for (const [name, typical, message] of [
  ["too few days", typicalRows("AAPL", 19), "Not enough days yet: 19 full days stored, and an average needs 20."],
  ["one day", typicalRows("AAPL", 1), "Not enough days yet: 1 full day stored"],
  ["no days", [], "Not enough days yet: 0 full days stored"],
  ["no view", undefined, "The typical day is unavailable right now."],
  ["a failed request", "broken", "The typical day is unavailable right now."],
  ["half an answer", typicalRows("AAPL", 25).slice(0, 7), "The typical day is unavailable right now."],
] as const) {
  test(`the typical day with ${name} says so and draws nothing`, async ({ page }) => {
    const section = await openTypical(page, typical as Parameters<typeof openTypical>[1]);
    await expect(section).toContainText(message);
    await expect(section.getByRole("img")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Back to the list" })).toBeVisible();
  });
}

test("an open stock page retries a failed typical day and takes in new prices", async ({ page }) => {
  const fake = await fakeSupabase(page, { data: { snapshot, reference, days: [], typical: "broken" } });
  await open(page);
  await signIn(page);
  await enterCode(page);
  await page.getByRole("table").getByRole("button", { name: "AAPL", exact: true }).click();
  const section = page.getByRole("region", { name: "A typical day" });
  await expect(section).toContainText("unavailable right now");

  fake.data = { ...fake.data, typical: typicalRows("AAPL", 20), snapshot: { ...snapshot,
    cutoff: "2026-12-11T20:55:00Z", published_at: "2026-12-11T20:55:40Z",
    rows: snapshot.rows.map((row) => row.close === null ? row : { ...row, bar_end: "2026-12-11T20:55:00Z" }) } };
  await page.clock.fastForward("01:01");
  await expect(section).toContainText("Average of 20 full days");
});

test("lists the stocks that have behaved like the open one, or says there is too little history", async ({ page }) => {
  // Made-up prices: MSFT moves exactly with AAPL, and two flat stocks hold the middle.
  const dates = ["2026-12-10"];
  while (dates.length < 41) dates.unshift(previousSession(dates[0])!.date);
  let price = 100;
  const closes = dates.map((session_date, at) => {
    price *= 1 + Math.sin(at * 2.1) * 0.02;
    return { session_date, cutoff: `${session_date}T21:00:00Z`, closes: { AAPL: price, MSFT: price * 2, F1: 10, F2: 10 } };
  });
  const splits = [{ fetched_at: "2026-12-11T12:00:00Z", rows: [] }];
  const fake = await fakeSupabase(page, { data: { snapshot, reference, days: [], closes: closes.slice(-3), splits } });
  await openStock(page);
  const region = page.getByRole("region", { name: "Stocks that behave like AAPL" });
  await expect(region).toContainText("this needs 30 daily moves, and 2 are stored for AAPL.");
  await expect(region.getByRole("table")).toHaveCount(0);

  fake.data.closes = closes;
  await page.reload();
  await page.getByRole("table").getByRole("button", { name: "AAPL", exact: true }).click();
  await expect(region.getByRole("row", { name: /MSFT Microsoft Corp 1\.00 40 of 40 days/ })).toBeVisible();
  await expect(region).toContainText("It is not a forecast.");
  await page.setViewportSize({ width: 320, height: 720 });
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

  // Without a current split list an unadjusted split could look like a likeness, so nothing is ranked.
  for (const [stored, reason] of [
    [[{ fetched_at: "2026-11-01T12:00:00Z", rows: [] }], "The stock split list is out of date"],
    [undefined, "The stock split list isn’t available"],
  ] as const) {
    if (stored) fake.data.splits = [...stored];
    else delete fake.data.splits;
    await page.reload();
    await page.getByRole("table").getByRole("button", { name: "AAPL", exact: true }).click();
    await expect(region).toContainText(reason);
    await expect(region.getByRole("table")).toHaveCount(0);
  }
});

test("shows what followed similar moves with the case count, and says why when it can't", async ({ page }) => {
  // Drops of 3% followed by +1%, +1% and +1%, then another 3% drop on the latest day.
  // The page's clock is mid-session on December 11, so the 10th is the last finished day.
  const dates = ["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-07", "2026-12-08",
    "2026-12-09", "2026-12-10"];
  let close = 100;
  const closes = [0, -3, 1, -3, 1, -3, 1, 0, -3].map((move, day) => {
    close *= 1 + move / 100;
    return { session_date: dates[day], cutoff: `${dates[day]}T21:00:00Z`, closes: { AAPL: close } };
  });
  const splits = [{ fetched_at: "2026-12-10T22:00:00Z", rows: [] }];
  const fake = await fakeSupabase(page, { data: { snapshot, reference, days: [], closes, splits } });
  await openStock(page);
  const section = page.getByRole("region", { name: "After similar moves" });
  await expect(section).toContainText("Last finished day, Thu, Dec 10, 2026: ▼ -3.00%. A similar day fell between 2% and 4.5%.");
  await expect(section).toContainText("Found 3 earlier cases in 7 earlier daily changes");
  const later = section.getByRole("listitem");
  await expect(later.nth(0)).toContainText("1 session later: 3 cases, 3 rose, 0 fell.");
  await expect(later.nth(2)).toContainText("5 sessions later: 1 case, too few to summarize");
  await expect(section).toContainText("not a forecast");
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  await page.setViewportSize({ width: 320, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

  delete fake.data.splits;
  await page.reload();
  await page.getByRole("table").getByRole("button", { name: "AAPL", exact: true }).click();
  await expect(section).toContainText("The stock split list isn’t available");
});

// Sessions before the shown one, oldest first, with AAPL rising a dollar a day up to 189.
const rsiCloses = (count: number, splitOn?: string) => Array.from({ length: count }, (_, index) => {
  const day = new Date(Date.parse("2026-12-11T12:00:00Z") - (count - index) * 86_400_000).toISOString().slice(0, 10);
  const close = 190 - (count - index);
  // Stored as traded: before a 2-for-1 split the price was double.
  return { session_date: day, cutoff: `${day}T21:00:00Z`, closes: { AAPL: splitOn && day < splitOn ? close * 2 : close, MSFT: 400 } };
});
const splitList = (rows: object[], fetched = "2026-12-10T22:00:00Z") => [{ fetched_at: fetched, rows }];

async function openWith(page: Page, data: Partial<Fake["data"]>) {
  const fake = await fakeSupabase(page, { data: { snapshot, reference, days: [], ...data } });
  await open(page);
  await signIn(page);
  await page.getByLabel("6-digit code from your authenticator app").fill("123456");
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page.getByRole("table")).toBeVisible();
  return fake;
}

test("shows RSI in plain words, adjusted for a split, and a dash for an old price", async ({ page }) => {
  await openWith(page, {
    closes: rsiCloses(20, "2026-12-01"),
    splits: splitList([{ symbol: "AAPL", ex_date: "2026-12-01", old_rate: 1, new_rate: 2 }]),
  });
  const table = page.getByRole("table");
  await expect(table.getByRole("columnheader", { name: "RSI (14 days)" })).toBeVisible();
  await expect(table.getByRole("row", { name: /AAPL/ })).toContainText("100 overbought");
  // MSFT's bar is over 5 minutes old.
  await expect(table.getByRole("row", { name: /MSFT/ })).not.toContainText(/overbought|oversold/);
  await expect(page.getByText("Not enough days yet for RSI", { exact: false })).toHaveCount(0);
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
});

test("says when there are not yet enough saved days for RSI", async ({ page }) => {
  await openWith(page, { closes: rsiCloses(3), splits: splitList([]) });
  await expect(page.getByText("it needs 15 days of saved prices, and 4 are saved so far, counting today.", { exact: false })).toBeVisible();
  await expect(page.getByRole("table").getByRole("row", { name: /AAPL/ })).not.toContainText(/overbought|oversold/);
});

for (const [name, data, note] of [
  ["the saved prices cannot be read", { splits: splitList([]) }, "Saved daily prices are unavailable right now"],
  ["no split list is stored", { closes: rsiCloses(20), splits: [] }, "needs a current stock split list"],
  ["the split list is old", { closes: rsiCloses(20), splits: splitList([], "2026-12-01T00:00:00Z") }, "needs a current stock split list"],
] as const) {
  test(`has no RSI column when ${name}`, async ({ page }) => {
    await openWith(page, data);
    await expect(page.getByText(note, { exact: false })).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "RSI (14 days)" })).toHaveCount(0);
  });
}

test("Reload reads the saved closes again even if the older read ends first", async ({ page }) => {
  const fake = await fakeSupabase(page, { aal: "aal2" });
  let reads = 0;
  let releaseCloses = () => {};
  const held = new Promise<void>((resolve) => { releaseCloses = resolve; });
  await page.route("**/rest/v1/private_daily_closes*", async (route) => {
    reads += 1;
    if (reads === 1) await held;
    await route.fulfill({ json: [] });
  });
  await open(page);
  await signIn(page);
  await expect.poll(() => reads).toBe(1);

  let releaseSnapshot = () => {};
  fake.hold = new Promise((resolve) => { releaseSnapshot = resolve; });
  await page.getByRole("button", { name: "Reload stocks" }).click();
  releaseCloses();
  await page.clock.runFor(1000);
  releaseSnapshot();
  await expect.poll(() => reads).toBeGreaterThan(1);
});
