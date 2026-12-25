# New highs and lows list (improvements item 15)

1. A private "Highs & lows" view that replaces the table, like "Gaps". No migration,
   no new request: it reads `private_price_history`, already loaded for the sparklines.
2. `features/private/highs.ts`: a stock is listed when the shown price is strictly above
   (or below) every earlier collected price today; and, separately, every price of the
   earlier stored sessions too. Earlier sessions hold one price each half hour, and the
   page says so. It never says official, intraday or 52-week high.
3. Edge cases: nothing is listed at the first sweep (no earlier price); history for another
   snapshot is not used; a price that differs from the history's last value is skipped; a stock
   missing one of the stored sessions is left out of the multi-session list; loading and
   failure show a reason, never empty lists.
4. Accept when unit tests cover 2-3, `npm run lint`, `build`, `test:unit` and `test:e2e` pass,
   and a made-up-data screenshot is in the PR.
