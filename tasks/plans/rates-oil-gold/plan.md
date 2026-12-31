# Rates, oil and gold (idea 75)

A second row under the [index strip](../index-strip/plan.md) shows what three
funds have done since the previous close.

## Source, checked December 28, 2026

The same Alpaca request and terms as the index strip: personal, non-commercial
use, shown only on the private page. A read with the owner's free paper account
on the delayed feed returned all three funds.

| Shown as | Fund | Why it is only a stand-in |
| --- | --- | --- |
| Treasury bond fund | TLT | Holds long Treasury bonds; its price falls when long rates rise. It is not a rate. |
| Oil fund | USO | Holds oil futures, so it can drift from the price of a barrel. |
| Gold fund | GLD | Holds gold; its share price is not the price of an ounce. |

Actual rates from the US Treasury's daily table would be free, but need a second
source, job and table. Add it if the fund stand-in is not enough.

## Build

1. `scripts/publish_indexes.py`: one request for all six funds. The index funds are
   all or nothing; an unreadable outside fund is left out alone.
2. Migration `20261228120000_private_outside_funds.sql`: the same row takes three
   to six funds. Until it is applied, the job stores the index funds only.
3. The strip shows the outside funds in a second row, with a note saying they are
   funds.

## Going live

See the [runbook](../../provider-experiments.md#add-the-rate-oil-and-gold-funds).
