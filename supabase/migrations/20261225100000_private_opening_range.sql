-- For the owner-only "first half-hour breakouts" list: each symbol's lowest and highest price in the
-- latest session's sweeps up to 10:00 New York time, and how many it has there. A sweep's old bar
-- does not count. The caller's row security applies.
create view public.private_opening_range with (security_invoker = true) as
with latest as (
    select max(session_date) as session_date from private_prices.snapshot
)
select latest.session_date,
    item ->> 'symbol' as symbol,
    min((item ->> 'close')::numeric) as low,
    max((item ->> 'close')::numeric) as high,
    count(*) as prices
from latest
join private_prices.snapshot as sweep
    on sweep.session_date = latest.session_date
    and sweep.cutoff <= (latest.session_date + time '10:00') at time zone 'America/New_York'
cross join lateral jsonb_array_elements(sweep.rows) as item
where jsonb_typeof(item -> 'close') = 'number'
    and (item ->> 'bar_end')::timestamptz >= sweep.cutoff - interval '5 minutes'
group by latest.session_date, item ->> 'symbol';

revoke all on public.private_opening_range from public, anon, authenticated;
grant select on public.private_opening_range to authenticated;
