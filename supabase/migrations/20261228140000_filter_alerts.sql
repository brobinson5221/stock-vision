-- Saved filter alerts: the owner switches a saved filter on, and the collector sends a phone
-- notification when a stock newly matches it. The page stores the filter's search, sector and
-- ranges (parsed to plain numbers); which stocks match is kept here. The filter alerts use new
-- functions, so no existing one changes and an older collector simply never calls them.
-- Apply after 20261228100000, outside market hours; one transaction.
begin;

create table private_prices.filter_alert (
    name text primary key check (length(name) between 1 and 60),
    -- The browser that keeps this copy in step with its saved filter.
    device text not null check (length(device) between 1 and 100),
    q text not null default '' check (length(q) <= 100),
    sector text not null default '' check (length(sector) <= 100),
    min_price numeric,
    max_price numeric,
    min_market_cap numeric,
    max_market_cap numeric,
    min_pe_ratio numeric,
    max_pe_ratio numeric,
    min_dividend_yield numeric,
    max_dividend_yield numeric,
    -- False until the matches of the moment have been recorded without an alert.
    seeded boolean not null default false
);
alter table private_prices.filter_alert enable row level security;

create table private_prices.filter_match (
    name text not null references private_prices.filter_alert on delete cascade,
    symbol text not null,
    inside boolean not null,
    -- The session in which it became a match and has not been sent.
    waiting date,
    sent date,
    primary key (name, symbol)
);
alter table private_prices.filter_match enable row level security;

-- Changed criteria start over, silently.
create function private_prices.reseed_filter_alert()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
    if (new.q, new.sector, new.min_price, new.max_price, new.min_market_cap, new.max_market_cap,
            new.min_pe_ratio, new.max_pe_ratio, new.min_dividend_yield, new.max_dividend_yield)
        is distinct from
        (old.q, old.sector, old.min_price, old.max_price, old.min_market_cap, old.max_market_cap,
            old.min_pe_ratio, old.max_pe_ratio, old.min_dividend_yield, old.max_dividend_yield)
    then
        new.seeded := false;
    end if;
    return new;
end;
$$;
revoke all on function private_prices.reseed_filter_alert() from public;
create trigger reseed_filter_alert before update on private_prices.filter_alert
    for each row execute function private_prices.reseed_filter_alert();

grant select (name, device, q, sector, min_price, max_price, min_market_cap, max_market_cap,
        min_pe_ratio, max_pe_ratio, min_dividend_yield, max_dividend_yield),
    insert (name, device, q, sector, min_price, max_price, min_market_cap, max_market_cap,
        min_pe_ratio, max_pe_ratio, min_dividend_yield, max_dividend_yield),
    update (name, device, q, sector, min_price, max_price, min_market_cap, max_market_cap,
        min_pe_ratio, max_pe_ratio, min_dividend_yield, max_dividend_yield),
    delete
    on private_prices.filter_alert to authenticated;
create policy owner_manages_filter_alert on private_prices.filter_alert
    to authenticated using (private_prices.is_owner()) with check (private_prices.is_owner());

create view public.private_filter_alerts with (security_invoker = true) as
select name, device, q, sector, min_price, max_price, min_market_cap, max_market_cap,
    min_pe_ratio, max_pe_ratio, min_dividend_yield, max_dividend_yield
from private_prices.filter_alert;
revoke all on public.private_filter_alerts from public, anon, authenticated;
grant select, insert, update, delete on public.private_filter_alerts to authenticated;

-- Each stock a delivered filter alert named, for the past alerts list and the chart's marks.
-- It keeps the filter's name, so it outlives the filter.
create table private_prices.filter_alert_log (
    name text not null,
    symbol text not null,
    day date not null,
    primary key (name, symbol, day)
);
alter table private_prices.filter_alert_log enable row level security;
grant select, insert on private_prices.filter_alert_log to stock_vision_publish_owner;
create policy publish_owner_filter_alert_log on private_prices.filter_alert_log
    to stock_vision_publish_owner using (true) with check (true);
