# Streaks

A private "Streaks" view: stocks up or down 3 or more sessions in a row. The owner
approved building it on December 24 and judges the look from the PR's screenshot.

1. `streaks.ts`: each session's price is its last value in `private_price_history`
   (already loaded), so there is no migration, request, or collector change.
2. `StreaksPanel.tsx` and one view button in `PrivateScreener.tsx`.

Rules: the view holds 5 sessions, so 4 days is the most it can show; "+" marks a
streak the stored prices cannot end. A session the collector did not record, or a
missing price, ends the count. A flat session ends a streak. Stock splits show as
falls, as in the change views.

Follow-up: read a longer daily-close view once longer history is live.
