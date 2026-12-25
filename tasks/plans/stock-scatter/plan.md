# Scatter plot: one dot per stock (idea 34)

1. A "Scatter plot" view replaces the table, with a choice for each axis: P/E, change since the last
   close, price, market cap, volume today. It opens on P/E across and change up.
2. Clicking a dot opens the stock page. Keyboard users pick a stock and press "Open".
3. A stock missing either number is left out, and the page says how many.
4. Price, market cap and volume use a log scale. P/E and change are cut at the 2nd and 98th
   percentile; values past that sit on the edge as rings and are counted.
5. An axis whose data is loading or unavailable says so instead of counting every stock as left out.

Edge cases: no stocks, one stock, all values equal, zero volume, negative P/E, narrow screens.

Done when unit tests cover the scales and counts, a browser test covers choosing an axis, opening and
returning, and the accessibility check passes at 320px. One commit, one pull request.
