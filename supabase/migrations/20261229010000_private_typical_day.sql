-- Each stock's average day for the owner-only stock page: the percent from the 9:35 price at
-- each half hour and at 3:55 PM, the last stored sweep. Only full 6.5-hour sessions count, and a
-- stock's day only with all 14 fresh prices, so every mark rests on the same days.
-- The caller's row security applies. Apply outside market hours.
begin;

create view public.private_typical_day with (security_invoker = true) as
with marked as (
    select session_date, cutoff, rows,
        case
            when cutoff = session_open + interval '5 minutes' then 0
            when cutoff = session_close - interval '5 minutes' then 13
            when cutoff < session_close - interval '5 minutes'
                and mod(extract(epoch from cutoff - session_open), 1800) = 0
                then (extract(epoch from cutoff - session_open) / 1800)::integer
        end as mark
    from private_prices.snapshot
    where cutoff >= (select max(cutoff) from private_prices.snapshot) - interval '90 days'
        and session_close - session_open = interval '6 hours 30 minutes'
),
prices as (
    select item ->> 'symbol' as symbol, session_date, mark,
        (item ->> 'close')::numeric as close
    from marked
    cross join lateral jsonb_array_elements(marked.rows) as item
    where mark is not null and jsonb_typeof(item -> 'close') = 'number'
        -- A sweep's old bar does not count.
        and (item ->> 'bar_end')::timestamptz >= cutoff - interval '5 minutes'
),
days as (
    select symbol, mark, close,
        count(*) over day as marks,
        max(close) filter (where mark = 0) over day as first
    from prices
    window day as (partition by symbol, session_date)
)
select symbol, mark, count(*)::integer as days,
    round(avg((close / first - 1) * 100), 4) as move
from days
where marks = 14
group by symbol, mark;

revoke all on public.private_typical_day from public, anon, authenticated;
grant select on public.private_typical_day to authenticated;

commit;
