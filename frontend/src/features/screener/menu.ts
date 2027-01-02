/** The main menu's sections, each listing view ids in the order shown. */
export const MENU: readonly { label: string; ids: readonly string[] }[] = [
  { label: "Market", ids: ["all", "home", "movers", "close", "week", "month", "quarter", "sector", "trend", "gaps", "surge", "highs", "crosses", "streaks", "calm", "quiet", "plot", "time"] },
  { label: "My stocks", ids: ["watchlist", "news", "ahead", "side", "visit", "compare", "earnings", "journal", "notes", "dropped", "hidden"] },
  { label: "Daily", ids: ["today", "diary", "daily", "economy"] },
  { label: "Practice", ids: ["backtest", "score", "mystery", "screens", "guess"] },
  { label: "Status", ids: ["status"] },
];

/** The views under their sections. One that no section names joins the first, so none can vanish. */
export function menuSections<View extends { id: string }>(views: readonly View[]) {
  const listed = new Set(MENU.flatMap(({ ids }) => ids));
  return MENU.map(({ label, ids }, at) => ({
    label,
    views: [
      ...ids.flatMap((id) => views.filter((view) => view.id === id)),
      ...(at === 0 ? views.filter((view) => !listed.has(view.id)) : []),
    ],
  })).filter((section) => section.views.length > 0);
}
