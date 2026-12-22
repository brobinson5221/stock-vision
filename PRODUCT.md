# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

The primary audience is an open decision. The current demo supports anyone
trying the stock screening workflow with fictional data.

## Product Purpose

Stock Vision helps people narrow a list of stocks using search and financial
criteria, then compare the matches in a sortable table. A successful screen
shows which stocks match and gives the reader enough information about the
data to interpret the results.

## Capabilities and Constraints

- Search by company name or ticker, filter by sector and financial ranges,
  and sort or page through results. Monetary values are in USD.
- The public screener is a demo with six fictional companies and synthetic
  values. The API identifies the fixture as `synthetic-sample`. It has not been
  hosted publicly since December 21, 2026.
- The screener displays the data source, the snapshot timestamp when available,
  and a stale warning when a snapshot expires. The table labels unavailable
  metrics explicitly.
- Real one-minute bars are evaluated in a private pilot. The pilot runbook
  records the validation steps before private screener integration.
- How Stock Vision should differentiate itself once the feed is validated
  remains an open decision.

## Evidence on Hand

- [Packaged sample dataset](src/stock_vision/stocks/sample_stocks.json)
- [Private intraday pilot runbook](tasks/provider-experiments.md)

## Product Principles

- Make it easy to narrow a list and compare the results.
- Keep the source and freshness visible wherever users interpret stock data.
- Preserve missing values so users can distinguish unavailable data from zero.
