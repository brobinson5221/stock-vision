# Starter screens (item 43)

Approved by the owner on December 24. He judges the look from the screenshots in
the PR (made-up data) instead of a mockup.

1. A "Starter screens" view replaces the table, like "Gaps".
2. Four fixed screens in `screens.ts`, reusing the filter ranges and sort in
   `browse.ts` and the "today" change from the movers baseline.
3. The rule is shown under the buttons. Missing or loading data gives a reason,
   never an empty list.

Accept: each screen lists exactly what its rule says, edges included; no page-wide
sideways scroll at 320px; no serious axe findings.

Idea 7 (December 24) added a fifth screen, "Dividend payers": yield of 0.01% or more, highest first,
with "High, may not last" at 6% or more. An unavailable yield is left out.

![Dividend payers](dividends-desktop.png)
![Dividend payers on a phone](dividends-phone.png)

Not built: your own screens, saving a starter screen, and CSV export from this view.

![Desktop](desktop.png)
![Phone](phone.png)
