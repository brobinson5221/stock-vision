import { expect, test, type Page } from "@playwright/test";
import { openView } from "./menu";

// Pictures of every view over the made-up replay day, to catch one that breaks by accident.
// Windows and macOS draw text differently, so the saved pictures are Linux ones from GitHub Actions.
// STOCK_VISION_SCREENS=1 runs this elsewhere against throwaway local pictures.
test.skip(process.platform !== "linux" && !process.env.STOCK_VISION_SCREENS, "compared on Linux only");

// The replay reads its start time from `at`; a frozen browser clock keeps it there.
const AT = "/replay.html?at=14:00&speed=1";
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime("2026-12-11T19:00:00Z");
  // The mystery chart picks its stock at random.
  await page.addInitScript(() => {
    let seed = 1;
    Math.random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  });
});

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
    const sections = page.getByRole("group", { name: "Sections" }).getByRole("button");
    const views = page.getByRole("group", { name: "Stocks to show" }).getByRole("button");
    let pictured = 0;
    for (const [at, section] of (await sections.allTextContents()).entries()) {
      await sections.nth(at).click();
      // A section with one view shows no view buttons; it is pictured under its own name.
      const names = await views.allTextContents();
      for (const [index, label] of (names.length > 0 ? names : [section]).entries()) {
        if (names.length > 0) await views.nth(index).click();
        await shoot(page, `${screen}-${label.toLowerCase().replace(/\(\d+\)/, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`);
        pictured++;
      }
    }
    expect(pictured).toBeGreaterThan(10);
  });
}

test("the stock page and the light theme look as saved", async ({ page }) => {
  await openReplay(page);
  await page.evaluate(() => { document.documentElement.dataset.theme = "light"; });
  await shoot(page, "light-all-stocks");
  await page.getByRole("table").getByRole("button", { name: "SYN01", exact: true }).click();
  await expect(page.getByRole("heading", { name: /SYN01 Synthetic Company 1/ })).toBeVisible();
  await expect(page.getByRole("img", { name: /SYN01 average day/ })).toBeVisible();
  await shoot(page, "light-stock-page");
  await page.evaluate(() => { delete document.documentElement.dataset.theme; });
  await shoot(page, "wide-stock-page");
});

test("each of Today's lists looks as saved", async ({ page }) => {
  await openReplay(page);
  await openView(page, "Today");
  const picker = page.getByRole("combobox", { name: "List" });
  const lists = await picker.locator("option").evaluateAll((all) => all.map((option) => (option as HTMLOptionElement).value));
  expect(lists.length).toBeGreaterThan(1);
  for (const list of lists) {
    await picker.selectOption(list);
    // A list still loading its comparison prices is not the finished one.
    await expect(page.getByText(/^Loading/)).toHaveCount(0);
    await shoot(page, `today-${list}`);
  }
});

test("the big board and the opened panels look as saved", async ({ page }) => {
  await openReplay(page);
  await page.evaluate(() => { for (const panel of document.querySelectorAll("details")) panel.open = true; });
  await shoot(page, "wide-panels-open");
  await page.getByRole("button", { name: "Big board" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect.soft(page).toHaveScreenshot("wide-big-board.png");
});

test("the sign-in form looks as saved", async ({ page }) => {
  await page.goto("http://127.0.0.1:4174/");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await shoot(page, "sign-in");
});
