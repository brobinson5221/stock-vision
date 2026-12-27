-- Recent and announced stock splits for the owner-only screener, from Alpaca: one row
-- holding the fetched list. The two recap emails also restate the older price across a
-- split, so it does not show as a huge drop. Apply outside market hours.
begin;

create table private_prices.splits (
    only_row boolean primary key default true check (only_row),
    rows jsonb not null,
    fetched_at timestamptz not null default now()
);
alter table private_prices.splits enable row level security;
grant select, insert, update on private_prices.splits to stock_vision_publish_owner;
create policy publish_owner_splits on private_prices.splits
    to stock_vision_publish_owner using (true) with check (true);
grant select on private_prices.splits to authenticated;
create policy owner_reads_splits on private_prices.splits
    for select to authenticated using (private_prices.is_owner());

create view public.private_splits with (security_invoker = true) as
select rows, fetched_at from private_prices.splits;
revoke all on public.private_splits from public, anon, authenticated;
grant select on public.private_splits to authenticated;

grant stock_vision_publish_owner to current_user;
grant create on schema private_prices to stock_vision_publish_owner;

create function private_prices.publish_splits(payload jsonb)
returns text
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
    item jsonb;
begin
    -- Checked here so a cast or constraint error never puts a ticker in error text.
    if coalesce(jsonb_typeof(payload) <> 'array', true) then
        raise exception 'invalid splits payload' using errcode = '22023';
    end if;
    for item in select value from jsonb_array_elements(payload) loop
        if coalesce(jsonb_typeof(item) <> 'object'
            or (select count(*) from jsonb_object_keys(item)) <> 4
            or not item ?& array['symbol', 'ex_date', 'old_rate', 'new_rate']
            or not (item ->> 'symbol') ~ '^[A-Z][A-Z0-9.-]*$'
            or not (item ->> 'ex_date') ~ '^\d{4}-\d{2}-\d{2}$'
            or jsonb_typeof(item -> 'old_rate') <> 'number'
            or jsonb_typeof(item -> 'new_rate') <> 'number', true) then
            raise exception 'invalid splits row' using errcode = '22023';
        end if;
        -- Separate, so the casts only ever see numbers.
        if (item ->> 'old_rate')::numeric <= 0 or (item ->> 'new_rate')::numeric <= 0 then
            raise exception 'invalid splits row' using errcode = '22023';
        end if;
    end loop;

    insert into private_prices.splits (rows) values (payload)
    on conflict (only_row) do update set rows = excluded.rows, fetched_at = now();
    return 'published';
end;
$$;

revoke all on function private_prices.publish_splits(jsonb) from public;
grant execute on function private_prices.publish_splits(jsonb) to stock_vision_writer;
alter function private_prices.publish_splits(jsonb) owner to stock_vision_publish_owner;

-- What one share's price before the splits in (after_day, through_day] is worth after them.
create function private_prices.split_factor(ticker text, after_day date, through_day date)
returns numeric
language sql
stable
set search_path = pg_catalog
as $$
    select coalesce(exp(sum(ln((item ->> 'old_rate')::numeric / (item ->> 'new_rate')::numeric))), 1)
    from private_prices.splits, jsonb_array_elements(splits.rows) as item
    where item ->> 'symbol' = ticker
        and (item ->> 'ex_date')::date > after_day
        and (item ->> 'ex_date')::date <= through_day;
$$;

revoke all on function private_prices.split_factor(text, date, date) from public;
alter function private_prices.split_factor(text, date, date) owner to stock_vision_publish_owner;

-- Replacing keeps each function's owner and grants; only its owner may replace it.
set local role stock_vision_publish_owner;

create or replace function private_prices.weekend_recap(first_day date, last_day date)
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
    moves as (
        select now_item ->> 'symbol' as symbol,
            (now_item ->> 'close')::numeric as close,
            round(((now_item ->> 'close')::numeric / ((then_item ->> 'close')::numeric
                -- A split between the two days: restate the older price in today's shares.
                * private_prices.split_factor(
                    now_item ->> 'symbol', base_day.session_date, latest.session_date))
                - 1) * 100, 2) as change
        from latest
        cross join prior as base_day
        cross join lateral jsonb_array_elements(latest.rows) as now_item
        join lateral jsonb_array_elements(base_day.rows) as then_item
            on then_item ->> 'symbol' = now_item ->> 'symbol'
        where jsonb_typeof(now_item -> 'close') = 'number'
            and jsonb_typeof(then_item -> 'close') = 'number'
            and (then_item ->> 'close')::numeric > 0
    )
    select jsonb_build_object(
        'session_date', (select session_date from latest),
        'prior_date', (select session_date from prior),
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
        )
    )::text;
$$;

create or replace function private_prices.monthly_recap(first_day date, last_day date)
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
            round(((now_item ->> 'close')::numeric / ((then_item ->> 'close')::numeric
                -- A split between the two days: restate the older price in today's shares.
                * private_prices.split_factor(
                    now_item ->> 'symbol', base_day.session_date, latest.session_date))
                - 1) * 100, 2) as change
        from latest
        cross join base as base_day
        cross join lateral jsonb_array_elements(latest.rows) as now_item
        join lateral jsonb_array_elements(base_day.rows) as then_item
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

reset role;
revoke stock_vision_publish_owner from current_user;
revoke create on schema private_prices from stock_vision_publish_owner;
commit;
