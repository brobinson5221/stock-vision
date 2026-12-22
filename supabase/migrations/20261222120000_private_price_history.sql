-- Price history for the owner-only sparklines, one row per symbol: every stored close of the
-- latest session, and the last five stored sessions at each half hour and each session's last
-- sweep. week_days numbers each week value's session, 1 for the latest. The caller's row
-- security on the snapshot table applies.
create view public.private_price_history with (security_invoker = true) as
with sweeps as (
    select session_date, cutoff, rows,
        dense_rank() over (order by session_date desc) as back,
        row_number() over (partition by session_date order by cutoff desc) as from_last
    from private_prices.snapshot
),
points as (
    select sweeps.session_date, sweeps.cutoff, sweeps.back,
        extract(minute from sweeps.cutoff) in (0, 30) or sweeps.from_last = 1 as in_week,
        item ->> 'symbol' as symbol,
        (item ->> 'close')::numeric as close
    from sweeps
    cross join lateral jsonb_array_elements(sweeps.rows) as item
    where sweeps.back <= 5 and jsonb_typeof(item -> 'close') = 'number'
)
select symbol,
    (select max(session_date) from private_prices.snapshot) as session_date,
    coalesce(jsonb_agg(close order by cutoff) filter (where back = 1), '[]') as today,
    coalesce(jsonb_agg(close order by cutoff) filter (where in_week), '[]') as week,
    coalesce(jsonb_agg(back order by cutoff) filter (where in_week), '[]') as week_days
from points
group by symbol;

revoke all on public.private_price_history from public, anon, authenticated;
grant select on public.private_price_history to authenticated;
