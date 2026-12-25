# Approved improvements

On December 13 the owner went through a 42-item improvements list (40 proposed,
plus ntfy.sh and UptimeRobot as extras) and answered each one. This plan holds
the decisions, the order, and the cost notes from the December 13 pricing
check. The [task checklist](../../todo.md#task-approved-improvements) tracks
progress, one line per item.

## Decisions

- **Approved:** 1, 2, 5 to 37, 39, 41, 42.
- **Denied:** 3 (phone-first layout check), 4 (keyboard shortcuts),
  38 (installable PWA), and 40 (natural-language screener). The owner turned
  down 3, 4, and 38 on December 24.
- Each approved item gets its own claimed task and PR, as in
  [Working with another agent](../../../AGENTS.md#working-with-another-agent).
  Nothing here starts building by itself.
- The owner approves each screen's look before its UI is built.

## Added on 2026-12-24

- Earnings dates: which stocks report this week. See the
  [earnings dates plan](../earnings-dates/plan.md). Cost: free (Finnhub).
- Item 44: five-day movers on the private page. See the
  [week movers plan](../week-movers/plan.md).

## Rules that apply to every item

- The repo stays public. No sensitive details in it: real prices, owner ids,
  passwords, ticker lists, and Supabase or Hostless identifiers stay private.
  CodeQL and secret scanning are free only while the repo is public.
- Public.com's terms bar sharing real prices publicly, so real prices never go
  on the public demo. Private screens stay in `features/private/` and the
  private build.
- Anything that costs money needs the owner's approval first. Every item below
  was approved on the cost notes shown.

## Order and dependencies

Items are grouped by theme. Work top to bottom unless a dependency says
otherwise. Groups 1 to 3 need no real data and can go first. Group 4 waits for
the first real snapshot and the owner-only view (the Task 10 follow-up). Groups
5 and 6 come after the views they build on.

### 1. Reliability and trust (first)

| # | Item | What it does | Cost note |
| --- | --- | --- | --- |
| 41 | ntfy.sh | Free push notifications to the phone. Used by 19 and 27. Use a long random topic name, kept private. | Free |
| 19 | Collector heartbeat alert | The collector pings Healthchecks.io after each good sweep; an email goes out if the pings stop. **Built in PR 119;** the private URL was set on Hostless on December 13. | Free (20 checks) |
| 20 | "Data is stale" banner | A visible warning on the private page when the latest prices are too old. **Done in PR 133.** | Free |
| 21 | Weekly uptime report | A weekly email with how many sweeps were stored each day, built from stored sweep counts. | Free |
| 23 | Daily data-quality check | Flags missing tickers, zero prices, and odd jumps each day. | Free |
| 24 | S&P 500 change note | A PC task has GitHub open an issue for each announcement; an agent drafts the pin PR on request. Keep ticker lists out of Git. | Free |
| 22 | Replay mode | Record a full day of sweeps and play it back at 20x, so screens can be tested when the market is closed. Do it before the screens in groups 3 and 4 so they can use it. **Done in PR 134 with a generated synthetic day; no real sweeps are recorded.** | Free |
| 42 | UptimeRobot | Checks the Vercel pages every 5 minutes. Optional. | Free (5-minute checks) |

### 2. Dev tooling (any time, independent)

| # | Item | What it does | Cost note |
| --- | --- | --- | --- |
| 29 | Dependabot and CodeQL | Automatic PRs for outdated or vulnerable packages, plus code scanning. **GitHub dependency review is dropped:** it is not free on the Free plan; add it only if confirmed free. **Done in the PR that adds `.github/dependabot.yml` and `codeql.yml`.** | Free while the repo is public |
| 30 | Review guidelines in `AGENTS.md` | A short checklist of past mistakes for Codex to look for, and a trim of the long file. **Done; current Codex docs name the section `## Code Review Rules`.** | Free |
| 31 | `ty` and coverage in CI | A Python type checker and coverage report. Advisory first. **Done; `ty` now blocks CI, and blocking on coverage is a later decision.** | Free |
| 32 | Gitleaks | Blocks accidentally committed passwords, ids, and ticker lists (pre-commit and CI). | Free (MIT, verified Dec 13; done) |
| 33 | Supabase agent skills | Instructions for safer Supabase code. | Free (MIT, verified Dec 14; done) |
| 34 | Codex plugin for Claude Code | Lets Claude ask Codex for a review before pushing. Do it late. | Uses ChatGPT usage; Apache-2.0, verified Dec 14; done |
| 35 | zizmor | Finds security mistakes in workflow files. | Free (MIT; done) |

### 3. Screens and look that need no real data

| # | Item | What it does | Cost note |
| --- | --- | --- | --- |
| 1 | Style pass on movers and since-close mockups | Polish spacing, colors, and type. | Code only |
| 2 | Dark and light theme toggle | One switch for the whole app. | Code only |
| 6 | Compare two tickers | Two tickers side by side. | Code only |
| 8 | Pin and reorder columns | Remembered per screen, in the browser. | Free, browser-only |
| 9 | Saved filters | One-tap favorite screens, in the browser. | Free, browser-only |
| 10 | Export view to CSV | Download the current table. | Code only |
| 17 | Watchlist notes | A short note per ticker. | Free; stays in the browser unless 27 moves the watchlist |
| 18 | Watchlist groups | For example "to research" and "holding". | Free; stays in the browser unless 27 moves the watchlist |

### 4. Needs the first real snapshot and the owner-only view

Start after the first real snapshot is recorded and the owner-only view and
migration from Task 10 exist. Show real prices only on the private page.

| # | Item | What it does | Cost note |
| --- | --- | --- | --- |
| 5 | Sector heat strip | A thin strip showing which sectors are up or down. | Needs the view and real data |
| 7 | Sparkline per row | A tiny line from stored sweeps. | Needs the view and real data |
| 11 | Since-last-visit movers | Movers measured from the last time the app was opened. | Free |
| 12 | Unusual-move flag | A move compared with the normal 5-minute range. | Free |
| 13 | Gap-up and gap-down list | Stocks that opened well away from the prior close. | Free |
| 14 | Relative strength | Versus the S&P 500 and versus the stock's sector. | Free |
| 15 | New high and new low list | Of the day or week. | Free |
| 43 | Starter screens | Four one-tap screens with their rules shown, over the loaded rows. Approved December 24. | Free, browser-only |
| 16 | Volume proxy | Store volume so moves show real activity. | Free **only if Public's bars include volume (not checked yet)**; grows storage |
| 44 | Sector page | Every stock in one sector ranked by its move, against the sector's median. Owner asked on December 24. | Free |

### 5. Daily rhythm (after the data and views it reads)

| # | Item | What it does | Cost note |
| --- | --- | --- | --- |
| 25 | Morning briefing email | Sent before the open **from the existing collector worker via Resend**. Vercel's free cron can't do it. | Free (100 emails a day) |
| 26 | Close diary | A short written summary of each close, stored privately. **Template-based, no paid AI model.** | Free |
| 28 | Weekend recap | The week's biggest movers. **Template-based, no paid AI model.** | Free |
| 27 | Price alerts | Push to the phone through ntfy.sh (item 41) when a watchlist stock crosses a set level. Needs the watchlist on the server. | Free (250 messages a day) |

Item 27 needs the watchlist on the server. The owner does not mind the
watchlist being private, so the `AGENTS.md` rule keeping it browser-only may be
relaxed. **Change that rule only in the PR that builds item 27, and it needs the
owner's sign-off on that PR.**

### 6. Bigger swings

| # | Item | What it does | Cost note |
| --- | --- | --- | --- |
| 37 | Longer history | Keep more than 7 days of prices. Do it before 36. | Free up to Supabase's 500 MB; 30 days is about 140 MB, so **check the stored size before raising retention** |
| 36 | Backtest a screen | Test a screen against stored history. | Free; only 7 days of history today |
| 39 | Second price source | Cross-check about 20 tickers per sweep against Alpaca or Finnhub free. | Free with limits |

Added December 24: a market pulse line (stocks up and down since the last close, through the day), from
prices already stored.

### Added on December 24

| Item | What it does | Cost note |
| --- | --- | --- |
| Calm or jumpy | Which stocks swing the most and least in a day, over the stored sessions. Look judged from PR screenshots. | Free; uses `private_price_history` |

## Own score, added December 24

- **Own score ranking:** the owner picks how much price move, P/E and company
  size matter, and the private page ranks the stocks by it. Free.
  [Plan](../own-score/plan.md).

## Denied

| # | Item | Status |
| --- | --- | --- |
| 3 | Phone-first layout check on every screen | Denied |
| 4 | Keyboard shortcuts | Denied |
| 38 | Installable phone app (PWA) | Denied |
| 40 | Natural-language screener | Denied |

## Added December 24

| # | Item | What it does | Cost note |
| --- | --- | --- | --- |
| 43 | Streaks | A private list of stocks up or down 3 or more sessions in a row. The owner approved it on December 24 and judges the look from the PR's screenshots. [Plan](../streaks/plan.md). | Free; no database change |

## Stock page, added December 24

- Stock page: on the private page, pressing a stock shows its price lines and key numbers in one
  place, from data the page already loads. No database change. The owner judges the look from
  screenshots in the PR instead of a mockup.

## Added December 24: 20-day average

| # | Item | What it does | Cost note |
| --- | --- | --- | --- |
| 44 | 20-day average crossings | A private list of stocks that just crossed above or below their 20-day average. [Plan](../average-crosses/plan.md). | Free; needs items 36 and 37 applied, then 20 sessions |

## Added December 24: news headlines

- News headlines: recent stories under each stock's page. See the
  [news headlines plan](../news-headlines/plan.md). Cost: free (Finnhub).
