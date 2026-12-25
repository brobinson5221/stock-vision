-- For the owner-only "past hour" list: the latest session's stored sweep closest to one hour
-- before the latest sweep, no more than 10 minutes off. One row once anything is stored; cutoff
-- and rows are null when no sweep is that close. The caller's row security applies.
create view public.private_hour_baseline with (security_invoker = true) as
with latest as (
    select session_date, cutoff from private_prices.snapshot order by cutoff desc limit 1
)
select latest.session_date, latest.cutoff as latest_cutoff, started.cutoff, started.rows
from latest
left join lateral (
    select sweep.cutoff, sweep.rows
    from private_prices.snapshot as sweep
    where sweep.session_date = latest.session_date
        and sweep.cutoff between latest.cutoff - interval '70 minutes'
            and latest.cutoff - interval '50 minutes'
    order by abs(extract(epoch from sweep.cutoff - (latest.cutoff - interval '60 minutes'))),
        sweep.cutoff
    limit 1
) as started on true;

revoke all on public.private_hour_baseline from public, anon, authenticated;
grant select on public.private_hour_baseline to authenticated;
