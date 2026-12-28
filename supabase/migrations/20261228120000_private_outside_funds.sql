-- Lets the stored index funds row also hold the rate, oil and gold funds (TLT, USO, GLD).
-- Apply after 20261228030000_private_indexes.sql, outside market hours.
begin;

grant stock_vision_publish_owner to current_user;
grant create on schema private_prices to stock_vision_publish_owner;
set role stock_vision_publish_owner;

create or replace function private_prices.publish_indexes(payload jsonb)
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
    if jsonb_array_length(payload) not between 3 and 6 then
        raise exception 'invalid indexes payload' using errcode = '22023';
    end if;
    for item in select value from jsonb_array_elements(payload) loop
        if coalesce(jsonb_typeof(item) <> 'object'
            or (select count(*) from jsonb_object_keys(item)) <> 5
            or not item ?& array['symbol', 'price', 'previous', 'day', 'as_of']
            or not (item ->> 'symbol') in ('SPY', 'QQQ', 'DIA', 'TLT', 'USO', 'GLD')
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
    -- No symbol twice, and the three index funds are always there.
    if (select count(distinct value ->> 'symbol') from jsonb_array_elements(payload))
            <> jsonb_array_length(payload)
        or (select count(*) from jsonb_array_elements(payload)
            where value ->> 'symbol' in ('SPY', 'QQQ', 'DIA')) <> 3 then
        raise exception 'invalid indexes payload' using errcode = '22023';
    end if;

    insert into private_prices.indexes (rows) values (payload)
    on conflict (only_row) do update set rows = excluded.rows, fetched_at = now();
    return 'published';
end;
$$;

reset role;
revoke stock_vision_publish_owner from current_user;
revoke create on schema private_prices from stock_vision_publish_owner;
commit;
