# Plan v4: S&P 500 on the recurring collector, free and simple

Status: v4, 2026-12-10. Shipped as PR #83; the Hostless worker switched to `@sp500` after the Dec 10 close. Still open: check the Dec 11 session and the Dec 21 change at its open. Ben asked for "free and least complicated". This replaces v3 (rollout-plan.md), so there's no DataHub automation, no Supabase, and no snapshot runs. Codex is out of usage until 5:57 p.m., so per Ben's rule this plan got one self-review instead.

## How it works

- The Hostless private setting `STOCK_VISION_SP500_SYMBOLS` keeps the Dec 7 list. That's the 503 tickers from the Dec 9 trial, with checksum `881b86ca…68b7`.
- A second private setting, `STOCK_VISION_SP500_CHANGES`, holds the announced changes as JSON. Today that means one change: on 2026-12-21, add LNG and ROIV and remove ARE and MOS. Ticker lists stay out of Git, as AGENTS.md requires.
- The code pins the expected checksum of the list for each effective date: 2026-12-07 → `881b86ca…`, 2026-12-21 → `adcf3eea…1f06e`.
- Each morning `--recurring @sp500` builds that day's list. It takes the base list, applies every change whose date has arrived, and checks the result against the pinned checksum for the latest date. If anything doesn't match, it stops before calling Public, exactly as the pinned check does today.
- Because the switch from the old list to the new one happens by date, it doesn't matter when the deploy happens. Friday Dec 18 sweeps the old list and Monday Dec 21 sweeps the new one.
- The fresh-bar threshold stays at 95% of 503, which is 478.

## Steps

1. **Code PR** (offline). Allow `--recurring @sp500`. Add the changes setting and the dated checksum table. Make `--validate-universe @sp500` report the list for today. Add tests for Dec 18 (old list), Dec 21 (new list), a wrong or missing change (stops), and an unchanged `@pilot` path. I review it once myself. Ben merges.
2. **Ben, about 5 minutes in the Hostless dashboard, any weekday evening after the IJR summary:**
   1. Paste the changes JSON (I'll give it to you) into the new setting.
   2. Deploy the merged revision with `--validate-universe --stay-alive @sp500`. It makes zero Public calls. Check that it shows 503 symbols and `passed: true`.
   3. Then switch the command to `--recurring --stay-alive @sp500`.
3. **Next morning I check the log:** the 9:35 sweep ran on the S&P 500 checksum, at least 95% of sweeps pass, and there's no throttling.
4. **Rollback:** set the command back to `--recurring --stay-alive @pilot`. The IJR setting stays in place the whole time.

## Each quarter (or any S&P change)

I check the S&P DJI announcements weekly. When there's a change, I open a small PR that adds its checksum, and I give Ben the new changes JSON to paste. If the PR merges but the setting isn't updated (or the other way round), the check fails closed. The worker then logs a failed list check and doesn't collect until it's fixed, so it never sweeps a wrong list.

## Cost and risk

- Everything is $0: Hostless free plan, Public's free API, and no new services.
- A full session is about 38,700 Public bar requests, 231 more than IJR.
- **Risk:** LNG or ROIV may not be on Public. That would mean at most 2 missing bars out of 503, still above the 478 threshold, and the first sweep would show it.
- **Risk:** a missed announcement leaves a stale list until the next check. The collector still runs.
