-- Up to four past quarters of expected and actual profit per share for each ticker,
-- for the owner-only stock page. The writer upserts rows and reads nothing back.
-- Apply outside market hours.
begin;

create table private_prices.surprises (
    symbol text primary key check (symbol ~ '^[A-Z][A-Z0-9.-]*$'),
    items jsonb not null,
    fetched_at timestamptz not null default now()
);
alter table private_prices.surprises enable row level security;
grant select, insert, update, delete on private_prices.surprises to stock_vision_publish_owner;
create policy publish_owner_surprises on private_prices.surprises
    to stock_vision_publish_owner using (true) with check (true);
grant select on private_prices.surprises to authenticated;
create policy owner_reads_surprises on private_prices.surprises
    for select to authenticated using (private_prices.is_owner());

create view public.private_surprises with (security_invoker = true) as
select symbol, items, fetched_at from private_prices.surprises;
revoke all on public.private_surprises from public, anon, authenticated;
grant select on public.private_surprises to authenticated;

grant stock_vision_publish_owner to current_user;
grant create on schema private_prices to stock_vision_publish_owner;

create function private_prices.publish_surprises(payload jsonb)
returns text
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
    entry jsonb;
    quarter jsonb;
    previous_symbol text := '';
begin
    perform pg_advisory_xact_lock(hashtext('stock_vision_publish_surprises'));
    if coalesce(jsonb_typeof(payload) <> 'array' or jsonb_array_length(payload) = 0, true) then
        raise exception 'invalid surprises payload' using errcode = '22023';
    end if;
    -- Checked here so a constraint error never puts a ticker in error text.
    for entry in select value from jsonb_array_elements(payload) loop
        if coalesce(jsonb_typeof(entry) <> 'object'
            or (select count(*) from jsonb_object_keys(entry)) <> 2
            or jsonb_typeof(entry -> 'symbol') <> 'string'
            or not (entry ->> 'symbol') ~ '^[A-Z][A-Z0-9.-]*$'
            or (entry ->> 'symbol') collate "C" <= previous_symbol collate "C"
            or jsonb_typeof(entry -> 'items') <> 'array', true) then
            raise exception 'invalid row or unsorted symbol' using errcode = '22023';
        end if;
        if jsonb_array_length(entry -> 'items') > 4 then
            raise exception 'too many quarters' using errcode = '22023';
        end if;
        previous_symbol := entry ->> 'symbol';
        for quarter in select value from jsonb_array_elements(entry -> 'items') loop
            if coalesce(jsonb_typeof(quarter) <> 'object'
                or (select count(*) from jsonb_object_keys(quarter)) <> 3
                or jsonb_typeof(quarter -> 'period') <> 'string'
                or jsonb_typeof(quarter -> 'actual') <> 'number'
                or jsonb_typeof(quarter -> 'estimate') <> 'number'
                or not (quarter ->> 'period') ~ '^\d{4}-\d{2}-\d{2}$', true) then
                raise exception 'invalid quarter' using errcode = '22023';
            end if;
        end loop;
    end loop;

    -- A symbol left out of the payload (not asked today, or Finnhub did not answer)
    -- keeps its row and date; only symbols that left the newest snapshot are dropped.
    delete from private_prices.surprises where symbol not in (
        select item ->> 'symbol'
        from (select rows from private_prices.snapshot order by cutoff desc limit 1) as newest,
            jsonb_array_elements(newest.rows) as item
    );
    insert into private_prices.surprises (symbol, items)
    select symbol, items from jsonb_to_recordset(payload) as incoming(symbol text, items jsonb)
    on conflict (symbol) do update set items = excluded.items, fetched_at = now();
    return 'published';
end;
$$;

revoke all on function private_prices.publish_surprises(jsonb) from public;
grant execute on function private_prices.publish_surprises(jsonb) to stock_vision_writer;
alter function private_prices.publish_surprises(jsonb) owner to stock_vision_publish_owner;

revoke stock_vision_publish_owner from current_user;
revoke create on schema private_prices from stock_vision_publish_owner;
commit;
