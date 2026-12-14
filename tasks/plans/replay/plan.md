# Replay mode (improvement item 22)

## Goal

Test the private screener's real-data behavior while the market is closed: a
full synthetic session played at 20x through the screen's own code path.

## Design

A dev-server-only page. No new dependencies, no recorded real data.

1. `frontend/src/replay/day.ts`: pure, deterministic generator. Given a
   simulated instant it returns the three view payloads
   (`latest_private_snapshot`, `private_reference`, `private_collector_days`).
   Made-up symbols (`SYN01`...), made-up names, prices from a seeded formula.
   Session 2026-12-11, previous session 2026-12-10.
2. `frontend/src/replay/main.tsx`: installs a fast clock (`Date.now` and
   `setInterval`) and answers the Supabase REST requests from `day.ts`, then
   renders the unchanged `PrivateScreener`. So the real client, validation
   (`data.ts`), freshness (`market.ts`), browsing, watchlist and reload timers
   all run. Query options: `?at=HH:MM` (Eastern start, default 09:29) and
   `?speed=N` (default 20).
3. `frontend/replay.html` plus `npm run replay` (`vite --mode replay`). In that
   mode `vite.config.ts` defines a `.invalid` Supabase URL and a dummy
   publishable key, overriding any `.env.local`.

The replay page prefixes its browser storage keys with `replay:`, so its
watchlist never mixes with the real one. Its server uses port 5180.

`vite build` only builds `index.html`, so neither the public nor the private
deployment contains replay.

## Simulated day

- 09:29: previous session's last snapshot, labeled as the previous session from
  09:30 until the first sweep.
- A sweep every 5 minutes from 09:35 to 16:00, published 40 s after its cutoff.
- An outage from 11:00 to 11:45 (nothing published), so stale warnings show.
- A few symbols with an older bar, one with no price, a few with sharp moves.
- After the close: the "market closed" label.

## Not covered

Movers and since-last-close on the private page do not exist yet (they need an
owner-only view of stored sweeps). Replay gives the changing prices and the
previous session they will be built against; the public mockups are unchanged.
Replaying sweeps recorded from the real store is out of scope: real prices
stay out of the repo.

## Edge cases and safety

- No request may leave the machine: the URL ends in `.invalid`, and the replay
  fetch handles every `/rest/v1/` and `/auth/v1/` request on any host, never
  passing one on.
- Bad `at` or `speed` values fall back to the defaults.
- A real signed-in session in the same tab is stored under a different key.

## Acceptance

1. `npm --prefix frontend run replay` shows the screener with synthetic rows;
   a new snapshot appears about every 15 real seconds.
2. The page shows previous-session, live, stale (outage) and closed labels at
   the expected simulated times.
3. Unit test: generated payloads pass `buildPrivateData` and
   `describeFreshness` gives those four states.
4. Browser test: the replay page renders rows and sends nothing off localhost.
5. `check:public-bundle` passes; private and public builds contain no replay code.

## Review

Codex adversarial review, one round: one medium finding (replay could write
`SYN` tickers into the normal watchlist), fixed with prefixed storage keys (code
review asked for this over relying on the port). No blockers.

## Commits and PR

One PR (#134): claim (done), generator with unit test, replay page with browser
test and docs (`AGENTS.md`, `README.md`, checklist).
