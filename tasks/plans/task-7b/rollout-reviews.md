# Rollout plan reviews

## Round 1: Codex adversarial review of v1 (2026-12-10)

Verdict: needs-attention. 4 high, 2 medium, 2 should-fix.
1. The Dec notice expires before a January rollout. Fixed: a weekly Friday notice run, and an expired notice gives a degraded day.
2. The converter's row count lets a short list pass and lower its own threshold. Fixed: the candidate must equal the saved list plus the notice's changes, and the count comes from the saved list.
3. Cutover could pass while sweeping IJR. Fixed: the summary names its universe and checksum, and an IJR or stale fallback counts as a failed cutover.
4. A failed dry run could leave the worker idle. Fixed: added `--refresh-only` for the same day's session, plus always redeploying @pilot and confirming the 9:35 sweep.
5. Unverified additions in the provider file. Fixed: LNG and ROIV are kept out and reported as unknown.
6. The bar-request budget was understated. Fixed: 38,731 requests per full session.
Should-fix items, both done: an 8:50 a.m. re-check, and a restart-before-9:35 test.

## Round 2: Codex out of usage, so Claude self-reviewed v2 once (Ben's rule)

All 6 round-1 findings were verified fixed.
- Blocker: the hosted refresh never defined its expected source_date, so DataHub's update date (which lags) would cause fallback every day. Fixed: source_date is the dataset's update date, accepted within a window, with a test for an unchanged fresh export.
- Should-fix 1: the notice role could write the list row. Fixed: the notice gets its own table and role.
- Should-fix 2: cloud runs couldn't see the private inputs. Fixed: the runs are wake-ups of this thread, which reads the project files, and the baseline was re-downloaded today and matches the pinned checksum.
- Should-fix 3: unannounced ticker renames cause fallback every day. Fixed: the weekly run records renames, and the log flags two fallback days in a row.
- Should-fix 4: the image lacks the new script, its dependency and its tests. Fixed: added to B1.
