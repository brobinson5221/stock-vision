import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { seriousAccessibilityProblems } from "./axe";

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

test("restores sector filtering after the first stock request fails", async ({ page }) => {
  await page.route(/\/api\/stocks\?/, (route) => route.fulfill({ status: 503 }), { times: 1 });
  await page.goto("/");

  const sector = page.getByRole("combobox", { name: "Sector" });
  await expect(page.getByRole("alert")).toHaveText("Unable to load stocks. Please try reloading.");
  await expect(sector).toBeDisabled();

  await page.getByRole("button", { name: "Reload stocks" }).click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.getByText("Data source: Offline synthetic test universe.")).toBeVisible();
  await expect(sector).toBeEnabled();
  await sector.selectOption("Utilities");
  await expect(page.getByRole("rowheader")).toHaveText("TEST45");
});

test("browses real API pages and recovers from a failed reload", async ({ page }) => {
  await page.goto("/");

  const table = page.getByRole("table");
  const status = page.getByRole("status");
  const previous = page.getByRole("button", { name: "Previous" });
  const next = page.getByRole("button", { name: "Next" });
  const reload = page.getByRole("button", { name: "Reload stocks" });

  await expect(table.getByRole("rowheader", { name: "DEMOA" })).toBeVisible();
  await expect(status).toHaveText("Showing 1–50 of 51 stocks.");
  await expect(previous).toBeDisabled();
  await expect(page.getByText("Data source: Offline synthetic test universe.")).toBeVisible();
  await expect(page.locator("time")).toHaveAttribute("datetime", "2026-11-24T15:00:00Z");
  await expect(page.getByText("Snapshot is stale.", { exact: false })).toBeVisible();
  await expect(page.getByRole("option", { name: "Utilities" })).toHaveCount(1);

  await next.click();
  await expect(status).toHaveText("Showing 51–51 of 51 stocks.");
  await expect(table.getByRole("rowheader")).toHaveText("TEST45");
  await expect(next).toBeDisabled();

  await page.route(/\/api\/stocks\?/, (route) => route.fulfill({ status: 503 }), { times: 1 });
  await reload.click();
  await expect(page.getByRole("alert")).toHaveText("Unable to load stocks. Please try reloading.");

  await reload.click();
  await expect(table.getByRole("rowheader")).toHaveText("TEST45");
  await expect(page.getByRole("alert")).toHaveCount(0);

  await previous.click();
  await expect(status).toHaveText("Showing 1–50 of 51 stocks.");
  await expect(table.getByRole("rowheader", { name: "DEMOA" })).toBeVisible();
  await page.getByRole("combobox", { name: "Sector" }).selectOption("Utilities");
  await expect(table.getByRole("rowheader")).toHaveText("TEST45");
  await expect(status).toHaveText("Showing 1–1 of 1 stock.");
  await expect(page.getByRole("option", { name: "Technology" })).toHaveCount(1);
});

test("combines search and sector filters and resets to the first page", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto("/");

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

test("returns to the previous page when results shrink", async ({ page }) => {
  await page.goto("/");
  const status = page.getByRole("status");
  const previous = page.getByRole("button", { name: "Previous" });
  const next = page.getByRole("button", { name: "Next" });

  await expect(status).toHaveText("Showing 1–50 of 51 stocks.");
  await page.route(/\/api\/stocks\?.*\boffset=50\b/, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...await response.json(), items: [], total: 50 } });
  });
  await next.click();
  // The empty later page loads the last page that has rows, without pressing Previous.
  await expect(status).toHaveText("Showing 1–50 of 51 stocks.");
  await expect(previous).toBeDisabled();
});

test("cancels a pending search when a newer search returns", async ({ page }) => {
  await page.goto("/");
  const search = page.getByRole("searchbox", { name: "Symbol or company" });
  const stale = (url: URL) => url.pathname === "/api/stocks" && url.searchParams.get("q") === "Alpha";
  const responseHeld = Promise.withResolvers<void>();
  const releaseResponse = Promise.withResolvers<void>();
  await page.route(stale, async (route) => {
    const response = await route.fetch();
    responseHeld.resolve();
    await releaseResponse.promise;
    await route.fulfill({ response });
  });

  try {
    await search.fill("Alpha");
    await responseHeld.promise;
    const cancelled = page.waitForEvent("requestfailed", (request) => stale(new URL(request.url())));
    await search.fill("Beta");
    await expect(page.getByRole("rowheader")).toHaveText("DEMOB");
    releaseResponse.resolve();
    expect((await cancelled).failure()?.errorText).toContain("ABORTED");
    await expect(page.getByRole("rowheader")).toHaveText("DEMOB");
  } finally {
    releaseResponse.resolve();
  }
});

