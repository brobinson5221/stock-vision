import assert from "node:assert/strict";
import test from "node:test";
import { menuSections } from "../../src/features/screener/menu.ts";

const views = (...ids: string[]) => ids.map((id) => ({ id }));
const shape = (ids: string[]) =>
  menuSections(views(...ids)).map(({ label, views: held }) => [label, ...held.map(({ id }) => id)]);

test("groups views under their sections in the menu's order", () => {
  assert.deepEqual(shape(["status", "journal", "movers", "watchlist", "all"]),
    [["Market", "all", "movers"], ["My stocks", "watchlist", "journal"], ["Status", "status"]]);
});

test("keeps a view no section names, and drops an empty section", () => {
  assert.deepEqual(shape(["brand-new", "all"]), [["Market", "all", "brand-new"]]);
});
