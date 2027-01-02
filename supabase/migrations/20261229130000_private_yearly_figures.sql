-- Up to five years of sales and profit per share, read one stock at a time by
-- the stock page so the main download stays small. Apply after 20261229120000.
begin;

alter table private_prices.fundamentals add column yearly jsonb;

create view public.private_yearly_figures with (security_invoker = true) as
select symbol, yearly, fetched_at
from private_prices.fundamentals;
revoke all on public.private_yearly_figures from public, anon, authenticated;
grant select on public.private_yearly_figures to authenticated;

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
    point jsonb;
    previous_end text;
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
        if coalesce(fields not in (7, 10, 16, 17)
            or not item ?& array['symbol', 'market_cap', 'pe_ratio', 'eps', 'dividend_yield',
                'week52_high', 'week52_low']
            or (fields >= 10
                and not item ?& array['revenue_growth', 'net_margin', 'debt_to_equity'])
            or (fields >= 16
                and not item ?& array['price_to_sales', 'price_to_book', 'return_on_equity',
                    'quick_ratio', 'payout_ratio', 'dividend_growth'])
            or (fields = 17 and not item ? 'yearly')
            or jsonb_typeof(item -> 'symbol') <> 'string'
            or not (item ->> 'symbol') ~ '^[A-Z][A-Z0-9.-]*$'
            or (item ->> 'symbol') collate "C" <= previous_symbol collate "C", true) then
            raise exception 'invalid row or unsorted symbol' using errcode = '22023';
        end if;
        previous_symbol := item ->> 'symbol';
        foreach field in array array['market_cap', 'pe_ratio', 'eps', 'dividend_yield',
            'week52_high', 'week52_low', 'revenue_growth', 'net_margin', 'debt_to_equity',
            'price_to_sales', 'price_to_book', 'return_on_equity', 'quick_ratio', 'payout_ratio',
            'dividend_growth'] loop
            if jsonb_typeof(item -> field) not in ('number', 'null') then
                raise exception 'invalid fundamentals value' using errcode = '22023';
            end if;
        end loop;
        if (item ->> 'market_cap')::numeric <= 0 or (item ->> 'week52_high')::numeric <= 0
            or (item ->> 'week52_low')::numeric <= 0
            or (item ->> 'debt_to_equity')::numeric < 0
            or (item ->> 'price_to_sales')::numeric <= 0 or (item ->> 'price_to_book')::numeric <= 0
            or (item ->> 'quick_ratio')::numeric < 0 or (item ->> 'payout_ratio')::numeric < 0 then
            raise exception 'invalid fundamentals value' using errcode = '22023';
        end if;
        if jsonb_typeof(item -> 'yearly') <> 'null' then
            if jsonb_typeof(item -> 'yearly') <> 'array' then
                raise exception 'invalid yearly figures' using errcode = '22023';
            end if;
            if jsonb_array_length(item -> 'yearly') not between 2 and 5 then
                raise exception 'invalid yearly figures' using errcode = '22023';
            end if;
            previous_end := '';
            for point in select value from jsonb_array_elements(item -> 'yearly') loop
                if jsonb_typeof(point) <> 'array' then
                    raise exception 'invalid yearly figures' using errcode = '22023';
                end if;
                if jsonb_array_length(point) <> 3 then
                    raise exception 'invalid yearly figures' using errcode = '22023';
                end if;
                if jsonb_typeof(point -> 0) <> 'string'
                    or not (point ->> 0) ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
                    or (point ->> 0) collate "C" <= previous_end collate "C"
                    or jsonb_typeof(point -> 1) not in ('number', 'null')
                    or jsonb_typeof(point -> 2) not in ('number', 'null') then
                    raise exception 'invalid yearly figures' using errcode = '22023';
                end if;
                previous_end := point ->> 0;
            end loop;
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
        revenue_growth, net_margin, debt_to_equity, price_to_sales, price_to_book,
        return_on_equity, quick_ratio, payout_ratio, dividend_growth, yearly
    )
    select symbol, market_cap, pe_ratio, eps, dividend_yield, week52_high, week52_low,
        revenue_growth, net_margin, debt_to_equity, price_to_sales, price_to_book,
        return_on_equity, quick_ratio, payout_ratio, dividend_growth,
        nullif(yearly, 'null'::jsonb)
    from jsonb_to_recordset(payload) as entry(
        symbol text, market_cap numeric, pe_ratio numeric, eps numeric,
        dividend_yield numeric, week52_high numeric, week52_low numeric,
        revenue_growth numeric, net_margin numeric, debt_to_equity numeric,
        price_to_sales numeric, price_to_book numeric, return_on_equity numeric,
        quick_ratio numeric, payout_ratio numeric, dividend_growth numeric, yearly jsonb
    )
    on conflict (symbol) do update set market_cap = excluded.market_cap,
        pe_ratio = excluded.pe_ratio, eps = excluded.eps,
        dividend_yield = excluded.dividend_yield, week52_high = excluded.week52_high,
        week52_low = excluded.week52_low, revenue_growth = excluded.revenue_growth,
        net_margin = excluded.net_margin, debt_to_equity = excluded.debt_to_equity,
        price_to_sales = excluded.price_to_sales, price_to_book = excluded.price_to_book,
        return_on_equity = excluded.return_on_equity, quick_ratio = excluded.quick_ratio,
        payout_ratio = excluded.payout_ratio, dividend_growth = excluded.dividend_growth,
        yearly = excluded.yearly, fetched_at = now();
    return 'published';
end;
$$;

revoke stock_vision_publish_owner from current_user;
revoke create on schema private_prices from stock_vision_publish_owner;
commit;