test("combines financial ranges with search and sector and shows invalid bounds", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto("/");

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

test("sorts by keyboard, keeps missing values last, and preserves ties between pages", async ({ page }) => {
  await page.goto("/");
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
});

test("watches stocks on the public sample, keeps them in this browser, and filters to them", async ({ page }) => {
  const apiUrls: string[] = [];
  page.on("request", (request) => { if (request.url().includes("/api/")) apiUrls.push(request.url()); });
  await page.goto("/");

  const table = page.getByRole("table");
  await expect(page.getByRole("button", { name: "My watchlist (0)" })).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", { name: "My watchlist (0)" }).click();
  await expect(page.getByText("Your watchlist is empty.")).toBeVisible();
  await expect(table).toHaveCount(0);

  await page.getByRole("button", { name: "All stocks" }).click();
  await page.getByRole("button", { name: "Watch DEMOA" }).click();
  // TEST45 is on the second page of the sample, so the watchlist view has to look past page one.
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Watch TEST45" }).click();
  await expect(page.getByRole("button", { name: "My watchlist (2)" })).toBeVisible();

  await page.getByRole("button", { name: "My watchlist (2)" }).click();
  await expect(table.getByRole("rowheader")).toHaveText(["DEMOA", "TEST45"]);
  await expect(page.getByRole("status").filter({ hasText: "Showing" })).toHaveText("Showing 1–2 of 2 stocks.");
  expect(await page.evaluate(() => localStorage.getItem("stock-vision:watchlist:v1"))).toBe('["DEMOA","TEST45"]');

  await page.getByRole("combobox", { name: "Sector" }).selectOption("Utilities");
  await expect(table.getByRole("rowheader")).toHaveText(["TEST45"]);

  await page.reload();
  await page.getByRole("button", { name: "My watchlist (2)" }).click();
  await expect(table.getByRole("rowheader")).toHaveText(["DEMOA", "TEST45"]);

  await page.getByRole("button", { name: "Remove DEMOA from watchlist" }).click();
  await expect(table.getByRole("rowheader")).toHaveText(["TEST45"]);

  // Watching never sends a ticker to the server: the API only ever sees plain page requests.
  expect(apiUrls.filter((url) => /[?&](q|symbols?)=/.test(url))).toEqual([]);
});

test("has no serious accessibility problems on a wide or a narrow screen", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("table").getByRole("rowheader", { name: "DEMOA" })).toBeVisible();
  expect(await seriousAccessibilityProblems(page)).toEqual([]);

  await page.setViewportSize({ width: 320, height: 720 });
  expect(await seriousAccessibilityProblems(page)).toEqual([]);

  await page.getByRole("combobox", { name: "Sector" }).selectOption("Utilities");
  await expect(page.getByRole("status")).toHaveText("Showing 1–1 of 1 stock.");
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
});

