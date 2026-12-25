# Close diary (improvement 26)

A short template summary of how each session ended, kept in private storage.

- A trigger on `private_prices.snapshot` writes it when a sweep from the last 15 minutes is stored,
  so the collector, its CPU, and its memory are unchanged. The newest such sweep wins.
- It compares with the previous session's last stored sweep, counting only prices from the last
  five minutes of each sweep, and states both times.
- Any error inside the trigger is swallowed, so a publish never fails because of the diary.
- The owner reads it on the private page's "Close diary" view.

Not covered: sector summaries, split adjustment, and a session whose last three sweeps all failed
(it gets no entry).
