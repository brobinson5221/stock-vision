-- Company insiders' recent buys and sales for the owner-only stock page.
-- The writer upserts rows and reads nothing back. Apply outside market hours.
begin;

create table private_prices.insiders (
    symbol text primary key check (symbol ~ '^[A-Z][A-Z0-9.-]*$'),
    items jsonb not null,
    totals jsonb not null,
    fetched_at timestamptz not null default now()
);
alter table private_prices.insiders enable row level security;
grant select, insert, update, delete on private_prices.insiders to stock_vision_publish_owner;
create policy publish_owner_insiders on private_prices.insiders
    to stock_vision_publish_owner using (true) with check (true);
grant select on private_prices.insiders to authenticated;
create policy owner_reads_insiders on private_prices.insiders
    for select to authenticated using (private_prices.is_owner());

create view public.private_insiders with (security_invoker = true) as
select symbol, items, totals, fetched_at from private_prices.insiders;
revoke all on public.private_insiders from public, anon, authenticated;
grant select on public.private_insiders to authenticated;

grant stock_vision_publish_owner to current_user;
grant create on schema private_prices to stock_vision_publish_owner;

create function private_prices.publish_insiders(payload jsonb)
returns text
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
    entry jsonb;
    trade jsonb;
    previous_symbol text := '';
begin
    perform pg_advisory_xact_lock(hashtext('stock_vision_publish_insiders'));
    if coalesce(jsonb_typeof(payload) <> 'array' or jsonb_array_length(payload) = 0, true) then
        raise exception 'invalid insiders payload' using errcode = '22023';
    end if;
    -- Checked here so a constraint error never puts a ticker or name in error text.
    for entry in select value from jsonb_array_elements(payload) loop
        if coalesce(jsonb_typeof(entry) <> 'object'
            or (select count(*) from jsonb_object_keys(entry)) <> 3
            or jsonb_typeof(entry -> 'symbol') <> 'string'
            or not (entry ->> 'symbol') ~ '^[A-Z][A-Z0-9.-]*$'
            or (entry ->> 'symbol') collate "C" <= previous_symbol collate "C"
            or jsonb_typeof(entry -> 'items') <> 'array'
            or jsonb_typeof(entry -> 'totals') <> 'object', true) then
            raise exception 'invalid row or unsorted symbol' using errcode = '22023';
        end if;
        if (select count(*) from jsonb_object_keys(entry -> 'totals')) <> 4
            or coalesce(jsonb_typeof(entry -> 'totals' -> 'buys') <> 'number'
                or jsonb_typeof(entry -> 'totals' -> 'bought') <> 'number'
                or jsonb_typeof(entry -> 'totals' -> 'sales') <> 'number'
                or jsonb_typeof(entry -> 'totals' -> 'sold') <> 'number', true) then
            raise exception 'invalid totals' using errcode = '22023';
        end if;
        if exists (select 1 from jsonb_each_text(entry -> 'totals') where value::numeric < 0) then
            raise exception 'invalid totals' using errcode = '22023';
        end if;
        if jsonb_array_length(entry -> 'items') > 5 then
            raise exception 'too many trades' using errcode = '22023';
        end if;
        previous_symbol := entry ->> 'symbol';
        for trade in select value from jsonb_array_elements(entry -> 'items') loop
            if coalesce(jsonb_typeof(trade) <> 'object'
                or (select count(*) from jsonb_object_keys(trade)) <> 6
                or jsonb_typeof(trade -> 'name') <> 'string'
                or jsonb_typeof(trade -> 'kind') <> 'string'
                or jsonb_typeof(trade -> 'date') <> 'string'
                or jsonb_typeof(trade -> 'filed') <> 'string'
                or jsonb_typeof(trade -> 'shares') <> 'number'
                or jsonb_typeof(trade -> 'price') <> 'number'
                or not length(trade ->> 'name') between 1 and 100
                or not (trade ->> 'kind') in ('buy', 'sale')
                or not (trade ->> 'date') ~ '^\d{4}-\d{2}-\d{2}$'
                or not (trade ->> 'filed') ~ '^\d{4}-\d{2}-\d{2}$', true) then
                raise exception 'invalid trade' using errcode = '22023';
            end if;
            -- Separate, so the casts only run on numbers.
            if (trade ->> 'shares')::numeric <= 0 or (trade ->> 'price')::numeric <= 0 then
                raise exception 'invalid trade' using errcode = '22023';
            end if;
        end loop;
    end loop;

    -- A symbol left out of the payload (Finnhub did not answer) keeps its row and
    -- date; only symbols that left the newest snapshot are dropped.
    delete from private_prices.insiders where symbol not in (
        select item ->> 'symbol'
        from (select rows from private_prices.snapshot order by cutoff desc limit 1) as newest,
            jsonb_array_elements(newest.rows) as item
    );
    insert into private_prices.insiders (symbol, items, totals)
    select symbol, items, totals
    from jsonb_to_recordset(payload) as incoming(symbol text, items jsonb, totals jsonb)
    on conflict (symbol) do update
        set items = excluded.items, totals = excluded.totals, fetched_at = now();
    return 'published';
end;
$$;

revoke all on function private_prices.publish_insiders(jsonb) from public;
grant execute on function private_prices.publish_insiders(jsonb) to stock_vision_writer;
alter function private_prices.publish_insiders(jsonb) owner to stock_vision_publish_owner;

revoke stock_vision_publish_owner from current_user;
revoke create on schema private_prices from stock_vision_publish_owner;
commit;