test("mocks up the movers and last-close screens with sample comparison prices", async ({ page }) => {
  await page.goto("/");
  const minimumCap = page.getByRole("group", { name: "Market cap (USD)" }).getByLabel("Minimum");
  await minimumCap.fill("1"); // Must not stay applied once its filter is hidden.
  const rows = page.getByRole("table").getByRole("row");
  const change = page.getByRole("columnheader", { name: "Change (%)" });

  for (const [view, baseline] of [
    ["Today’s movers", "First price today (USD)"],
    ["Since last close", "Previous session’s last price (USD)"],
  ]) {
    await page.getByRole("button", { name: view }).click();
    await expect(page.getByRole("columnheader", { name: baseline })).toBeVisible();
    await expect(page.getByText("made-up sample values", { exact: false })).toBeVisible();
    await expect(change).toHaveAttribute("aria-sort", "descending");
    await expect(page.getByRole("group", { name: "Market cap (USD)" })).toHaveCount(0);
    await expect(rows.nth(1)).toContainText("+");
    await change.getByRole("button").click();
    await expect(change).toHaveAttribute("aria-sort", "ascending");
    await expect(rows.nth(1)).toContainText("-");
    expect(await seriousAccessibilityProblems(page)).toEqual([]);
  }

  // A narrow phone shows the change without scrolling sideways.
  await page.setViewportSize({ width: 320, height: 720 });
  const box = await change.boundingBox();
  expect(box!.x + box!.width).toBeLessThanOrEqual(320);

  // Watching a stock on a change screen doesn't reload it.
  let requests = 0;
  page.on("request", (request) => { if (request.url().includes("/api/stocks")) requests++; });
  await page.getByRole("button", { name: /^Watch / }).first().click();
  await expect(page.getByRole("button", { name: /^Remove / })).toHaveCount(1);
  expect(requests).toBe(0);

  // The old screen's rows never show under the new screen's headings while it loads.
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route(/\/api\/stocks\?/, async (route) => { await held; await route.continue(); }, { times: 1 });
  await page.getByRole("button", { name: "Today’s movers" }).click();
  await expect(page.getByRole("status")).toHaveText("Loading stocks…");
  await expect(page.getByRole("table")).toHaveCount(0);
  release();
  await expect(change).toBeVisible();

  // Leaving a change screen drops the sort the API doesn't have.
  await page.getByRole("button", { name: "All stocks" }).click();
  await expect(page.getByRole("columnheader", { name: "Symbol" })).toHaveAttribute("aria-sort", "ascending");
  await expect(page.getByRole("columnheader", { name: "P/E ratio" })).toBeVisible();
  await expect(minimumCap).toHaveValue("");
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("groups watched stocks, filters by group from page two, and keeps them after reload", async ({ page }) => {
  await page.goto("/");
  const all = await (await page.request.get("/api/stocks?limit=100")).json();
  await page.evaluate((symbols) => localStorage.setItem("stock-vision:watchlist:v1", JSON.stringify(symbols)),
    all.items.map((stock: { symbol: string }) => stock.symbol));
  await page.reload();
  await page.getByRole("button", { name: "My watchlist (51)" }).click();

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
  await page.getByRole("button", { name: "My watchlist (51)" }).click();
  await expect(page.getByRole("combobox", { name: "Group for DEMOA" })).toHaveValue("Core");
  const [download] = await Promise.all([
    page.waitForEvent("download"), page.getByRole("button", { name: "Export CSV" }).click(),
  ]);
  const saved = await readFile(await download.path(), "utf8");
  expect(saved).toContain("P/E ratio,Group\r\n");
  expect(saved).toMatch(/\nDEMOA,.*,Core\r\n/);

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

test("exports every row of the filtered, sorted view, not only the page shown", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Symbol", exact: true }).click(); // descending
  await expect(page.getByRole("status")).toHaveText("Showing 1–50 of 51 stocks.");
  const button = page.getByRole("button", { name: "Export CSV" });
  const [download] = await Promise.all([page.waitForEvent("download"), button.press("Enter")]);
  expect(download.suggestedFilename()).toBe("stock-vision.csv");
  const lines = (await readFile(await download.path(), "utf8")).trimEnd().split("\r\n");
  expect(lines).toHaveLength(52);
  expect(lines[0]).toBe("\uFEFFSymbol,Company,Sector,Price (USD),Market cap (USD),P/E ratio");
  expect(lines[1].startsWith("TEST")).toBe(true);
  expect(lines[51].startsWith("DEMOA,")).toBe(true);
  await expect(button).toBeFocused();

  await page.getByRole("searchbox").fill("no such company");
  await expect(button).toBeDisabled();

  await page.getByRole("searchbox").fill("");
  await expect(button).toBeEnabled();
  await page.route(/\/api\/stocks\?/, (route) => route.fulfill({ status: 503 }), { times: 1 });
  await button.click();
  await expect(page.getByRole("alert")).toHaveText("Unable to export. Please try again.");
  expect(await seriousAccessibilityProblems(page)).toEqual([]);

  // A failure still shows when the view changed while the export was loading.
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route(/\/api\/stocks\?/, async (route) => { await held; await route.fulfill({ status: 503 }); }, { times: 1 });
  await button.click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.getByRole("searchbox").fill("demo");
  release();
  await expect(page.getByRole("alert")).toHaveText("Unable to export. Please try again.");
});

test("switches to a readable light theme and remembers it", async ({ page }) => {
  await page.goto("/");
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
    await page.getByRole("button", { name: view }).click();
    await expect(page.getByRole("table")).toBeVisible();
    await page.getByRole("row").nth(1).hover();
    expect(await seriousAccessibilityProblems(page)).toEqual([]);
  }
  await toggle.click();
  expect(await background()).toBe("rgb(14, 23, 38)");
});

test("moves and pins columns by keyboard, per screen, and keeps them after reload", async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 720 });
  await page.goto("/");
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
  await expect(headers).toHaveText(["Symbol", "P/E ratio", "Price (USD)", "Company", "Sector", "Market cap (USD)", "Watchlist"]);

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
  await expect(headers).toHaveText(["Symbol", "P/E ratio", "Price (USD)", "Company", "Sector", "Market cap (USD)", "Watchlist"]);
  await page.getByRole("button", { name: "Today’s movers" }).click();
  await expect(headers.nth(1)).toHaveText("Change (%)");

  await page.setViewportSize({ width: 320, height: 720 });
  await page.getByRole("button", { name: "All stocks" }).click();
  await expect(headers.nth(1)).toHaveCSS("position", "static");
  await expect(page.locator("thead th[data-edge]")).toHaveText("Symbol"); // the phone unsticks the pins
  await page.getByText("Columns", { exact: true }).click();
  await page.getByRole("button", { name: "Reset columns" }).click();
  await expect(headers.nth(1)).toHaveText("Company");
  await expect(page.locator("[data-edge]")).toHaveCount(0);
});

