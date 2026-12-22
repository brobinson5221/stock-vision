# Price class-share tickers

The collector asks Public for class shares with a hyphen, which Public does not
know, so those tickers never get a price. The data-quality record has counted
them as `never_priced` since the first stored session.

1. In `fetch` (`scripts/public_bars.py`), ask Public with a period in place of
   the hyphen. Bars stay keyed by the hyphen form the manifest, storage, names,
   and fundamentals use.
2. Test the request path and the output key through the existing offline SDK test.

Edge cases: a ticker without a hyphen is unchanged; a manifest ticker written
with a period already works. Only `fetch` calls Public for bars.

Before the pull request is ready, run the changed collector on the owner's PC,
unpublished, for the affected tickers: each must return a bar under its manifest
key, because one rejected request would fail every sweep.

Acceptance: after a redeploy, the latest stored snapshot of the first full
session has a current-session close for every class share, and that day's record
shows `never_priced: 0`.

Checked read only on December 22: Public's instrument lookup knows the period
form and answers "Instrument not found" to the hyphen form.

Codex's plan review (one round) asked for both checks above.
