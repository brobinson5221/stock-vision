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
- Worker CPU fell to zero near 3:47 PM ET while Hostless still showed it running.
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
| 15:40 to 15:55 and no summary | The process stopped writing after about 3:39 PM. Either it stopped running (crash, kill, platform restart without a new `open` line) or it blocked on a write to stdout. Zero CPU near 3:47 PM fits a stopped or blocked process, since a live 15:45 sweep would use CPU until about 3:49:30. | Inferred. The first thing to rule out is a Hostless restart or log-pipe stall. The code has no hang point except a blocked `print`. |
| 10:00 `timeout`, 11:00 `collector_error` | Independent of the gaps. 300.1 s is a deadline overrun by 0.1 s. `collector_error` means `public_bars.py` produced no stdout and a stderr other than the 429 message. | Confirmed by code. The reason for the 11:00 error is Unknown; the log keeps no stderr. |

A process that dies silently would print no summary and the checker would report
`incomplete`. A process that is alive but blocked on `print` would look the
same, with Hostless still showing "Running".

## What this does and does not settle for the "save prices to Supabase" step

- The scheduler is not skipping or stalling slots on its own, so the gaps do not
  show a scheduling bug.
- The 3:40 PM stop is **not** explained. If it was the worker, a publishing worker
  could miss the last sweeps of the day. Do not turn publishing on until the cause
  of the stop is known or Monday's session ends with a summary line.
- Publishing adds a daemon storage thread per sweep, bounded by a 15 s wait
  (`storage_call`), so it cannot add the stall above, but it also gives a second,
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
- **Inferred:** the 3:40 PM stop is a new failure. No earlier day lacked its
  summary after a normal run, but a recurring worker has never before run at the
  close with the new revision. A Hostless-side restart or log-pipe stall is the
  leading candidate.
- **Unknown:** whether Hostless changed anything on its side (the project memory
  notes its move to paid plans), and whether the Dec 10 environment change
  (adding the private S&P 500 settings) caused a redeploy on its own. The repo
  records the Dec 10 deployment of `1b61133`, not the deployment events, so the
  Hostless deployment history for Dec 10 and 11 is the next thing to read.

## Hostless check attempted in this thread

The browser was signed in to Hostless. The worker overview showed "Running" and
"No live deployment" for uptime, and its Metrics and Logs pages stayed on loading
placeholders for over 20 seconds, so no log lines or CPU series could be read
here. That is itself weak evidence that Hostless observability is unreliable, but
it proves nothing about the worker.

## Proposed next steps (not applied; each needs the owner's approval)

1. Before Monday's open, read Hostless's deployment events for December 11 around
   3:30 to 4:00 PM ET for a restart, OOM kill or health event. This is read-only.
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
