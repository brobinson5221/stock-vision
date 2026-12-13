import { expect, test } from "@playwright/test";
import { seriousAccessibilityProblems } from "./axe";

test("replays a synthetic day without sending anything off this machine", async ({ page }) => {
  const outside: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).hostname !== "127.0.0.1") outside.push(request.url());
  });
  await page.goto("/replay.html?at=11:30&speed=1");

  await expect(page.getByRole("heading", { name: "Stock Vision (replay)" })).toBeVisible();
  await expect(page.getByRole("table").getByRole("rowheader", { name: "SYN01" })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveText("Latest snapshot is 35 minutes old.");
  expect(await seriousAccessibilityProblems(page)).toEqual([]);
  expect(outside.filter((url) => !url.startsWith("data:"))).toEqual([]);
});

test("runs the clock fast enough to leave the outage", async ({ page }) => {
  await page.goto("/replay.html?at=11:40&speed=300");
  await expect(page.getByText("Live session: snapshots every 5 minutes.")).toBeVisible();
});
