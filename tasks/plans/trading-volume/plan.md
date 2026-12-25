# Trading volume (improvements item 16)

Public's one-minute bars carry volume (`public_api_sdk` 0.2.2, `models/historic_data.py`, required field).

1. `public_bars.py` sums the day's completed regular-hours bars into `volume` per symbol; omitted if any bar's volume is unreadable.
2. A new table keeps one row per session (the newest sweep's running totals), 90 days, under 1 MB.
   It has its own function, so `publish_snapshot` is untouched and nothing depends on migration order.
3. The publisher writes it after the snapshot, inside the same 10-second budget; a failure never fails the sweep.
4. The private page shows a Volume column when the stored totals belong to the shown sweep, else a dash.

Not included: sorting by volume and comparison with a usual day (needs collected history first).
