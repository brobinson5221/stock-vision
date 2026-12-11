# Plan: Dec 18/21 S&P 500 snapshots and the hosted refresh rollout

Status: superseded by [rollout-plan-v4.md](rollout-plan-v4.md), which shipped as PR #83. Kept for history.

Original status: v3, 2026-12-10. Revised after Codex round 1 (6 findings, all fixed) and one self-review (Codex hit its usage limit on round 2: 1 blocker and 4 should-fix, all fixed below). No more review rounds. Plan only. Nothing below runs until Ben approves it.

## The short version

- **Snapshots (Dec 18 to 21):** download the free public DataHub S&P 500 list three times around the rebalance and run `refresh_sp500.py --record` on each copy. This uses no Public.com calls, no hosting, and costs nothing. It answers one question: does the free list pick up the change before Monday's open?
- **Hosted rollout (January):** wait until the snapshots are reviewed and the holiday weeks are over. Then build the morning refresh, with a weekly notice check, into the existing collector worker, store the list in the free Supabase project, test with no sweeps, and switch over. Switching back to the IJR list takes one command.
- **Why not before Dec 21:** the free list's timing hasn't been checked yet, which is what the snapshots are for. The hosted refresh also needs new code (storage, converter, runner hook) that has to be reviewed. Rushing it into the rebalance week risks the working IJR collector.

## The Dec 21 change (from the S&P DJI notice of Dec 4)

The change takes effect before the open on Monday, Dec 21. It adds Cheniere Energy (LNG) and Roivant Sciences (ROIV) and removes Alexandria Real Estate (ARE) and Mosaic (MOS). The count stays at 503.

## Part A. Snapshots

**Inputs.** These are stored in this project's shared files, not in Git. The runs are wake-ups of this thread, which can read those files. That is why they don't need separate cloud sessions.

1. **Notice JSON:** it lists LNG and ROIV as adds and ARE and MOS as removes, effective 2026-12-21. Before each run I re-read the S&P DJI announcements page and set `checked_on` to that day. The script only accepts a check made within 7 days before the session.
2. **Baseline and provider list:** a DataHub copy downloaded today (Dec 10). It reproduces the pinned Dec 7 trial checksum `881b86ca…68b7` exactly, and it is saved as the baseline. These are the 503 tickers swept on Public in the Dec 9 trial. LNG and ROIV stay out of it because nobody has confirmed them on Public yet. On Monday, `provider_missing_count` should therefore read 2, and I'll report those two as "unknown" rather than as supported. Before the live switch, someone has to confirm them on Public (see B2).
3. **Converter:** there's no DataHub-to-JSON converter yet. A small offline PR before Dec 18 adds `scripts/datahub_sp500.py`. It reads the CSV and writes `source_date`, `symbol_count` and `symbols`, with tests. Note that `symbol_count` here is just the row count, not an independent count, so a truncated file would still pass `--record`. Each snapshot is also compared as a full set against the Dec 7 list with the two swaps applied, so any extra or missing ticker shows up by name.

**Runs.** At each time below, this thread wakes itself up. Each run downloads the CSV, saves it with its download time, the upstream data commit and the dataset's update time, then runs:

```sh
uv run --locked python scripts/refresh_sp500.py candidate.json provider.txt saved.json \
  --record --session 2026-12-21 --changes notice.json
```

| When (ET) | Why | Expected |
| --- | --- | --- |
| Fri Dec 18, 4:30 p.m. | After the last pre-change close | ARE and MOS present, LNG and ROIV absent: `pending` |
| Sun Dec 20, 12 p.m. | To see whether the list flips over the weekend | Either state |
| Mon Dec 21, 7:00 a.m. | After the ~3:12 a.m. upstream job, 2.5 h before the open | LNG and ROIV present, ARE and MOS absent: `reflected` |
| Mon Dec 21, 8:50 a.m. | Only if 7 a.m. was not `reflected`: the last look before the 9:00 refresh time | Tells whether DataHub misses a 9:00 cutoff |

`saved.json` is a copy of the Dec 7 list (SHA-256 `881b86ca…68b7`), so the report also lists what was added and removed against it.

**Output:** one short results note in `tasks/provider-experiments.md` (a docs PR). It gives each run's state, count, checksum and the upstream times, and says whether DataHub is good enough as the morning input. If the 8:50 a.m. look still shows `pending`, DataHub is too late for a pre-market refresh. Then the hosted plan has to use another source, or accept `stale_fallback` days.

**Calls, cost, risk:** a few GETs to GitHub/DataHub per run. No Public calls, no Hostless changes, $0. The live collector isn't touched. If a run fails, I rerun it by hand within the same window.

## Part B. Hosted rollout (after review of Part A, target the week of Jan 4)

The order is: B1 code, B2 storage, B3 dry run, B4 switch. Each step stops if its check fails.

**B1. Code PR (offline, Codex review at most 3 rounds).**

