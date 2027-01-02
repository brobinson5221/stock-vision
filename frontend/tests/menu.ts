import type { Page } from "@playwright/test";

// Which section of the main menu holds a view, by its button's words. Anything else is in Market.
const SECTIONS: [RegExp, string][] = [
  [/^(My watchlist|What’s new|Week ahead|My notes|Hidden|Movers and watchlist|Since last visit|Compare|Alerts|Earnings|Journal|Removed)/, "My stocks"],
  [/^(Today$|Close diary|Stock of the day|Economic calendar)/, "Daily"],
  [/^(Backtest|My score|Mystery chart|Starter screens|Up or down)/, "Practice"],
];

/** Shows the buttons of a view's section. Opening a section shows its first view. */
export async function openSection(page: Page, view: string) {
  const label = SECTIONS.find(([views]) => views.test(view))?.[1] ?? "Market";
  await page.getByRole("group", { name: "Sections" }).getByRole("button", { name: label }).click();
}

export async function openView(page: Page, view: string) {
  await openSection(page, view);
  await page.getByRole("group", { name: "Stocks to show" })
    .getByRole("button", { name: view, exact: true }).click();
}
