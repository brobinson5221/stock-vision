-- The watchlist for the morning email. The owner switches it on from one device, which then
-- keeps this one row current; nothing is copied back to any device. The writer gets only the
-- moves, through the morning brief. Apply outside market hours, after
-- 20261227233000_private_splits.sql; one transaction.
begin;

create table private_prices.email_watchlist (
    id boolean primary key default true check (id),
    -- A random id of the browser that supplies the list, so no other one overwrites it.
    device uuid not null,
    symbols text[] not null check (
        cardinality(symbols) <= 200
        and array_position(symbols, null) is null
        and array_position(symbols, '') is null
        and array_to_string(symbols, ' ')
            ~ '^([A-Z][A-Z0-9.-]{0,14}( [A-Z][A-Z0-9.-]{0,14})*)?$'
    )
);
alter table private_prices.email_watchlist enable row level security;

grant select (id, device, symbols), insert (id, device, symbols),
    update (id, device, symbols), delete
    on private_prices.email_watchlist to authenticated;
create policy owner_manages_email_watchlist on private_prices.email_watchlist
    to authenticated using (private_prices.is_owner()) with check (private_prices.is_owner());

create view public.private_email_watchlist with (security_invoker = true) as
select id, device, symbols from private_prices.email_watchlist;
revoke all on public.private_email_watchlist from public, anon, authenticated;
grant select, insert, update, delete on public.private_email_watchlist to authenticated;

grant select on private_prices.email_watchlist to stock_vision_publish_owner;
create policy publish_owner_email_watchlist on private_prices.email_watchlist
    for select to stock_vision_publish_owner using (true);

grant stock_vision_publish_owner to current_user;
grant create on schema private_prices to stock_vision_publish_owner;
set local role stock_vision_publish_owner;

-- Replacing keeps the function's owner and grants.
create or replace function private_prices.morning_brief(brief_day date)
returns text
language sql
stable
security definer
set search_path = pg_catalog
as $$
    with latest as (
        select session_date, cutoff, rows from private_prices.snapshot
        where session_date < brief_day order by cutoff desc limit 1
    ),
    prior as (
        select session_date, rows from private_prices.snapshot
        where session_date < (select session_date from latest) order by cutoff desc limit 1
    ),
    moves as (
        select now_item ->> 'symbol' as symbol,
            (now_item ->> 'close')::numeric as close,
            round(((now_item ->> 'close')::numeric / ((then_item ->> 'close')::numeric
                -- A split between the two days: restate the older price in today's shares.
                * private_prices.split_factor(
                    now_item ->> 'symbol', base_day.session_date, latest.session_date))
                - 1) * 100, 2) as change
        from latest
        cross join prior as base_day
        cross join lateral jsonb_array_elements(latest.rows) as now_item
        join lateral jsonb_array_elements(base_day.rows) as then_item
            on then_item ->> 'symbol' = now_item ->> 'symbol'
        where jsonb_typeof(now_item -> 'close') = 'number'
            and jsonb_typeof(then_item -> 'close') = 'number'
            and (then_item ->> 'close')::numeric > 0
    ),
    -- A watched ticker that cannot be compared stays, with no change, so the email names it.
    watch as (
        select distinct item.symbol, moves.close, moves.change
        from private_prices.email_watchlist as list
        cross join lateral unnest(list.symbols) as item (symbol)
        left join moves on moves.symbol = item.symbol
    )
    select jsonb_build_object(
        'session_date', (select session_date from latest),
        'cutoff', (select cutoff from latest),
        'prior_date', (select session_date from prior),
        'up', (select count(*) from moves where change > 0),
        'down', (select count(*) from moves where change < 0),
        'unchanged', (select count(*) from moves where change = 0),
        'gainers', (
            select coalesce(jsonb_agg(to_jsonb(top) order by change desc, symbol), '[]')
            from (select * from moves where change > 0 order by change desc, symbol limit 5) as top
        ),
        'losers', (
            select coalesce(jsonb_agg(to_jsonb(top) order by change, symbol), '[]')
            from (select * from moves where change < 0 order by change, symbol limit 5) as top
        ),
        'watch', (
            select coalesce(jsonb_agg(to_jsonb(watch) order by change desc nulls last, symbol), '[]')
            from watch
        )
    )::text;
$$;

reset role;
revoke stock_vision_publish_owner from current_user;
revoke create on schema private_prices from stock_vision_publish_owner;
commit;