grant select on private_prices.filter_alert_log to authenticated;
create policy owner_reads_filter_alert_log on private_prices.filter_alert_log
    for select to authenticated using (private_prices.is_owner());
create or replace view public.private_alert_log with (security_invoker = true) as
select symbol as subject, side, level, day, null::text as filter from private_prices.alert_log
union all
select sector, side, null::numeric, day, null::text from private_prices.sector_alert_sent
union all
select symbol, 'filter', null::numeric, day, name from private_prices.filter_alert_log;

grant select, update on private_prices.filter_alert to stock_vision_publish_owner;
grant select, insert, update, delete on private_prices.filter_match to stock_vision_publish_owner;
create policy publish_owner_filter_alert on private_prices.filter_alert
    to stock_vision_publish_owner using (true) with check (true);
create policy publish_owner_filter_match on private_prices.filter_match
    to stock_vision_publish_owner using (true) with check (true);

grant stock_vision_publish_owner to current_user;
grant create on schema private_prices to stock_vision_publish_owner;
set local role stock_vision_publish_owner;

-- Each switched-on filter against each stock of the newest sweep, meaning what the page's
-- browseRows means (tests/fixtures/filter_alert_cases.json runs against both).
--   holds: matches, on a price under five minutes old.
--   kept: matches as far as can be told, a missing price passing.
--   gone: clearly no longer matches: text or sector differ, or a known value misses a range
--         by more than 2% of the bound, so a price hovering at the edge does not alert again.
create function private_prices.judge_filters()
returns table (name text, symbol text, holds boolean, kept boolean, gone boolean)
language sql
stable
set search_path = pg_catalog
as $$
    with newest as (
        select * from private_prices.snapshot order by cutoff desc limit 1
    ), stock as (
        select item ->> 'symbol' as symbol,
            coalesce(btrim(reference.name), item ->> 'symbol') as company,
            coalesce(btrim(reference.sector), 'Unclassified') as sector,
            case when jsonb_typeof(item -> 'close') = 'number'
                    and (item ->> 'bar_end')::timestamptz >= newest.cutoff - interval '5 minutes'
                then (item ->> 'close')::numeric end as price,
            figures.market_cap, figures.pe_ratio, figures.dividend_yield
        from newest
        cross join lateral jsonb_array_elements(newest.rows) as item
        left join private_prices.reference as reference on reference.symbol = item ->> 'symbol'
        left join private_prices.fundamentals as figures on figures.symbol = item ->> 'symbol'
    )
    select alert.name, stock.symbol,
        worded.ok and ranged.holds and stock.price is not null,
        worded.ok and ranged.kept,
        not worded.ok or ranged.gone
    from private_prices.filter_alert as alert
    cross join stock
    cross join lateral (
        select (alert.sector = '' or lower(stock.sector) = alert.sector)
            and (strpos(lower(stock.symbol), alert.q) > 0
                or strpos(lower(stock.company), alert.q) > 0) as ok
    ) as worded
    cross join lateral (
        select
            bool_and(coalesce(metric.value between coalesce(metric.low, metric.value)
                    and coalesce(metric.high, metric.value),
                metric.low is null and metric.high is null)) as holds,
            bool_and(metric.is_price and metric.value is null
                or coalesce(metric.value between coalesce(metric.low, metric.value)
                        and coalesce(metric.high, metric.value),
                    metric.low is null and metric.high is null)) as kept,
            coalesce(bool_or(metric.value < metric.low - abs(metric.low) * 0.02
                or metric.value > metric.high + abs(metric.high) * 0.02), false) as gone
        from (values
            (true, stock.price, alert.min_price, alert.max_price),
            (false, stock.market_cap, alert.min_market_cap, alert.max_market_cap),
            (false, stock.pe_ratio, alert.min_pe_ratio, alert.max_pe_ratio),
            (false, stock.dividend_yield, alert.min_dividend_yield, alert.max_dividend_yield)
        ) as metric (is_price, value, low, high)
    ) as ranged;
$$;

-- Records which stocks match, and returns one alert per filter for the new ones, within the
-- quiet hours and the daily limit that the price alerts use.
create function private_prices.due_filter_alerts()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
    newest private_prices.snapshot%rowtype;
    locked text[];
    fresh text[];
    due jsonb;
