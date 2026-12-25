import { expect, test, type Page } from "@playwright/test";

// Pictures of every view over the made-up replay day, to catch one that breaks by accident.
// Windows and macOS draw text differently, so the saved pictures are Linux ones from GitHub Actions.
// STOCK_VISION_SCREENS=1 runs this elsewhere against throwaway local pictures.
test.skip(process.platform !== "linux" && !process.env.STOCK_VISION_SCREENS, "compared on Linux only");

// The replay reads its start time from `at`; a frozen browser clock keeps it there.
const AT = "/replay.html?at=14:00&speed=1";
test.beforeEach(({ page }) => page.clock.setFixedTime("2026-12-11T19:00:00Z"));

async function shoot(page: Page, name: string) {
  // No hover or focus styles left over from the click that opened the view.
  await page.mouse.move(0, 0);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await expect.soft(page).toHaveScreenshot(`${name}.png`, { fullPage: true });
}

async function openReplay(page: Page) {
  await page.goto(AT);
  // Price lines load last, after the prices they sit beside.
  await expect(page.getByRole("img", { name: "SYN01 price today" })).toBeVisible();
}

for (const [screen, width] of [["wide", 1280], ["phone", 375]] as const) {
  test(`every view looks as saved on a ${screen} screen`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: 800 });
    await openReplay(page);
    for (const symbol of ["SYN01", "SYN04"]) await page.getByRole("button", { name: `Watch ${symbol}` }).click();
    // Pressing Watch scrolled the table sideways; a reload keeps the watchlist and starts at the left.
    await openReplay(page);

    // Read from the page, so a new view is pictured without editing this file.
    const views = page.getByRole("group", { name: "Stocks to show" }).getByRole("button");
    const names = await views.allTextContents();
    expect(names.length).toBeGreaterThan(10);
    for (const [index, label] of names.entries()) {
      await views.nth(index).click();
      await shoot(page, `${screen}-${label.toLowerCase().replace(/\(\d+\)/, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`);
    }
  });
}

test("the stock page and the light theme look as saved", async ({ page }) => {
  await openReplay(page);
  await page.evaluate(() => { document.documentElement.dataset.theme = "light"; });
  await shoot(page, "light-all-stocks");
  await page.getByRole("table").getByRole("button", { name: "SYN01", exact: true }).click();
  await expect(page.getByRole("heading", { name: /SYN01 Synthetic Company 1/ })).toBeVisible();
  await shoot(page, "light-stock-page");
  await page.evaluate(() => { delete document.documentElement.dataset.theme; });
  await shoot(page, "wide-stock-page");
});

test("the sign-in form looks as saved", async ({ page }) => {
  await page.goto("http://127.0.0.1:4174/");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await shoot(page, "sign-in");
});
