-- For the owner-only unusual-move flag, one row per symbol: the latest sweep's change from the
-- one before it (percent), and the median absolute 5-minute change over the earlier pairs of the
-- last five stored sessions. A pair stays in one session, its cutoffs 3 to 7 minutes apart, so a
-- missed sweep is not a 5-minute move, and both bars are recent. The caller's row security on
-- the snapshot table applies.
create view public.private_move_baselines with (security_invoker = true) as
with latest as (
    select max(cutoff) as cutoff from private_prices.snapshot
),
sweeps as (
    select session_date, cutoff, rows,
        dense_rank() over (order by session_date desc) as back
    from private_prices.snapshot
    -- Five sessions always fit in 14 days, so older stored sessions are never read.
    where cutoff >= (select cutoff from latest) - interval '14 days'
),
points as (
    select sweeps.session_date, sweeps.cutoff,
        item ->> 'symbol' as symbol,
        (item ->> 'close')::numeric as close
    from sweeps
    cross join lateral jsonb_array_elements(sweeps.rows) as item
    where sweeps.back <= 5 and jsonb_typeof(item -> 'close') = 'number'
        and (item ->> 'bar_end')::timestamptz >= sweeps.cutoff - interval '5 minutes'
),
pairs as (
    select symbol, cutoff,
        (close / lag(close) over earlier - 1) * 100 as move,
        cutoff - lag(cutoff) over earlier as apart
    from points
    window earlier as (partition by symbol, session_date order by cutoff)
)
select pairs.symbol, latest.cutoff,
    (max(move) filter (where pairs.cutoff = latest.cutoff))::double precision as move,
    percentile_cont(0.5) within group (order by abs(move)::double precision)
        filter (where pairs.cutoff < latest.cutoff) as usual,
    count(*) filter (where pairs.cutoff < latest.cutoff) as samples
from pairs
cross join latest
where apart between interval '3 minutes' and interval '7 minutes'
group by pairs.symbol, latest.cutoff;

revoke all on public.private_move_baselines from public, anon, authenticated;
grant select on public.private_move_baselines to authenticated;