begin
    select * into newest from private_prices.snapshot order by cutoff desc limit 1;
    if not found then
        return '[]';
    end if;

    -- A change the page makes waits until this ends, so it cannot be judged half old, half new.
    select coalesce(array_agg(held.name), '{}'),
        coalesce(array_agg(held.name) filter (where not held.seeded), '{}')
    into locked, fresh
    from (select name, seeded from private_prices.filter_alert for update) as held;
    if locked = '{}' then
        return '[]';
    end if;

    delete from private_prices.filter_match where name = any (fresh);
    insert into private_prices.filter_match (name, symbol, inside)
    select judged.name, judged.symbol, true
    from private_prices.judge_filters() as judged
    where judged.name = any (fresh) and judged.kept;
    update private_prices.filter_alert set seeded = true where name = any (fresh);

    update private_prices.filter_match as member
    set inside = false, waiting = null
    from private_prices.judge_filters() as judged
    where member.name = judged.name and member.symbol = judged.symbol
        and judged.gone and member.inside and judged.name = any (locked)
        and not judged.name = any (fresh);

    insert into private_prices.filter_match as member (name, symbol, inside, waiting)
    select judged.name, judged.symbol, true, newest.session_date
    from private_prices.judge_filters() as judged
    where judged.holds and judged.name = any (locked) and not judged.name = any (fresh)
    on conflict (name, symbol) do update
    set inside = true,
        waiting = case when member.sent is distinct from excluded.waiting
            then excluded.waiting end
    where not member.inside;

    -- A match waiting from an earlier session is never sent.
    select coalesce(jsonb_agg(one.alert order by one.name), '[]') into due
    from (
        select member.name, jsonb_build_object(
            'side', 'filter', 'filter', member.name, 'day', newest.session_date,
            'symbols', jsonb_agg(member.symbol order by member.symbol)
        ) as alert
        from private_prices.filter_match as member
        join private_prices.judge_filters() as judged
            on judged.name = member.name and judged.symbol = member.symbol and judged.holds
        where member.name = any (locked) and member.waiting = newest.session_date
            -- Once a day holds across an edit, which starts the matches over.
            and not exists (
                select 1 from private_prices.filter_alert_log as told
                where told.name = member.name and told.symbol = member.symbol
                    and told.day = newest.session_date
            )
        group by member.name
        order by member.name
        limit private_prices.alert_room(newest.cutoff, newest.session_date)
    ) as one;
    return due;
end;
$$;

-- Called only for notifications that were delivered. Each counts once against the daily limit.
create function private_prices.mark_filter_alerts(delivered jsonb)
returns void
language sql
security definer
set search_path = pg_catalog
as $$
    insert into private_prices.filter_alert_log (name, symbol, day)
    select item.filter, named.symbol, item.day
    from jsonb_to_recordset(delivered) as item(filter text, day date, symbols jsonb)
    cross join lateral jsonb_array_elements_text(item.symbols) as named (symbol)
    on conflict do nothing;

    update private_prices.filter_match as member
    set sent = item.day, waiting = null
    from jsonb_to_recordset(delivered) as item(filter text, day date, symbols jsonb)
    where member.name = item.filter and item.symbols ? member.symbol;

    update private_prices.alert_settings as settings
    set sent_day = sent.day, sent_count = sent.total + case
            when settings.sent_day = sent.day then settings.sent_count else 0
        end
    from (
        select item.day, count(*)::integer as total
        from jsonb_to_recordset(delivered) as item(day date)
        group by item.day
    ) as sent;
$$;

revoke all on function private_prices.judge_filters() from public;
revoke all on function private_prices.due_filter_alerts() from public;
revoke all on function private_prices.mark_filter_alerts(jsonb) from public;
grant execute on function private_prices.due_filter_alerts() to stock_vision_writer;
grant execute on function private_prices.mark_filter_alerts(jsonb) to stock_vision_writer;

reset role;
revoke stock_vision_publish_owner from current_user;
revoke create on schema private_prices from stock_vision_publish_owner;
commit;
