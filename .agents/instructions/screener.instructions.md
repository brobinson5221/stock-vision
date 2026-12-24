# Screener and public sample app

Project rules moved from [AGENTS.md](../../AGENTS.md), and binding the same way.
Read them before changing or reviewing the API, `frontend/`, or either deployed page.

Start with the [sample launch steps](../../README.md#run-the-sample-api) and
[frontend verification](../../README.md#verify-the-frontend). The API entry point
is `src/stock_vision/main.py`, and `frontend/src/App.tsx` composes the page.
Use the [hosted preview checks](../../README.md#review-a-hosted-preview) after
changing the Vercel proxy or deployed sample API. Vercel builds only from
`main`, so make that preview by hand as the preview checks describe.
For a production change, record the live revision, smoke result, and rollback
target in the [deployment history](../../tasks/deployment-history.md).
That includes a migration applied to the hosted Supabase project; name the
migration file in place of a revision.

Routes delegate ordering and pagination to `stocks/service.py`, using the
injectable sample source. Frontend API validation and request state live in
`features/screener/`. Preserve cancellation and stale-result guards.
Keep `--mode private` on the private `vite preview` command in `frontend/playwright.config.ts`; Vite 8.4
blocks a second preview with the same project and mode. (`--bypass-lock` is unknown to Vite 8.3.)
Keep the axe accessibility tests in `frontend/tests/` passing; extend them
(`tests/axe.ts` holds the shared check) when a page or state is added, and keep
a control's accessible name starting with its visible text.
Preserve the sample data boundary. The offline API tests exercise it with
a separate private snapshot fixture.

The private screener is a second build of the same frontend
(`npm --prefix frontend run build:private`, deployed from
`frontend/private-site/`). Its code lives in `features/private/` and loads only
through the `MODE === "private"` dynamic import, so the public bundle carries no
Supabase code; keep `check:public-bundle` passing. It reads the owner-only views
with the publishable key after TOTP (`aal2`) and never through `/api`. Only
the newest reload may update its data, like the public stale-result guard. Old
prices warn with a message that starts "Data is stale." (`market.ts`), only when
the NYSE calendar expects newer ones. Market cap
and P/E come from the optional `private_fundamentals` view: a missing or invalid
view hides those values, never the prices. The
change views read the optional `private_change_baselines` the same way, and use a
baseline only when its session fits the shown snapshot (`changes.ts`). The
watchlist lives only in the browser's `localStorage` and is shared by both builds
(`features/screener/useWatchlist.tsx`, `watchlist.ts`); the public page gets it
through `PublicScreener.tsx`. Keep it out of Supabase and the API, as with its
groups and other browser settings (`useStored.ts`), keep
focus on a control when an edit removes its row, and keep the
page reset (`resetKey`) when the view switches. Client-only features may be
shared; real prices, Supabase, auth, and `features/private/` styles stay out of
the public build, and `check:public-bundle` lists the private-only text it must
never contain (extend that list with any new private-only string). Keep
`private-site/vercel.json` free of rewrites and its CSP in step with
`private-site/policy.ts`. `vite.config.ts` imports that file, so the Dockerfile
copies it too. Browsing runs in `features/screener/browse.ts`, which
must match `stocks/service.py`: change both and the shared cases in
`tests/fixtures/browse_cases.json` together. Keep
`features/private/nyse_calendar.json` equal to the collector's calendar. Follow
the [private page runbook](../../tasks/provider-experiments.md#deploy-the-private-screener-page).
The hosted private page is the Vercel Hobby project `stock-vision-private-site`;
record each change to it in the deployment history. It builds only from `main`
(`git.deploymentEnabled` in its `vercel.json`), so branches that carry that rule get no previews. A branch started before it
still previews until `main` is merged into it.
`npm --prefix frontend run replay` plays a synthetic day through the unchanged
private screener (`src/replay/`, dev server only; it prefixes browser storage
keys so its made-up tickers never reach the real watchlist). Its data is made up in `replay/day.ts`; never put recorded
prices or real ticker lists there. The screen reads time only through `Date.now`
and `setInterval`, which replay speeds up, so a change that reads time another
way must keep replay working.
The "Compare" view (`features/screener/Compare.tsx`, arithmetic in `compareMath.ts`)
replaces the table through `Screener`'s `panel` and reads only the rows already
loaded; price over time would need an owner-only view of stored sweeps.
Its words state facts and never say which stock is better.
The private "Gaps" view (`features/private/GapsPanel.tsx`, rules in `gaps.ts`) uses the change baselines, but only
from the previous NYSE session's close and today's first sweep.
The private sparkline columns read `private_price_history` (`features/private/history.ts`),
load on their own so they never hold back prices, and reload only for a new snapshot.
`features/screener/sampleChange.ts` makes up comparison prices for the movers
and last-close mockups; only `PublicScreener.tsx` may import it. Real versions
need an owner-only view of stored sweeps. The movers tiles (`MoversBoard.tsx`) are
fed only by that public screener. The owner picked the market board look on
December 16, and restyles the screens only with their approval of the new look. A view switch clears the table while
it loads, so rows never show under another view's headings. Those views hide
and drop the market cap and P/E ranges, so no hidden filter applies.
The [first screens proposal](../../tasks/private-screens-proposal.md) lists three
screens. The owner chose the watchlist first; build each other screen only
after he approves it.
The owner approved a longer improvements list on December 13; see the
[improvements plan](../../tasks/plans/improvements/plan.md) and its
[checklist](../../tasks/todo.md#task-approved-improvements). Claim each item as its
own task, and keep real prices off the public demo. Only the PR that builds
price alerts (item 27) may relax the browser-only watchlist rule, with the
owner's sign-off on that PR.

The header's "Light theme" button (`ThemeButton.tsx`) sets `data-theme` on the page. Dark is the
default. Colours are variables in `styles.css`; give each one a value for both themes.

Column order and pins (`ColumnsPanel.tsx`, `arrange` in `csv.ts`) are saved per screen. Symbol stays
first, pinned columns never cover more than the table can spare, and a new column must appear for someone with an older saved layout.

Saved filters (`filters.ts`) are applied by the same rules as a view switch (`applyFilter`): no
range or sort the screen cannot show.

CSV export (`features/screener/csv.ts`, which also holds the table's columns) covers
the whole current view, not only the page on screen. Keep the leading apostrophe on text
that starts like a spreadsheet formula.
