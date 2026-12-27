import { expect, test } from "@playwright/test";
import { seriousAccessibilityProblems } from "./axe";
import { openSection } from "./menu";

test("replays a synthetic day without sending anything off this machine", async ({ page }) => {
  const outside: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).hostname !== "127.0.0.1") outside.push(request.url());
  });
  await page.goto("/replay.html?at=11:30&speed=1");

  await expect(page.getByRole("heading", { name: "Stock Vision (replay)" })).toBeVisible();
  await expect(page.getByRole("table").getByRole("rowheader", { name: "SYN01" })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveText("Data is stale. Latest snapshot is 35 minutes old.");
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  expect(outside.filter((url) => !url.startsWith("data:"))).toEqual([]);
});

test("keeps its watchlist apart from the real one", async ({ page }) => {
  await page.goto("/replay.html?at=10:00&speed=1");
  await page.getByRole("button", { name: "Watch SYN01" }).click();
  await openSection(page, "My watchlist");
  await expect(page.getByRole("button", { name: "My watchlist (1)" })).toBeVisible();
  const keys = await page.evaluate(() => Object.keys(localStorage));
  expect(keys.sort()).toEqual([
    "replay:stock-vision:companies", "replay:stock-vision:figures",
    "replay:stock-vision:last-visit:v1", "replay:stock-vision:watchlist:v1",
  ]);
});

test("shows a second replay tab's watchlist change without reloading", async ({ page, context }) => {
  await page.goto("/replay.html?at=10:00&speed=1");
  const other = await context.newPage();
  await other.goto("/replay.html?at=10:00&speed=1");
  await other.getByRole("button", { name: "Watch SYN01" }).click();
  await openSection(page, "My watchlist");
  await expect(page.getByRole("button", { name: "My watchlist (1)" })).toBeVisible();
});

test("runs the clock fast enough to leave the outage", async ({ page }) => {
  await page.goto("/replay.html?at=11:40&speed=300");
  await page.getByText("Details", { exact: true }).click();
  await expect(page.getByText("Live session: snapshots every 5 minutes.")).toBeVisible();
});

test("shows one stock's headlines and candles only on its own page", async ({ page }) => {
  await page.goto("/replay.html?at=14:00&speed=1");
  await page.getByRole("table").getByRole("button", { name: "SYN04", exact: true }).click();
  await expect(page.getByText("Headlines have not been loaded yet.")).toBeVisible();
  await expect(page.getByRole("img", { name: /^SYN04 half-hour candles/ })).toBeVisible();
});
