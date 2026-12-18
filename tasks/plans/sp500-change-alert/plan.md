# Plan: alert when the S&P 500 list changes (item 24)

S&P's site answers GitHub's runners and Hostless with 403, so only the owner's PC
can read it. The owner approved a daily task there.

1. Remove the check from the collector and its image.
2. `scripts/check_sp500_notice.py`, run on the PC, reads the archive page and
   takes S&P 500 change releases from the last 30 days, none before December 5,
   2026. For each link not already in an issue it dispatches
   `.github/workflows/sp500-notice.yml` with `gh`.
3. The workflow opens the issue as GitHub Actions, so GitHub notifies the owner,
   which it would not for an issue their own login created. It takes only an
   `https://press.spglobal.com/` link, or no link to report an unreadable page,
   and passes text as quoted arguments.
4. If the page cannot be read, the script dispatches with no link, and the
   workflow files a "check is not working" issue unless one is open. The script
   waits for each new issue to appear and exits 1 if it does not. Issues are
   assigned to the owner, which notifies them.
5. The runbook registers a daily hidden task with `StartWhenAvailable` that
   fast-forwards its own `main` clone first, as the fundamentals task did.

Known limits: it runs only while the owner is signed in; a PC off for more than
30 days can miss a notice. The pin PR is still drafted on request.
