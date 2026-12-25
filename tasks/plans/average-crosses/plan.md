# 20-day average crossings (item 44)

Question answered: which stocks just moved above or below their 20-day average?

1. Read `private_daily_closes` (item 36), only while the view is open. No new database change.
2. The average is of the 20 sessions before the shown one, each session's last collected price.
3. Crossed above: the previous session ended at or under it and the latest price is over it. Below is
   the reverse.
4. Nothing is listed until those 20 sessions are all stored, or when the previous one stopped early.
   A stock missing any of them is left out and counted.

Needs item 37 (90 days of history) applied: with 7 days stored, 20 sessions never add up.

![The view with made-up data](wide.png)
![The same on a phone](phone.png)
