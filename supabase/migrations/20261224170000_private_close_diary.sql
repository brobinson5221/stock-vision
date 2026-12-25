-- The close diary: a short template summary of how each session ended, kept after the
-- week-long snapshot pruning. The database writes it as a late sweep is stored, so the
-- collector does nothing new. Apply outside market hours.
begin;

create table private_prices.close_diary (
    session_date date primary key,
    summary text not null
);
alter table private_prices.close_diary enable row level security;

grant select, insert, update on private_prices.close_diary to stock_vision_publish_owner;
create policy publish_owner_close_diary on private_prices.close_diary
    to stock_vision_publish_owner using (true) with check (true);
grant select on private_prices.close_diary to authenticated;
create policy owner_reads_close_diary on private_prices.close_diary
    for select to authenticated using (private_prices.is_owner());

create function private_prices.write_close_diary()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
    with prior as (
        select session_date, cutoff, rows from private_prices.snapshot
        where session_date < new.session_date order by cutoff desc limit 1
    ),
    -- Only prices from the last five minutes of each sweep count, as on the screen.
    -- shortcut: a split shows as a large fall, adjust if the collector ever learns of splits.
    moves as (
        select now_item ->> 'symbol' as symbol,
            round(((now_item ->> 'close')::numeric / (then_item ->> 'close')::numeric - 1) * 100, 2)
                as change
        from prior
        cross join lateral jsonb_array_elements(new.rows) as now_item
        join lateral jsonb_array_elements(prior.rows) as then_item
            on then_item ->> 'symbol' = now_item ->> 'symbol'
        where jsonb_typeof(now_item -> 'close') = 'number'
            and jsonb_typeof(then_item -> 'close') = 'number'
            and (now_item ->> 'bar_end')::timestamptz >= new.cutoff - interval '5 minutes'
            and (then_item ->> 'bar_end')::timestamptz >= prior.cutoff - interval '5 minutes'
    )
    insert into private_prices.close_diary (session_date, summary)
    select new.session_date, format(
        'At %s ET, %s of %s stocks were up, %s down and %s unchanged since %s ET. '
            || 'The median move was %s%%.%s%s',
        to_char(new.cutoff at time zone 'America/New_York', 'FMHH12:MI AM'),
        count(*) filter (where change > 0), count(*),
        count(*) filter (where change < 0), count(*) filter (where change = 0),
        (select to_char(cutoff at time zone 'America/New_York', 'Dy Mon FMDD, FMHH12:MI AM')
            from prior),
        to_char(percentile_cont(0.5) within group (order by change), 'FMSG999990.00'),
        ' Biggest rises: ' || (
            select string_agg(symbol || ' ' || to_char(change, 'FMSG999990.00') || '%', ', '
                order by change desc, symbol)
            from (select * from moves where change > 0 order by change desc, symbol limit 3) as top
        ) || '.',
        ' Biggest falls: ' || (
            select string_agg(symbol || ' ' || to_char(change, 'FMSG999990.00') || '%', ', '
                order by change, symbol)
            from (select * from moves where change < 0 order by change, symbol limit 3) as top
        ) || '.'
    )
    from moves
    having count(*) > 0
    on conflict (session_date) do update set summary = excluded.summary;
    return null;
exception when others then
    -- The diary must never cost a price sweep.
    raise warning 'close diary skipped: %', sqlstate;
    return null;
end;
$$;
revoke all on function private_prices.write_close_diary() from public;

-- The last 15 minutes, so a failed final sweep still leaves an entry; the newest one wins.
create trigger write_close_diary
    after insert on private_prices.snapshot
    for each row when (new.cutoff >= new.session_close - interval '15 minutes')
    execute function private_prices.write_close_diary();

create view public.private_close_diary with (security_invoker = true) as
select session_date, summary
from private_prices.close_diary
order by session_date desc
limit 60;

revoke all on public.private_close_diary from public, anon, authenticated;
grant select on public.private_close_diary to authenticated;
commit;
