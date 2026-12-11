# December 11 missing sweep records: cause analysis

Question: why do 11 of the 77 scheduled `@sp500` slots on December 11 have no
log record, and does the worker stall? Status key: **Confirmed** means shown by
code or a run in this repo. **Inferred** means consistent with the evidence but
not proven. **Unknown** means no evidence yet.

## Evidence (from the Hostless log view, as relayed from the Task 8 thread)

- 66 of 77 records: 64 `passed`, one `timeout` at 10:00 (300.1 s), one
  `collector_error` at 11:00.
- No record for 10:40, 10:45, 10:55, 11:05, 11:20, 11:40, 12:55, 15:40, 15:45,
  15:50, 15:55, and no end-of-session summary.
- Relayed claim: worker CPU fell to zero near 3:47 PM ET. The metrics chart read directly later showed activity until 4:00 PM (see the Hostless section).
- On December 9 the pilot's log view also lacked one record (2:25 PM) while later
  records were present (`tasks/provider-experiments.md`, hosted evidence record).

## Confirmed from the code

1. **The scheduler cannot skip a slot silently.** `run_session` handles every
   slot in order. A slot that starts a minute or more late emits `missed`; a late
   or failed one emits its own status. Every loop pass emits exactly one record.
   A simulated 12-minute hang (offline, fake clock) produced `timeout` for the
   hung slot, then `missed` records for the two slots it overran, then normal
   passes. No gaps.
2. **A long sweep does not delay the next slot by itself.** `sweep` kills the
   collector at the slot's deadline (`scheduled + 5 min`), so even the 10:00
   timeout (300.1 s) left the 10:05 slot on time. The 11:00 `collector_error`
   also returned normally.
3. **Records come only from `emit`.** It prints one JSON line with `flush=True`.
   Nothing in the runner filters or batches lines, and publishing is off
   (`STOCK_VISION_PUBLISH_DSN` unset), so no storage thread is involved.

So the six mid-day gaps (10:40 to 12:55) cannot be sweeps the runner skipped.
Each is followed by later records from the same process. The runner either
ran them and the line never reached the log view, or the whole process paused
and resumed, in which case it would have logged `missed` for the slots it
overran.

## Most likely cause by gap

| Gap | Cause | Status |
| --- | --- | --- |
| Six mid-day slots (10:40 to 12:55) | Log lines lost between the worker's stdout and the Hostless log view, or missing from the view's paging/limits. | Inferred. Same pattern as the December 9 missing 2:25 record. Not yet checked against a second log source. |
| 15:40 to 15:55 and no summary | Most likely the same log loss, starting after 3:39:42 PM. Hostless metrics show the worker busy until the 4:00 PM close (see the next section), so it did not stop at 3:40. | Inferred. Activity is confirmed from metrics, but not that the sweeps passed or printed. |
| 10:00 `timeout`, 11:00 `collector_error` | Independent of the gaps. 300.1 s is a deadline overrun by 0.1 s. `collector_error` means `public_bars.py` produced no stdout and a stderr other than the 429 message. | Confirmed by code. The reason for the 11:00 error is Unknown; the log keeps no stderr. |

A process that dies silently would print no summary and the checker would report
`incomplete`. The metrics below argue against that for Dec 11.

## What this does and does not settle for the "save prices to Supabase" step

- The scheduler is not skipping or stalling slots on its own, so the gaps do not
  show a scheduling bug.
- The worker looks healthy through the close (see below), so the evidence now
  points to log loss, not a worker stall. That still leaves one gap in the
  evidence: nothing outside the log view shows the late sweeps passed. Publishing
  would give that second record. Keep it held until the owner decides, but the
  hold is no longer for fear of a stall.
- Publishing adds a daemon storage thread per sweep, bounded by a 15 s wait
  (`storage_call`), so it should not add a stall, and it also gives a second,
  independent record of which slots completed (the private tables).

## Why earlier days looked fine

Source: the hosted evidence record in `tasks/provider-experiments.md` and
`git diff 77dc9bb 1b61133`.

