-- Sales growth, profit margin and debt to equity, beside the other Finnhub
-- figures. The publish function still takes the old seven fields, so a
-- collector that has not redeployed keeps working.
-- Apply outside market hours, before the code that sends the new fields.
begin;

alter table private_prices.fundamentals
    add column revenue_growth numeric,
    add column net_margin numeric,
    add column debt_to_equity numeric check (debt_to_equity >= 0);

create or replace view public.private_fundamentals with (security_invoker = true) as
select symbol, market_cap, pe_ratio, eps, dividend_yield, week52_high, week52_low, fetched_at,
    revenue_growth, net_margin, debt_to_equity
from private_prices.fundamentals;

grant stock_vision_publish_owner to current_user;
grant create on schema private_prices to stock_vision_publish_owner;

create or replace function private_prices.publish_fundamentals(payload jsonb)
returns text
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
    item jsonb;
    field text;
    fields int;
    previous_symbol text := '';
begin
    perform pg_advisory_xact_lock(hashtext('stock_vision_publish_fundamentals'));
    if coalesce(jsonb_typeof(payload) <> 'array' or jsonb_array_length(payload) = 0, true) then
        raise exception 'invalid fundamentals payload' using errcode = '22023';
    end if;
    -- Checked here so a constraint error never puts a ticker in error text.
    for item in select value from jsonb_array_elements(payload) loop
        if coalesce(jsonb_typeof(item) <> 'object', true) then
            raise exception 'invalid row or unsorted symbol' using errcode = '22023';
        end if;
        fields := (select count(*) from jsonb_object_keys(item));
        if coalesce(fields not in (7, 10)
            or not item ?& array['symbol', 'market_cap', 'pe_ratio', 'eps', 'dividend_yield',
                'week52_high', 'week52_low']
            or (fields = 10
                and not item ?& array['revenue_growth', 'net_margin', 'debt_to_equity'])
            or jsonb_typeof(item -> 'symbol') <> 'string'
            or not (item ->> 'symbol') ~ '^[A-Z][A-Z0-9.-]*$'
            or (item ->> 'symbol') collate "C" <= previous_symbol collate "C", true) then
            raise exception 'invalid row or unsorted symbol' using errcode = '22023';
        end if;
        previous_symbol := item ->> 'symbol';
        foreach field in array array['market_cap', 'pe_ratio', 'eps', 'dividend_yield',
            'week52_high', 'week52_low', 'revenue_growth', 'net_margin', 'debt_to_equity'] loop
            if jsonb_typeof(item -> field) not in ('number', 'null') then
                raise exception 'invalid fundamentals value' using errcode = '22023';
            end if;
        end loop;
        if (item ->> 'market_cap')::numeric <= 0 or (item ->> 'week52_high')::numeric <= 0
            or (item ->> 'week52_low')::numeric <= 0
            or (item ->> 'debt_to_equity')::numeric < 0 then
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
        symbol, market_cap, pe_ratio, eps, dividend_yield, week52_high, week52_low,
        revenue_growth, net_margin, debt_to_equity
    )
    select symbol, market_cap, pe_ratio, eps, dividend_yield, week52_high, week52_low,
        revenue_growth, net_margin, debt_to_equity
    from jsonb_to_recordset(payload) as entry(
        symbol text, market_cap numeric, pe_ratio numeric, eps numeric,
        dividend_yield numeric, week52_high numeric, week52_low numeric,
        revenue_growth numeric, net_margin numeric, debt_to_equity numeric
    )
    on conflict (symbol) do update set market_cap = excluded.market_cap,
        pe_ratio = excluded.pe_ratio, eps = excluded.eps,
        dividend_yield = excluded.dividend_yield, week52_high = excluded.week52_high,
        week52_low = excluded.week52_low, revenue_growth = excluded.revenue_growth,
        net_margin = excluded.net_margin, debt_to_equity = excluded.debt_to_equity,
        fetched_at = now();
    return 'published';
end;
$$;

revoke stock_vision_publish_owner from current_user;
revoke create on schema private_prices from stock_vision_publish_owner;
commit;
