# Plan: remove the public demo and refresh_sp500.py

Base: `main`, after PRs 189, 192 and 193. The owner approved PR 1 on 2026-12-23.

## Outcome

One app (the private page) and one job (the collector). No FastAPI server, no
public screener, no second copy of the filter rules. The private page, the
collector and Supabase behave as before. Hosted settings for the private page
and the collector do not change.

## Kept on purpose

- `frontend/private-site/`, `npm run build:private` and `--mode private`, so the
  private Vercel project needs no setting change.
- Replay mode, `Dockerfile.collector`, `.dockerignore`, `supabase/`.
- Every screen feature the private page has.
- The screen's page-by-page loading. Simplifying it is a later step.
- Git history. Nothing is purged.

## PR 1: move screen tests to the private build (adds tests, deletes nothing)

1. Keep the three-row default in the fake Supabase in `private.spec.ts`, which
   existing tests count. Pass a synthetic list of over 100 rows only to the
   tests that need paging. Made-up tickers only.
2. Move these `screener.spec.ts` cases to the private suite: search plus sector
   resets the page; results shrinking returns to the last page; invalid ranges;
   keyboard sort with missing values last and ties across pages; accessibility
   wide and narrow; groups; CSV of every filtered row; light theme and contrast
   across views; column move and pin; unpinning when too wide; the three
   saved-filter cases; the Filters count; movers tiles at 320 to 1280 px; typed
   group against built-in names; per-screen columns and sort on change views;
   a market-cap range is cleared by a change view that hides it, and a row it
   excluded shows there and after returning.
3. Drop, with the reason in the PR: server request failures, cancelling a stale
   API search, the public watchlist, the made-up change screens, and compare
   loading through the API. These paths stop existing.
4. Add to `browse.test.ts` any rule that only `test_screening.py` checks. It
   already runs every case in `browse_cases.json`, which stays until PR 2
   because the Python test reads it too.

Done when: the private suite passes with the moved cases, and each
`screener.spec.ts` test is listed in the PR as moved or dropped.

## Owner step before PR 2 is pushed

Both Vercel projects build from this repository. Without `frontend/vercel.json`
the public project `stock-vision` would build every branch and fail or publish a
broken page. That includes the first branch push, so this is done and checked
before any PR 2 commit is pushed.

1. Vercel: disconnect Git from `stock-vision`. Do not delete the project.
2. Hostless and Render: turn automatic deploys off on the paused web app and
   the suspended service. Keep both, so a revert can restore the demo. An agent
   cannot see the Hostless web app. Deleting any of the three is a separate,
   later choice.

The private project `stock-vision-private-site` stays as it is. The collector
worker has automatic deploy off, so merging does not restart it.

## PR 2: delete the demo

1. Frontend: delete `PublicScreener.tsx`, `sampleChange.ts`,
   `frontend/vercel.json`, `scripts/check-public-bundle.mjs`, `screener.spec.ts`,
   and the `sampleChange` and `public-bundle` unit tests. In `api.ts` keep the
   types and delete `fetchStocks`. Make `fetchPage` and `sourceNote` required in
   `Screener.tsx` and delete what only the default used. `App.tsx` always renders
   the private page. Remove the `/api` proxy, the public Playwright project and
   the API web server and the public preview server on port 4173. In
   `policy.test.ts`, the branch-deployment test reads both Vercel configs; keep
   it for the private one. Remove
   `scripts` from the ESLint command, since that folder is then empty.
2. npm scripts: `build` becomes the type check only, `build:private` is
   unchanged, `dev` runs `--mode private`, and `check:public-bundle` goes.
3. Python: delete `src/`, `Dockerfile`, `scripts/smoke_container.py`,
   `scripts/benchmark_stocks.py`, `tests/e2e_server.py`,
   and the API, screening, snapshot, stock-source, shared-case and
   installed-package tests.
4. `pyproject.toml`: no runtime dependencies, no build system,
   `tool.uv.package = false`, drop `httpx2`, coverage source `scripts` only.
   Regenerate `uv.lock` with `uv lock`.
5. CI: remove the benchmark, wheel and public-bundle steps from `checks.yml` and
   the web-app `smoke` job (with its Lighthouse report) from `docker.yml`. The
   required checks `lint` and `Validate PR title` keep their names.
6. Words: update `README.md`, `AGENTS.md`, `PRODUCT.md`, the screener and
   tooling instructions, the cross-review skill, the security reviewer (source
   file, then regenerate both copies) and the private deployment runbook in
   `tasks/provider-experiments.md` (it runs `check:public-bundle` and describes
   the demo). Note in `tasks/plan.md` and `tasks/benchmark-plan.md` that the
   FastAPI app and its benchmark are gone.
7. Comments and fixtures: fix the server references in `browse.ts`, `api.ts`
   and `Screener.tsx`, the description in `browse_cases.json`, and the example
   `src/` paths in `tests/test_agent_hooks.py`.

Keep dated records as they are: the deployment history and the intraday pilot
plan and checklist.

## PR 3: delete refresh_sp500.py

1. Delete the script, `test_refresh_sp500.py`, `test_refresh_sp500_session.py`,
    and the offline refresh runbook sections in `tasks/provider-experiments.md`.
   Remove the `README.md` section that describes the refresh and links to
   the runbook. Fix its mentions in the collector
    instructions and the cross-review skill. The collector, the change-notice
    workflow and `load_reference.py` do not import it.

It is independent of PR 1 and PR 2.

## Edge cases

- A collector redeploy after PR 2 builds from the new lock file. CI's collector
  image job must pass first, and redeploy only before 9:20 AM or after 4 PM ET.
- The private page must still refuse a secret Supabase key at build time
  (`policy.ts` and its test stay).
- Removing the public-bundle check is safe only because no public build remains.
  Delete or disconnect the public host first.
- `refresh_sp500.py` also refused a stale constituent export. After it goes, the
  collector's checksum pin is the remaining guard, and it still stops a wrong
  list from being swept.

## Acceptance

- The validation commands in `AGENTS.md`, the frontend lint, unit and browser
  tests, and both CI workflows pass, from a checkout with no prebuilt `dist`.
- `git grep` finds no reference to a deleted file outside dated records.
- The private page deploys from `main` and the owner signs in and sees prices.
- The collector image builds and its offline checks pass in CI.

## Rollback

Revert the merge commit. To restore the demo, also reconnect Git on Vercel,
resume the Render service, and turn their deploys back on. The Hostless web app
was deleted on December 24, 2026 so the account fits the free plan, so restoring
it means creating a new app. The rest holds only while the other two are kept.
