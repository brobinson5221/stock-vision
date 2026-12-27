-- Stocks whose close differed from the second price source at their latest check.
-- Its own table and function, so it can be applied before or after any other migration.
-- Apply outside market hours.
begin;

create table private_prices.price_doubt (
    symbol text primary key check (symbol ~ '^[A-Z][A-Z0-9.-]*$'),
    bar_start timestamptz not null
);
alter table private_prices.price_doubt enable row level security;

grant select, insert, update, delete on private_prices.price_doubt to stock_vision_publish_owner;
create policy publish_owner_price_doubt on private_prices.price_doubt
    to stock_vision_publish_owner using (true) with check (true);

grant select on private_prices.price_doubt to authenticated;
create policy owner_reads_price_doubt on private_prices.price_doubt
    for select to authenticated using (private_prices.is_owner());

grant stock_vision_publish_owner to current_user;
grant create on schema private_prices to stock_vision_publish_owner;

create function private_prices.publish_price_check(payload jsonb)
returns text
language plpgsql
security definer
set search_path = pg_catalog
as $$
begin
    -- Checked here so a constraint error never puts a ticker in error text.
    -- coalesce: a NULL argument must be rejected, not skip the test.
    if coalesce(jsonb_typeof(payload) <> 'array'
        or exists (
            select 1 from jsonb_array_elements(payload) as item
            where jsonb_typeof(item.value) <> 'object'
                or coalesce(item.value ->> 'symbol', '') !~ '^[A-Z][A-Z0-9.-]*$'
                or coalesce(jsonb_typeof(item.value -> 'bar_start'), '') <> 'string'
                or coalesce(jsonb_typeof(item.value -> 'differs'), '') <> 'boolean'
        ), true) then
        raise exception 'invalid price check' using errcode = '22023';
    end if;
    -- An agreeing check clears the mark, unless the mark is from a later minute.
    delete from private_prices.price_doubt as stored
    using jsonb_to_recordset(payload) as item(symbol text, bar_start timestamptz, differs boolean)
    where stored.symbol = item.symbol and not item.differs and item.bar_start >= stored.bar_start;
    insert into private_prices.price_doubt as stored (symbol, bar_start)
    select item.symbol, item.bar_start
    from jsonb_to_recordset(payload) as item(symbol text, bar_start timestamptz, differs boolean)
    where item.differs
    on conflict (symbol) do update set bar_start = excluded.bar_start
        where excluded.bar_start > stored.bar_start;
    return 'stored';
end;
$$;

revoke all on function private_prices.publish_price_check(jsonb) from public;
grant execute on function private_prices.publish_price_check(jsonb) to stock_vision_writer;
alter function private_prices.publish_price_check(jsonb) owner to stock_vision_publish_owner;

revoke stock_vision_publish_owner from current_user;
revoke create on schema private_prices from stock_vision_publish_owner;

create view public.private_price_doubts with (security_invoker = true) as
select symbol, bar_start from private_prices.price_doubt;

revoke all on public.private_price_doubts from public, anon, authenticated;
grant select on public.private_price_doubts to authenticated;
commit;
