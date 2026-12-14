-- Market cap, P/E and related figures for the owner-only screener. The writer
-- upserts rows and reads back only the newest snapshot's tickers.
-- Apply outside market hours.
begin;

create table private_prices.fundamentals (
    symbol text primary key check (symbol ~ '^[A-Z][A-Z0-9.-]*$'),
    market_cap numeric check (market_cap > 0),
    pe_ratio numeric,
    eps numeric,
    dividend_yield numeric,
    week52_high numeric check (week52_high > 0),
    week52_low numeric check (week52_low > 0),
    fetched_at timestamptz not null default now()
);
alter table private_prices.fundamentals enable row level security;
grant select, insert, update, delete on private_prices.fundamentals to stock_vision_publish_owner;
create policy publish_owner_fundamentals on private_prices.fundamentals
    to stock_vision_publish_owner using (true) with check (true);
grant select on private_prices.fundamentals to authenticated;
create policy owner_reads_fundamentals on private_prices.fundamentals
    for select to authenticated using (private_prices.is_owner());

create view public.private_fundamentals with (security_invoker = true) as
select symbol, market_cap, pe_ratio, eps, dividend_yield, week52_high, week52_low, fetched_at
from private_prices.fundamentals;
revoke all on public.private_fundamentals from public, anon, authenticated;
grant select on public.private_fundamentals to authenticated;

grant stock_vision_publish_owner to current_user;
grant create on schema private_prices to stock_vision_publish_owner;

create function private_prices.snapshot_symbols()
returns text
language sql
stable
security definer
set search_path = pg_catalog
as $$
    select coalesce(jsonb_agg(item ->> 'symbol'), '[]'::jsonb)::text
    from (select rows from private_prices.snapshot order by cutoff desc limit 1) as newest,
        jsonb_array_elements(newest.rows) as item;
$$;

create function private_prices.publish_fundamentals(payload jsonb)
returns text
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
    item jsonb;
    field text;
    previous_symbol text := '';
begin
    perform pg_advisory_xact_lock(hashtext('stock_vision_publish_fundamentals'));
    if coalesce(jsonb_typeof(payload) <> 'array' or jsonb_array_length(payload) = 0, true) then
        raise exception 'invalid fundamentals payload' using errcode = '22023';
    end if;
    -- Checked here so a constraint error never puts a ticker in error text.
    for item in select value from jsonb_array_elements(payload) loop
        if coalesce(jsonb_typeof(item) <> 'object'
            or (select count(*) from jsonb_object_keys(item)) <> 7
            or not item ?& array['symbol', 'market_cap', 'pe_ratio', 'eps', 'dividend_yield',
                'week52_high', 'week52_low']
            or jsonb_typeof(item -> 'symbol') <> 'string'
            or not (item ->> 'symbol') ~ '^[A-Z][A-Z0-9.-]*$'
            or (item ->> 'symbol') collate "C" <= previous_symbol collate "C", true) then
            raise exception 'invalid row or unsorted symbol' using errcode = '22023';
        end if;
        previous_symbol := item ->> 'symbol';
        foreach field in array array['market_cap', 'pe_ratio', 'eps', 'dividend_yield',
            'week52_high', 'week52_low'] loop
            if jsonb_typeof(item -> field) not in ('number', 'null') then
                raise exception 'invalid fundamentals value' using errcode = '22023';
            end if;
        end loop;
        if (item ->> 'market_cap')::numeric <= 0 or (item ->> 'week52_high')::numeric <= 0
            or (item ->> 'week52_low')::numeric <= 0 then
            raise exception 'invalid fundamentals value' using errcode = '22023';
        end if;
    end loop;

    -- A symbol left out of the payload (Finnhub did not answer) keeps its row and
    -- date; only symbols that left the newest snapshot are dropped.
    delete from private_prices.fundamentals where symbol not in (
        select entry ->> 'symbol'
        from (select rows from private_prices.snapshot order by cutoff desc limit 1) as newest,
            jsonb_array_elements(newest.rows) as entry
    );
    insert into private_prices.fundamentals (
        symbol, market_cap, pe_ratio, eps, dividend_yield, week52_high, week52_low
    )
    select symbol, market_cap, pe_ratio, eps, dividend_yield, week52_high, week52_low
    from jsonb_to_recordset(payload) as entry(
        symbol text, market_cap numeric, pe_ratio numeric, eps numeric,
        dividend_yield numeric, week52_high numeric, week52_low numeric
    )
    on conflict (symbol) do update set market_cap = excluded.market_cap,
        pe_ratio = excluded.pe_ratio, eps = excluded.eps,
        dividend_yield = excluded.dividend_yield, week52_high = excluded.week52_high,
        week52_low = excluded.week52_low, fetched_at = now();
    return 'published';
end;
$$;

revoke all on function private_prices.snapshot_symbols() from public;
revoke all on function private_prices.publish_fundamentals(jsonb) from public;
grant execute on function private_prices.snapshot_symbols() to stock_vision_writer;
grant execute on function private_prices.publish_fundamentals(jsonb) to stock_vision_writer;
alter function private_prices.snapshot_symbols() owner to stock_vision_publish_owner;
alter function private_prices.publish_fundamentals(jsonb) owner to stock_vision_publish_owner;

revoke stock_vision_publish_owner from current_user;
revoke create on schema private_prices from stock_vision_publish_owner;
commit;