test("unsticks a pinned column that would leave no room to scroll", async ({ page }) => {
  await page.setViewportSize({ width: 645, height: 720 });
  await page.goto("/");
  const headers = page.locator("thead th");
  await expect(headers.first()).toBeVisible();
  await page.getByText("Columns", { exact: true }).click();
  await page.getByRole("button", { name: "Pin: Company" }).click();
  await page.getByRole("button", { name: "Pin: Market cap (USD)" }).click();
  await expect(headers.nth(1)).toHaveCSS("position", "sticky");
  await expect(headers.nth(2)).toHaveCSS("position", "static");
  // A wider window has room for both again.
  await page.setViewportSize({ width: 1200, height: 720 });
  await expect(headers.nth(2)).toHaveCSS("position", "sticky");
});

test("saves, applies, and deletes filters across screens and keeps them after reload", async ({ page }) => {
  await page.goto("/");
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
  await page.getByRole("button", { name: "Today’s movers" }).click();
  await search.fill("");
  await page.getByRole("button", { name: "Apply: Large" }).click();
  await expect(search).toHaveValue("Demo");
  await expect(sorted).toHaveText("Change (%)");
  await expect(page.getByText(/^Showing 1–/)).toBeVisible();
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
  await page.goto("/");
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
    Storage.prototype.setItem = () => {
      throw new DOMException("full", "QuotaExceededError");
    };
  });
  await page.goto("/");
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
  await page.goto("/");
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
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(summary).toHaveText("Filters");
});

test("shows the biggest moves as tiles on All stocks only, and drops them when they fail", async ({ page }) => {
  await page.goto("/");
  const board = page.getByRole("region", { name: /Biggest moves/ });
  await expect(board).toContainText("made up");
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
  await page.getByRole("button", { name: "Today’s movers" }).click();
  await expect(board).toHaveCount(0);

  await page.route("**/api/stocks?*", (route) => route.abort());
  await page.getByRole("button", { name: "All stocks" }).click();
  await expect(page.getByRole("alert")).toContainText("Unable to load stocks");
  await expect(board).toHaveCount(0);
});

test("tells a typed group apart from the built-in choices", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Watch DEMOA" }).click();
  await page.getByRole("button", { name: "Watch DEMOB" }).click();
  await page.getByRole("button", { name: "My watchlist (2)" }).click();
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

test("compares two sample stocks, even when Compare opens before the sample has loaded", async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route(/\/api\/stocks\?.*limit=100/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Compare" }).click();
  await expect(page.getByRole("status")).toHaveText("Loading stocks…");
  release();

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

  await page.getByRole("button", { name: "All stocks" }).click();
  await expect(page.getByRole("button", { name: "Export CSV" })).toBeVisible();
});

test("says where compare's rows came from when the table's own request failed", async ({ page }) => {
  await page.route(/\/api\/stocks\?/, (route) => route.fulfill({ status: 503 }), { times: 2 });
  await page.goto("/");
  await expect(page.getByRole("alert")).toBeVisible();
  await page.getByRole("button", { name: "Compare" }).click();
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("combobox", { name: "First stock" })).toBeVisible();
  await expect(page.getByText("Data source: Offline synthetic test universe.")).toBeVisible();
});