- Add a pre-market step to the `--recurring` runner. At 9:00 a.m. ET it downloads DataHub, converts it, runs the session refresh, and sweeps with the list the refresh returns.
- **Source date.** The converter sets `source_date` to the dataset's last-update date, taken from the upstream data commit. The session refresh accepts any `source_date` on or before the session and no older than the saved list's date, instead of requiring an exact match. A fresh download of an unchanged export must give `unchanged`, and a test covers that.
- **Independent check.** A candidate is accepted only if it equals the saved list with the notice's effective changes applied, ticker for ticker. Its expected count comes from the saved list too, never from the export. An export that is short, has extras or shows an unannounced change keeps the saved list (`fallback`). The fresh-bar threshold is always 95% of the accepted list's count.
- **Expired notice.** If the notice is out of date, the saved list is used as a degraded day instead of `unavailable`, unless it misses an effective change. Tests cover expiry and a dropped change.
- Exit 3 (`stale_fallback`) gets logged as degraded and still sweeps. No usable list falls back to the pinned `@pilot` list for that day.
- **Every summary names its universe.** It shows which universe was swept and its checksum, so a cutover check can tell S&P 500 from an IJR fallback.
- **Restart test.** A restart just before 9:35 still yields one authoritative set of sweep records in `scripts/check_collector_log.py`.
- Add `refresh_sp500.py`, `datahub_sp500.py`, the Postgres client dependency, and their tests to both image targets (`Dockerfile.collector`).
- Reject exchange holidays using the bundled NYSE calendar.
- Define the 9:30 to 9:35 restart window.
- Have the log checker report exit 3 as degraded.
- Store the list and its change history together in one Supabase row, written in one transaction. That also closes the "restored older history" follow-up. The notice lives in its own table.
- Add a `--refresh-only` mode that runs the morning refresh for today's session and waits, with no sweeps.
- Add a new `@sp500-live` selector with a 95%-of-count fresh threshold.

**B2. Storage (needs approval).** This uses the existing free Supabase project.

- One private table.
- A writer role allowed to read and write only that row, with row-level security.
- An expiring password kept in the Hostless secret store.
- The daily write keeps the project from pausing after 7 idle days. The longest holiday gap is 3 days.
- Cost: $0 on the Free plan.
- **Notice upkeep.** Every Friday a Claude scheduled run reads the S&P DJI announcements. It writes a renewed notice, keeping all earlier changes and any ticker renames, into the notice table. It uses a notice-only role that has no access to the list table. Then the notice never expires during normal use. If a run is missed, Monday becomes a degraded day, not a wrong list. If the refresh falls back two trading days in a row, the log flags it so I can look, for example at an unannounced ticker change.
- **Provider check.** One read-only Public instrument lookup confirms LNG and ROIV, plus any later additions. It runs once per index change, with Ben's OK.

**B3. Hosted dry run (needs approval).**

- Hostless's new Free plan pool (0.3 vCPU) is already full with the demo plus the collector. So there's no separate test worker; I'd re-check this on the day.
- On a weekday evening after the IJR summary, deploy the new revision with `--refresh-only`. The session is that same day, so it is not a future session. It makes no sweeps and no Public calls.
- Check that one good refresh wrote the list and history.
- Restart and check that the same checksum and history come back from storage.
- Break the DataHub URL and check `fallback`.
- **Whatever the outcome**, redeploy the known-good `--recurring --stay-alive @pilot` revision that same evening. The next morning, confirm the 9:35 IJR sweep ran.

**B4. Switch (needs approval).** On a weekday evening, deploy `--recurring --stay-alive @sp500-live`.

- Next morning, the success bar is:
  - a refresh result of `updated` or `unchanged` logged before 9:30
  - the summary's universe is S&P 500 with the same checksum as that refresh (an IJR or stale fallback counts as a failed cutover even if sweeps pass)
  - at least 95% of sweeps pass
  - no sustained 429s
  - $0 at the evening billing check
- **Rollback:** redeploy the previous revision with `--recurring --stay-alive @pilot`. The IJR setting stays in place the whole time.

**Calls and cost for Part B:**

- One DataHub GET per trading day.
- Public bar calls: one per symbol per sweep, so a full 77-sweep session is 38,731 bar requests (231 more than IJR), plus sign-in and retries. I'll check this against Public's limits before the switch.
- Supabase and Hostless both at $0.

**Risks:**

- DataHub lagging an index change. That gives a degraded day, but the list never goes wrong silently.
- Supabase pausing over the holidays.
- A bad deploy costing one session. The rollback limits that to one session.

## What I need from Ben

1. **Now:** OK to run Part A: wake-ups Fri Dec 18 4:30 p.m., Sun Dec 20 noon, Mon Dec 21 7:00 a.m., and 8:50 a.m. only if needed, all ET. There are no Public calls and it costs $0. Also OK to open the small converter PR before Dec 18.
2. **Before the switch, not now:** one read-only Public lookup for LNG and ROIV.
3. **Later, one at a time:** B2 storage setup, B3 dry run, B4 switch. I'll ask before each step.
