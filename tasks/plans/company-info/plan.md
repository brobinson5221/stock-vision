# What the company does (idea 67)

The stock page gets a separate "About" section: a short description, the
company website, and its industry. Ben approved the idea on 2026-12-27.
Cost: $0.

## Sources, checked 2026-12-27

| Field | Source | What its terms allow |
| --- | --- | --- |
| Website, industry | Finnhub free plan, `GET /stock/profile2` (`weburl`, `finnhubIndustry`) | Already approved for P/E: personal use only, no redistribution, delete the data if the account ends ([terms](https://finnhub.io/terms-of-service), noted in the [fundamentals plan](../fundamentals/plan.md)). |
| Description | English Wikipedia, first three sentences of the company's article | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/): copying and storing are allowed with a link to the article, the licence name, and a note that it was shortened. |

- Finnhub's free profile has no description; its description is paid.
- SEC EDGAR is free and public domain, but its `description` field is nearly
  always empty; a 10-K's business section is too long to use as is.
- Article titles come from Wikipedia's "List of S&P 500 companies" table,
  which links each symbol to its company's article.
- No company text goes in Git. It is stored only in the owner-only table.

## Steps

1. Migration `20261227230000_private_companies.sql`: table
   `private_prices.companies` (`symbol` primary key; nullable `website`,
   `industry`, `description`, `article`; `fetched_at`), RLS and owner-only
   select like `news`, view `public.private_companies`, and
   `private_prices.publish_companies(jsonb)` for the writer. It validates the
   whole payload, keeps a stored value when the new one is null, leaves an
   unanswered symbol's row, and drops symbols no longer in the newest snapshot.
2. `scripts/publish_company_info.py`, run by hand on the owner's PC. It is not
   added to the collector. Output is counts only.
3. `CompanyInfo.tsx` on the stock page, between the price details and "News".
4. SQL, script and page tests; replay rows; runbook, `README.md`, `AGENTS.md`.

## Edge cases

- A symbol missing from the list, a missing article, or a disambiguation page:
  no description; the section says so.
- A redirected or renamed article: follow the redirect and link the final one.
- Two share classes link one article: both get its text.
- Wikipedia changes the table's shape, or answers with an error page or
  non-JSON: publish nothing, keep the stored rows, exit nonzero.
- Fewer than 90% of symbols answered by Finnhub, or fewer than 50% described:
  publish nothing.
- Finnhub 429: wait and retry. 401 or 403: stop, publish nothing.
- A website that is not `http` or `https`, or over-long text: dropped or cut
  before the database, which refuses it too. The page links only `http`/`https`,
  and only `en.wikipedia.org` for the article.
- View missing (migration not applied): the rest of the page still works.

## Acceptance

- [x] SQL tests pass, including damaged payloads.
- [x] Script tests with fake Wikipedia and Finnhub answers pass.
- [x] Page tests: values, attribution, empty, failed view, unsafe link.
- [x] Ruff, ty, pytest and frontend checks pass.
- [x] Apply the migration and run the script once
  ([deployment history](../../deployment-history.md), 2026-12-28).
- [ ] Owner: see it on a stock page.

## Plan review

2026-12-27: Codex was out of usage, so Claude reviewed the plan itself, one
round. No blockers found.

## Found while building

A live Wikipedia read described only 181 of 499 companies: Wikipedia limits an
agent with no contact address to about ten requests a minute, and the failed
batches were skipped. The script now waits seven seconds between requests and
obeys `Retry-After`. A second live read described all 502 listed symbols.
The code review was Claude's own, because Codex was out of usage.

The saved "stock page" picture will differ in CI; refresh it from the run's
`screenshots` artifact once the PR is open.
