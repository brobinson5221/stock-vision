-- The monthly recap email's moves: the month's last stored sweep against the last one stored
-- before the month, or, while history starts inside the month, against the month's first stored
-- session. The writer gets only dates, totals, five moves each way, and three sector medians;
-- it still cannot read any table. Apply outside market hours.
begin;

grant stock_vision_publish_owner to current_user;
grant create on schema private_prices to stock_vision_publish_owner;

grant select on private_prices.reference to stock_vision_publish_owner;
create policy publish_owner_reads_reference on private_prices.reference
    for select to stock_vision_publish_owner using (true);

create function private_prices.monthly_recap(first_day date, last_day date)
returns text
language sql
stable
security definer
set search_path = pg_catalog
as $$
    with latest as (
        select session_date, rows from private_prices.snapshot
        where session_date between first_day and last_day order by cutoff desc limit 1
    ),
    prior as (
        select session_date, rows from private_prices.snapshot
        where session_date < first_day order by cutoff desc limit 1
    ),
    first_stored as (
        select session_date, rows from private_prices.snapshot
        where session_date between first_day and last_day
        order by session_date, cutoff desc limit 1
    ),
    base as (
        select session_date, rows from prior
        union all
        select session_date, rows from first_stored
        where not exists (select 1 from prior)
            and session_date < (select session_date from latest)
    ),
    moves as (
        select now_item ->> 'symbol' as symbol,
            (now_item ->> 'close')::numeric as close,
            round(((now_item ->> 'close')::numeric / (then_item ->> 'close')::numeric - 1) * 100, 2)
                as change
        from latest
        cross join base
        cross join lateral jsonb_array_elements(latest.rows) as now_item
        join lateral jsonb_array_elements(base.rows) as then_item
            on then_item ->> 'symbol' = now_item ->> 'symbol'
        where jsonb_typeof(now_item -> 'close') = 'number'
            and jsonb_typeof(then_item -> 'close') = 'number'
            and (then_item ->> 'close')::numeric > 0
    ),
    sectors as (
        select reference.sector,
            round(percentile_cont(0.5) within group (order by moves.change)::numeric, 2) as change
        from moves
        join private_prices.reference as reference using (symbol)
        group by reference.sector
    )
    select jsonb_build_object(
        'start_date', (select session_date from base),
        'end_date', (select session_date from latest),
        'stored_days', (
            select count(distinct session_date) from private_prices.snapshot
            where session_date between first_day and last_day
        ),
        'up', (select count(*) from moves where change > 0),
        'down', (select count(*) from moves where change < 0),
        'unchanged', (select count(*) from moves where change = 0),
        'gainers', (
            select coalesce(jsonb_agg(to_jsonb(top) order by change desc, symbol), '[]')
            from (select * from moves where change > 0 order by change desc, symbol limit 5) as top
        ),
        'losers', (
            select coalesce(jsonb_agg(to_jsonb(top) order by change, symbol), '[]')
            from (select * from moves where change < 0 order by change, symbol limit 5) as top
        ),
        'sectors', (
            select coalesce(jsonb_agg(to_jsonb(top) order by change desc, sector), '[]')
            from (select * from sectors order by change desc, sector limit 3) as top
        )
    )::text;
$$;

revoke all on function private_prices.monthly_recap(date, date) from public;
grant execute on function private_prices.monthly_recap(date, date) to stock_vision_writer;
alter function private_prices.monthly_recap(date, date) owner to stock_vision_publish_owner;

revoke stock_vision_publish_owner from current_user;
revoke create on schema private_prices from stock_vision_publish_owner;
commit;
