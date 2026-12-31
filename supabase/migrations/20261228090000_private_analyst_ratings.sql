-- Up to four months of analyst buy, hold and sell counts per ticker for the
-- owner-only stock page. The writer upserts rows, asks which tickers are the
-- longest unfetched, and reads no counts back. Apply outside market hours.
begin;

create table private_prices.analyst_ratings (
    symbol text primary key check (symbol ~ '^[A-Z][A-Z0-9.-]*$'),
    months jsonb not null,
    fetched_at timestamptz not null default now()
);
alter table private_prices.analyst_ratings enable row level security;
grant select, insert, update, delete on private_prices.analyst_ratings
    to stock_vision_publish_owner;
create policy publish_owner_analyst_ratings on private_prices.analyst_ratings
    to stock_vision_publish_owner using (true) with check (true);
grant select on private_prices.analyst_ratings to authenticated;
create policy owner_reads_analyst_ratings on private_prices.analyst_ratings
    for select to authenticated using (private_prices.is_owner());

create view public.private_analyst_ratings with (security_invoker = true) as
select symbol, months, fetched_at from private_prices.analyst_ratings;
revoke all on public.private_analyst_ratings from public, anon, authenticated;
grant select on public.private_analyst_ratings to authenticated;

grant stock_vision_publish_owner to current_user;
grant create on schema private_prices to stock_vision_publish_owner;

create function private_prices.stale_analyst_symbols(wanted integer)
returns text
language sql
stable
security definer
set search_path = pg_catalog
as $$
    select coalesce(jsonb_agg(symbol), '[]'::jsonb)::text
    from (
        select item ->> 'symbol' as symbol
        from (select rows from private_prices.snapshot order by cutoff desc limit 1) as newest
        cross join jsonb_array_elements(newest.rows) as item
        left join private_prices.analyst_ratings as stored on stored.symbol = item ->> 'symbol'
        order by stored.fetched_at nulls first, item ->> 'symbol'
        limit greatest(wanted, 0)
    ) as stale;
$$;

create function private_prices.publish_analyst_ratings(payload jsonb)
returns text
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
    entry jsonb;
    month jsonb;
    previous_symbol text := '';
    previous_period text;
begin
    perform pg_advisory_xact_lock(hashtext('stock_vision_publish_analyst_ratings'));
    if coalesce(jsonb_typeof(payload) <> 'array' or jsonb_array_length(payload) = 0, true) then
        raise exception 'invalid analyst payload' using errcode = '22023';
    end if;
    -- Checked here so a constraint error never puts a ticker in error text.
    for entry in select value from jsonb_array_elements(payload) loop
        if coalesce(jsonb_typeof(entry) <> 'object'
            or (select count(*) from jsonb_object_keys(entry)) <> 2
            or jsonb_typeof(entry -> 'symbol') <> 'string'
            or not (entry ->> 'symbol') ~ '^[A-Z][A-Z0-9.-]*$'
            or (entry ->> 'symbol') collate "C" <= previous_symbol collate "C"
            or jsonb_typeof(entry -> 'months') <> 'array', true) then
            raise exception 'invalid row or unsorted symbol' using errcode = '22023';
        end if;
        if jsonb_array_length(entry -> 'months') > 4 then
            raise exception 'too many months' using errcode = '22023';
        end if;
        previous_symbol := entry ->> 'symbol';
        previous_period := '9999-99-99';
        for month in select value from jsonb_array_elements(entry -> 'months') loop
            if coalesce(jsonb_typeof(month) <> 'object'
                or (select count(*) from jsonb_object_keys(month)) <> 4
                or jsonb_typeof(month -> 'period') <> 'string'
                or not (month ->> 'period') ~ '^\d{4}-\d{2}-\d{2}$'
                or (month ->> 'period') >= previous_period
                or jsonb_typeof(month -> 'buy') <> 'number'
                or jsonb_typeof(month -> 'hold') <> 'number'
                or jsonb_typeof(month -> 'sell') <> 'number'
                or not (month ->> 'buy') ~ '^\d{1,5}$'
                or not (month ->> 'hold') ~ '^\d{1,5}$'
                or not (month ->> 'sell') ~ '^\d{1,5}$', true) then
                raise exception 'invalid month' using errcode = '22023';
            end if;
            previous_period := month ->> 'period';
        end loop;
    end loop;

    -- A symbol left out of the payload keeps its row and date; only symbols that
    -- left the newest snapshot are dropped.
    delete from private_prices.analyst_ratings where symbol not in (
        select item ->> 'symbol'
        from (select rows from private_prices.snapshot order by cutoff desc limit 1) as newest,
            jsonb_array_elements(newest.rows) as item
    );
    -- An empty answer records the visit and never erases stored months.
    insert into private_prices.analyst_ratings as stored (symbol, months)
    select symbol, months from jsonb_to_recordset(payload) as incoming(symbol text, months jsonb)
    on conflict (symbol) do update set
        months = case
            when excluded.months = '[]'::jsonb then stored.months
            else excluded.months
        end,
        fetched_at = now();
    return 'published';
end;
$$;

revoke all on function private_prices.stale_analyst_symbols(integer) from public;
revoke all on function private_prices.publish_analyst_ratings(jsonb) from public;
grant execute on function private_prices.stale_analyst_symbols(integer) to stock_vision_writer;
grant execute on function private_prices.publish_analyst_ratings(jsonb) to stock_vision_writer;
alter function private_prices.stale_analyst_symbols(integer) owner to stock_vision_publish_owner;
alter function private_prices.publish_analyst_ratings(jsonb) owner to stock_vision_publish_owner;

revoke stock_vision_publish_owner from current_user;
revoke create on schema private_prices from stock_vision_publish_owner;
commit;
