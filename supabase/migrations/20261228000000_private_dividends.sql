-- Announced cash dividends for the owner-only screener, from Alpaca: one row holding
-- the fetched list. Apply outside market hours.
begin;

create table private_prices.dividends (
    only_row boolean primary key default true check (only_row),
    rows jsonb not null,
    fetched_at timestamptz not null default now()
);
alter table private_prices.dividends enable row level security;
grant select, insert, update on private_prices.dividends to stock_vision_publish_owner;
create policy publish_owner_dividends on private_prices.dividends
    to stock_vision_publish_owner using (true) with check (true);
grant select on private_prices.dividends to authenticated;
create policy owner_reads_dividends on private_prices.dividends
    for select to authenticated using (private_prices.is_owner());

create view public.private_dividends with (security_invoker = true) as
select rows, fetched_at from private_prices.dividends;
revoke all on public.private_dividends from public, anon, authenticated;
grant select on public.private_dividends to authenticated;

grant stock_vision_publish_owner to current_user;
grant create on schema private_prices to stock_vision_publish_owner;

create function private_prices.publish_dividends(payload jsonb)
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
        raise exception 'invalid dividends payload' using errcode = '22023';
    end if;
    -- Hundreds of stocks always have dividends ahead, so an empty list is a fault.
    if jsonb_array_length(payload) = 0 then
        raise exception 'invalid dividends payload' using errcode = '22023';
    end if;
    for item in select value from jsonb_array_elements(payload) loop
        if coalesce(jsonb_typeof(item) <> 'object'
            or (select count(*) from jsonb_object_keys(item)) <> 5
            or not item ?& array['symbol', 'ex_date', 'payable_date', 'rate', 'special']
            or not (item ->> 'symbol') ~ '^[A-Z][A-Z0-9.-]*$'
            or not (item ->> 'ex_date') ~ '^\d{4}-\d{2}-\d{2}$'
            or (jsonb_typeof(item -> 'payable_date') <> 'null'
                and not (item ->> 'payable_date') ~ '^\d{4}-\d{2}-\d{2}$')
            or jsonb_typeof(item -> 'rate') <> 'number'
            or jsonb_typeof(item -> 'special') <> 'boolean', true) then
            raise exception 'invalid dividends row' using errcode = '22023';
        end if;
        -- Separate, so the cast only ever sees a number.
        if (item ->> 'rate')::numeric <= 0 then
            raise exception 'invalid dividends row' using errcode = '22023';
        end if;
    end loop;

    insert into private_prices.dividends (rows) values (payload)
    on conflict (only_row) do update set rows = excluded.rows, fetched_at = now();
    return 'published';
end;
$$;

revoke all on function private_prices.publish_dividends(jsonb) from public;
grant execute on function private_prices.publish_dividends(jsonb) to stock_vision_writer;
alter function private_prices.publish_dividends(jsonb) owner to stock_vision_publish_owner;

revoke stock_vision_publish_owner from current_user;
revoke create on schema private_prices from stock_vision_publish_owner;
commit;
