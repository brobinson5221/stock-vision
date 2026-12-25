-- Earnings dates for the owner-only screener: one row holding the fetched window.
-- Apply outside market hours.
begin;

create table private_prices.earnings (
    only_row boolean primary key default true check (only_row),
    from_date date not null,
    to_date date not null,
    rows jsonb not null,
    fetched_at timestamptz not null default now()
);
alter table private_prices.earnings enable row level security;
grant select, insert, update on private_prices.earnings to stock_vision_publish_owner;
create policy publish_owner_earnings on private_prices.earnings
    to stock_vision_publish_owner using (true) with check (true);
grant select on private_prices.earnings to authenticated;
create policy owner_reads_earnings on private_prices.earnings
    for select to authenticated using (private_prices.is_owner());

create view public.private_earnings with (security_invoker = true) as
select from_date, to_date, rows, fetched_at from private_prices.earnings;
revoke all on public.private_earnings from public, anon, authenticated;
grant select on public.private_earnings to authenticated;

grant stock_vision_publish_owner to current_user;
grant create on schema private_prices to stock_vision_publish_owner;

create function private_prices.publish_earnings(payload jsonb)
returns text
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
    item jsonb;
begin
    -- Checked here so a cast or constraint error never puts a ticker in error text.
    if coalesce(jsonb_typeof(payload) <> 'object'
        or not payload ?& array['from', 'to', 'rows']
        or not (payload ->> 'from') ~ '^\d{4}-\d{2}-\d{2}$'
        or not (payload ->> 'to') ~ '^\d{4}-\d{2}-\d{2}$'
        or jsonb_typeof(payload -> 'rows') <> 'array', true) then
        raise exception 'invalid earnings payload' using errcode = '22023';
    end if;
    for item in select value from jsonb_array_elements(payload -> 'rows') loop
        if coalesce(jsonb_typeof(item) <> 'object'
            or (select count(*) from jsonb_object_keys(item)) <> 3
            or not item ?& array['symbol', 'date', 'hour']
            or not (item ->> 'symbol') ~ '^[A-Z][A-Z0-9.-]*$'
            or not (item ->> 'date') ~ '^\d{4}-\d{2}-\d{2}$'
            or (item ->> 'date') not between payload ->> 'from' and payload ->> 'to'
            or (item ->> 'hour') not in ('', 'bmo', 'amc', 'dmh'), true) then
            raise exception 'invalid earnings row' using errcode = '22023';
        end if;
    end loop;

    insert into private_prices.earnings (from_date, to_date, rows)
    values ((payload ->> 'from')::date, (payload ->> 'to')::date, payload -> 'rows')
    on conflict (only_row) do update set from_date = excluded.from_date,
        to_date = excluded.to_date, rows = excluded.rows, fetched_at = now();
    return 'published';
end;
$$;

revoke all on function private_prices.publish_earnings(jsonb) from public;
grant execute on function private_prices.publish_earnings(jsonb) to stock_vision_writer;
alter function private_prices.publish_earnings(jsonb) owner to stock_vision_publish_owner;

revoke stock_vision_publish_owner from current_user;
revoke create on schema private_prices from stock_vision_publish_owner;
commit;
