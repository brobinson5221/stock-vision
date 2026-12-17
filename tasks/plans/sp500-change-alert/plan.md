# Plan: the collector emails S&P 500 changes (item 24)

A list change needs a new pin, a new Hostless setting, and new names before its
effective session. S&P's site answers GitHub's runners with 403, so the owner
chose to run the check in the private collector and reuse its report email.

1. `scripts/check_sp500_notice.py` reads the public archive page (100 releases)
   and returns the releases since a date whose title names the S&P 500 with
   join, add, leave, remove, delete, or replace.
2. `public_session.py` runs it once a day, weekends and holidays included, at
   8 PM ET or as soon after as the day's other work ends (notices usually post
   after 6 PM). It runs only with the publisher and both report settings, inside
   `storage_call`, so a hang or error can never delay the next session.
3. It emails releases from the last three days, with the steps to take. There is
   no stored state: a notice is repeated for three days, so a missed run or a
   restart loses nothing. The Resend idempotency key is the day plus a digest of
   the message, so a restart cannot hide a newly posted notice. No match sends
   nothing.
4. A failed read logs the status only, and on Mondays also emails that the check
   is broken, so it cannot fail silently for long. Logs carry no titles,
   addresses, keys, or exception text.
5. Remove the GitHub workflow; copy the script into the collector image; tests
   with synthetic text and no network; update README, AGENTS, tasks.

Deploying redeploys `sv-smoke`, so it waits for the owner and happens after
4 PM ET. Whether S&P blocks Hostless is unknown until the first run; if it does,
the log says 403 and the fallback is a scheduled task on the owner's PC.

Out of scope: drafting the pin (needs the private list; on request).
Known gap: a change announced without "S&P 500" in its title is not caught.
