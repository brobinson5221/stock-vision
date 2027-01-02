import assert from "node:assert/strict";
import { test } from "node:test";
import { stockLinks } from "../../src/features/private/links.ts";

const urls = (symbol: string, name: string) => stockLinks(symbol, name).map(({ url }) => url);

test("links each site with its own spelling of a class share", () => {
  assert.deepEqual(urls("BRK.B", "Berkshire Hathaway"), [
    "https://duckduckgo.com/?q=Berkshire+Hathaway+BRK.B+investor+relations",
    "https://finance.yahoo.com/quote/BRK-B/",
    "https://stockanalysis.com/stocks/brk.b/",
    "https://finviz.com/quote.ashx?t=BRK-B",
  ]);
});

test("keeps a company name inside the search and every link on https", () => {
  const name = "A&B Co. #1 ?x=y/z";
  const [search] = urls("AB", name);
  assert.equal(new URL(search).searchParams.get("q"), `${name} AB investor relations`);
  assert.equal([...new URL(search).searchParams].length, 1);
  assert.equal(new URL(search).hash, "");
  for (const url of urls("AB", name)) assert.equal(new URL(url).protocol, "https:");
});
