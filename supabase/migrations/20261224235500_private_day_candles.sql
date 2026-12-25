-- Half-hour candles of the latest stored session for the owner-only stock page,
-- built from the collected five-minute closes. Apply outside market hours.
begin;

create view public.private_day_candles with (security_invoker = true) as
with latest as (
    select max(session_date) as session_date from private_prices.snapshot
),
-- A stale bar is carried into later sweeps, so each bar counts once.
bars as (
    select distinct item ->> 'symbol' as symbol,
        sweeps.session_date,
        sweeps.session_open,
        (item ->> 'bar_end')::timestamptz as bar_end,
        (item ->> 'close')::numeric as close
    from private_prices.snapshot as sweeps
    join latest using (session_date)
    cross join lateral jsonb_array_elements(sweeps.rows) as item
    where jsonb_typeof(item -> 'close') = 'number'
),
-- Slot 0 ends with the bar that closes 30 minutes after the open.
slotted as (
    select *, floor((extract(epoch from bar_end - session_open) - 1) / 1800)::integer as slot
    from bars
)
select symbol, session_date, slot,
    min(session_open) + slot * interval '30 minutes' as starts_at,
    (array_agg(close order by bar_end))[1] as open,
    max(close) as high,
    min(close) as low,
    (array_agg(close order by bar_end desc))[1] as close
from slotted
group by symbol, session_date, slot;

revoke all on public.private_day_candles from public, anon, authenticated;
grant select on public.private_day_candles to authenticated;

commit;