| Day | Mode and revision | Log records seen | Worker summary |
| --- | --- | --- | --- |
| Dec 7 | fixed session, `@pilot`, `60da974` | 76 of 77 (2:25 PM absent) | present, all 77 accounted |
| Dec 8 | recurring, `@pilot`, `25612c1` | 76 of 77 (12:55 PM absent) | present, all 77 accounted |
| Dec 9 | fixed session, `@sp500`, `77dc9bb` | 77 of 77 | present, 76 passed |
| Dec 10 | recurring, `@pilot` | not recorded in the repo | not recorded |
| Dec 11 | recurring, `@sp500`, `1b61133` | 66 of 77 | absent |

- **Confirmed:** the log view lost single records on Dec 7 and Dec 8 even though
  the worker's own summary accounted for every slot. So the view dropping lines is
  already on record, and today's six mid-day gaps are the same kind of failure at a
  higher rate. Dec 9 was the exception, not the rule.
- **Confirmed:** the sweep, `emit` and scheduler code did not change between
  `77dc9bb` (Dec 9) and `1b61133` (Dec 11). The diff only touches how the `@sp500`
  list is built and checked at session start. The collector subprocess
  (`public_bars.py`) is unchanged.
- **Confirmed:** Dec 11 was the first full-day **recurring** `@sp500` session.
  Dec 9 ran the fixed-session command, whose process exits after the summary.
  Dec 8's recurring session had a summary, so recurring mode alone did not break it.
- **Confirmed:** sweeps are about 3 percent slower with 503 symbols (median
  about 272 s today, 264 s on Dec 7), leaving less than 30 s of headroom. That
  explains timeouts, not missing lines.
- **Confirmed:** the Dec 10 redeploys (three builds of `1b61133`, last at 2:48 PM
  ET) are the only deployment changes since Dec 9, and none happened on Dec 11.
- **Inferred:** the missing summary and 3:40 PM onward lines are log loss too,
  since metrics show the worker busy until the close.
- **Unknown:** why Hostless lost more lines on Dec 11 than before. Candidates are
  the platform itself (the project notes its move to paid plans) or the heavier
  load: 503-symbol sweeps leave only about 17 s of slack. Neither is proven.

## Hostless evidence read in this thread (signed-in browser, 4:35 PM ET)

- **Deployments (confirmed):** `1b61133` was deployed three times on Dec 10
  (ids `1ecfbbfe` superseded, `1ecfc00e`, and the live `1ecff601`, whose build
  log is stamped 2:48 PM ET). No deployment, restart or rollback exists for
  Dec 11. So no redeploy killed the worker on Dec 11.
- **Metrics (confirmed):** CPU sat at a flat 0.01 vCPU and memory at about
  70 MiB through the whole session, then both dropped immediately after the
  4:00 PM sample (sample 67 of 73 is 4:00 PM at 0.01 vCPU; the 4:05 PM
  sample is idle). Memory never climbed, so there was no leak or OOM. This
  corrects the earlier claim that CPU fell to zero near 3:47 PM: the chart
  shows activity until the close.
- **Meaning (inferred):** the worker kept running sweeps until about 4:00 PM.
  The missing 3:40 to 3:55 lines and the summary were not lost because the
  process stopped.
- **Logs (confirmed):** the log view holds 68 lines for the last 24 hours, and
  its last line is the 3:35 PM slot (printed 3:39:42 PM). Afternoon sweeps took
  about 283 s each, so only about 17 s of headroom remained before the 300 s
  deadline.
- **Not checked:** the 7-day range was still loading when I stopped, so log
  retention is unknown. Hostless's own status or incident page was not read.
  Nothing here shows why Hostless dropped lines.

## Proposed next steps (not applied; each needs the owner's approval)

1. Ask Hostless support, or read their status page, about dropped worker log lines
   on Dec 11 and the log retention on this plan. This is the remaining unknown.
2. Add a tiny `heartbeat` line to the runner's stdout every sweep that also carries
   `scheduled` and `elapsed_seconds`, or write the same record to a second sink.
   A second record per slot tells dropped log lines from missing sweeps. The
   private publisher already provides that second sink once it is on.
3. Make the stdout write non-blocking in the runner (write from a bounded queue
   thread) so a stuck log pipe cannot freeze the loop, with a test that a blocked
   writer does not delay `run_session`.
4. Have the checker mark each missing slot `unlogged` instead of folding it into
   `incomplete`, and list them, so the next evidence record is exact.
5. Decide Monday whether to enable publishing: the first publishing session would
   itself show per-slot completion in the database.
