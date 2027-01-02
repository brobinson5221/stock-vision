-- Each stock's latest price before the open for the owner-only screener, from Alpaca:
-- one row holding the newest fetch. Apply outside market hours.
begin;

create table private_prices.premarket (
    only_row boolean primary key default true check (only_row),
    day date not null,
    rows jsonb not null,
    fetched_at timestamptz not null default now()
);
alter table private_prices.premarket enable row level security;
grant select, insert, update on private_prices.premarket to stock_vision_publish_owner;
create policy publish_owner_premarket on private_prices.premarket
    to stock_vision_publish_owner using (true) with check (true);
grant select on private_prices.premarket to authenticated;
create policy owner_reads_premarket on private_prices.premarket
    for select to authenticated using (private_prices.is_owner());

create view public.private_premarket with (security_invoker = true) as
select day, rows, fetched_at from private_prices.premarket;
revoke all on public.private_premarket from public, anon, authenticated;
grant select on public.private_premarket to authenticated;

grant stock_vision_publish_owner to current_user;
grant create on schema private_prices to stock_vision_publish_owner;

create function private_prices.publish_premarket(payload jsonb)
returns text
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
    item jsonb;
    session text := payload ->> 'day';
begin
    -- Checked here so a cast or constraint error never puts a value in error text.
    if coalesce(jsonb_typeof(payload) <> 'object'
        or jsonb_typeof(payload -> 'rows') <> 'array'
        or not session ~ '^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$', true) then
        raise exception 'invalid premarket payload' using errcode = '22023';
    end if;
    if jsonb_array_length(payload -> 'rows') not between 1 and 700 then
        raise exception 'invalid premarket payload' using errcode = '22023';
    end if;
    for item in select value from jsonb_array_elements(payload -> 'rows') loop
        if coalesce(jsonb_typeof(item) <> 'object'
            or (select count(*) from jsonb_object_keys(item)) <> 4
            or not item ?& array['symbol', 'price', 'previous', 'as_of']
            or not (item ->> 'symbol') ~ '^[A-Z][A-Z0-9-]{0,9}$'
            or jsonb_typeof(item -> 'price') <> 'number'
            or jsonb_typeof(item -> 'previous') <> 'number'
            or not (item ->> 'as_of') ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$'
            -- Every price is from the payload's own day.
            or left(item ->> 'as_of', 10) <> session, true) then
            raise exception 'invalid premarket row' using errcode = '22023';
        end if;
        -- Separate, so the casts only ever see numbers.
        if (item ->> 'price')::numeric <= 0 or (item ->> 'previous')::numeric <= 0 then
            raise exception 'invalid premarket row' using errcode = '22023';
        end if;
    end loop;
    if (select count(distinct value ->> 'symbol') from jsonb_array_elements(payload -> 'rows'))
            <> jsonb_array_length(payload -> 'rows') then
        raise exception 'invalid premarket payload' using errcode = '22023';
    end if;

    -- An older day never replaces a newer one.
    insert into private_prices.premarket as stored (day, rows)
    values (session::date, payload -> 'rows')
    on conflict (only_row) do update
        set day = excluded.day, rows = excluded.rows, fetched_at = now()
        where excluded.day >= stored.day;
    return case when found then 'published' else 'stale' end;
end;
$$;

revoke all on function private_prices.publish_premarket(jsonb) from public;
grant execute on function private_prices.publish_premarket(jsonb) to stock_vision_writer;
alter function private_prices.publish_premarket(jsonb) owner to stock_vision_publish_owner;

revoke stock_vision_publish_owner from current_user;
revoke create on schema private_prices from stock_vision_publish_owner;
commit;
