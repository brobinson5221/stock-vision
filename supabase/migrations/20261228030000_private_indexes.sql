-- The three index funds' day move for the owner-only screener, from Alpaca: one row
-- holding the newest fetch. Apply outside market hours.
begin;

create table private_prices.indexes (
    only_row boolean primary key default true check (only_row),
    rows jsonb not null,
    fetched_at timestamptz not null default now()
);
alter table private_prices.indexes enable row level security;
grant select, insert, update on private_prices.indexes to stock_vision_publish_owner;
create policy publish_owner_indexes on private_prices.indexes
    to stock_vision_publish_owner using (true) with check (true);
grant select on private_prices.indexes to authenticated;
create policy owner_reads_indexes on private_prices.indexes
    for select to authenticated using (private_prices.is_owner());

create view public.private_indexes with (security_invoker = true) as
select rows, fetched_at from private_prices.indexes;
revoke all on public.private_indexes from public, anon, authenticated;
grant select on public.private_indexes to authenticated;

grant stock_vision_publish_owner to current_user;
grant create on schema private_prices to stock_vision_publish_owner;

create function private_prices.publish_indexes(payload jsonb)
returns text
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
    item jsonb;
begin
    -- Checked here so a cast or constraint error never puts a value in error text.
    if coalesce(jsonb_typeof(payload) <> 'array', true) then
        raise exception 'invalid indexes payload' using errcode = '22023';
    end if;
    if jsonb_array_length(payload) <> 3 then
        raise exception 'invalid indexes payload' using errcode = '22023';
    end if;
    for item in select value from jsonb_array_elements(payload) loop
        if coalesce(jsonb_typeof(item) <> 'object'
            or (select count(*) from jsonb_object_keys(item)) <> 5
            or not item ?& array['symbol', 'price', 'previous', 'day', 'as_of']
            or not (item ->> 'symbol') in ('SPY', 'QQQ', 'DIA')
            or jsonb_typeof(item -> 'price') <> 'number'
            or jsonb_typeof(item -> 'previous') <> 'number'
            or not (item ->> 'day') ~ '^\d{4}-\d{2}-\d{2}$'
            or not (item ->> 'as_of') ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(Z|[+-]\d{2}:\d{2})$', true) then
            raise exception 'invalid indexes row' using errcode = '22023';
        end if;
        -- Separate, so the casts only ever see numbers.
        if (item ->> 'price')::numeric <= 0 or (item ->> 'previous')::numeric <= 0 then
            raise exception 'invalid indexes row' using errcode = '22023';
        end if;
    end loop;
    if (select count(distinct value ->> 'symbol') from jsonb_array_elements(payload)) <> 3 then
        raise exception 'invalid indexes payload' using errcode = '22023';
    end if;

    insert into private_prices.indexes (rows) values (payload)
    on conflict (only_row) do update set rows = excluded.rows, fetched_at = now();
    return 'published';
end;
$$;

revoke all on function private_prices.publish_indexes(jsonb) from public;
grant execute on function private_prices.publish_indexes(jsonb) to stock_vision_writer;
alter function private_prices.publish_indexes(jsonb) owner to stock_vision_publish_owner;

revoke stock_vision_publish_owner from current_user;
revoke create on schema private_prices from stock_vision_publish_owner;
commit;
