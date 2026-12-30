-- Last prices of sessions from before the sweeps were stored, loaded once by
-- scripts/load_past_closes.py. The daily history view reads them beside the sweeps and still
-- shows the newest 63 sessions. A session's own sweeps win; a loaded row stands in only for
-- a session with no sweeps, or whose sweeps stopped before its close. Nothing prunes the
-- table: a row is about 8 KB. Apply outside market hours.
begin;

create table private_prices.past_close (
    session_date date primary key,
    cutoff timestamptz not null,
    closes jsonb not null check (jsonb_typeof(closes) = 'object')
);
alter table private_prices.past_close enable row level security;
grant select on private_prices.past_close to authenticated;
create policy owner_reads_past_close on private_prices.past_close
    for select to authenticated using (private_prices.is_owner());

-- CREATE OR REPLACE keeps the view's grants.
create or replace view public.private_daily_closes with (security_invoker = true) as
with swept as (
    select session_date, max(cutoff) as cutoff, max(session_close) as session_close
    from private_prices.snapshot
    group by session_date
),
days as (
    select session_date, swept.cutoff as sweep_cutoff, past.cutoff as past_cutoff,
        past.closes as past_closes,
        past.session_date is not null and (
            swept.cutoff is null or swept.cutoff < swept.session_close - interval '5 minutes'
        ) as loaded
    from swept
    full join private_prices.past_close as past using (session_date)
    order by session_date desc
    limit 63
)
select days.session_date,
    case when days.loaded then days.past_cutoff else days.sweep_cutoff end as cutoff,
    case when days.loaded then days.past_closes else coalesce((
        select jsonb_object_agg(item ->> 'symbol', item -> 'close')
        from jsonb_array_elements(sweep.rows) as item
        where jsonb_typeof(item -> 'close') = 'number'
            and (item ->> 'bar_end')::timestamptz >= days.sweep_cutoff - interval '5 minutes'
    ), '{}') end as closes
from days
left join private_prices.snapshot as sweep
    on sweep.cutoff = days.sweep_cutoff and not days.loaded;

commit;
