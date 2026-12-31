# Saved filter alerts (idea 54)

A phone notification when a stock newly matches a saved filter the owner switched on.

**Needs the owner's approval:** for each filter switched on, private storage keeps its name,
search text, sector and number ranges, plus which stocks match it. Saved filters otherwise
stay in the browser.

## Design

1. Migration `20261228140000_filter_alerts.sql`: new tables `filter_alert` (page writes, owner
   only) and `filter_match` (functions only), and new functions `due_filter_alerts` and
   `mark_filter_alerts`. No existing function is replaced.
2. Ranges are stored as plain numbers parsed by the page's own parser, so SQL only compares.
   `tests/fixtures/filter_alert_cases.json` runs against both the page and SQL.
3. Collector: after price and sector alerts, one message per filter listing the new stocks.
   Each message counts once against the shared daily limit; quiet hours hold it.
4. Page: a "Saved filter alerts" section under Alerts, one switch per saved filter. The browser
   that switched one on keeps the stored copy in step (re-saved or deleted filters).

## Rules

- Meaning: the filter over all stocks (search, sector, ranges). Sort is ignored.
- Switching on, or changing the criteria, records the current matches silently.
- A new match needs a price bar under five minutes old.
- A stock stops counting as matching only when a range is missed by more than 2% of the bound.
  A missing price or figure changes nothing. A filter alerts on a stock at most once a day.
- A held alert goes out later only the same session and only while the stock still matches.
- Order: any. An older collector never calls the new functions.

## Not included

Delivered filter alerts are logged, so they show as chart marks and in alert history.
