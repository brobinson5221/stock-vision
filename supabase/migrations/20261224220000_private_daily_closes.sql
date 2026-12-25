-- For the owner-only backtest, one row per stored session, newest 63 (about 90 days): each
-- symbol's price at that session's last sweep, left out when its bar was over 5 minutes old.
-- Only those sweeps' rows are unpacked, so the cost stops growing at 63. The caller's row
-- security on the snapshot table applies.
create view public.private_daily_closes with (security_invoker = true) as
with days as (
    select session_date, max(cutoff) as cutoff
    from private_prices.snapshot
    group by session_date
    order by session_date desc
    limit 63
)
select days.session_date, days.cutoff,
    coalesce((
        select jsonb_object_agg(item ->> 'symbol', item -> 'close')
        from jsonb_array_elements(sweep.rows) as item
        where jsonb_typeof(item -> 'close') = 'number'
            and (item ->> 'bar_end')::timestamptz >= days.cutoff - interval '5 minutes'
    ), '{}') as closes
from days
join private_prices.snapshot as sweep on sweep.cutoff = days.cutoff;

revoke all on public.private_daily_closes from public, anon, authenticated;
grant select on public.private_daily_closes to authenticated;
