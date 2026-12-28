-- For the owner-only "Gone quiet" view, one row per stored session, newest 25: each symbol's
-- lowest and highest half-hour price and how many it had. These are collected prices, not the
-- exchange's high and low. A bar over 5 minutes old is not counted. The caller's row security
-- on the snapshot table applies.
create view public.private_daily_ranges with (security_invoker = true) as
with days as (
    select session_date, max(cutoff) as cutoff
    from private_prices.snapshot
    group by session_date
    order by session_date desc
    limit 25
),
points as (
    select days.session_date, days.cutoff, item ->> 'symbol' as symbol,
        (item ->> 'close')::numeric as close
    from days
    join private_prices.snapshot as sweep on sweep.session_date = days.session_date
        and (extract(minute from sweep.cutoff) in (0, 30) or sweep.cutoff = days.cutoff)
    cross join lateral jsonb_array_elements(sweep.rows) as item
    where jsonb_typeof(item -> 'close') = 'number'
        and (item ->> 'bar_end')::timestamptz >= sweep.cutoff - interval '5 minutes'
),
ranges as (
    select session_date, cutoff, symbol,
        jsonb_build_array(min(close), max(close), count(*)) as found
    from points
    group by session_date, cutoff, symbol
)
select session_date, cutoff, jsonb_object_agg(symbol, found) as ranges
from ranges
group by session_date, cutoff;

revoke all on public.private_daily_ranges from public, anon, authenticated;
grant select on public.private_daily_ranges to authenticated;
