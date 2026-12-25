-- Price alerts: the owner sets a level per ticker on the private page, and the collector
-- sends a phone notification when a stored close reaches it. Only levels are stored; the
-- watchlist stays in the browser. The owner (with MFA) reads and writes levels; the writer
-- reads only the levels that are due, through the functions below.
-- Apply outside market hours; one transaction.
begin;

create table private_prices.price_alert (
    symbol text primary key check (symbol ~ '^[A-Z][A-Z0-9.-]{0,14}$'),
    -- The upper bound also keeps out NaN and Infinity, which numeric allows.
    above numeric check (above > 0 and above < 1000000000),
    below numeric check (below > 0 and below < 1000000000),
    -- A level fires once, waits until the price is back on the other side, and fires at
    -- most once a day.
    above_armed boolean not null default true,
    below_armed boolean not null default true,
    above_sent date,
    below_sent date,
    check (above is not null or below is not null)
);
alter table private_prices.price_alert enable row level security;

-- A changed level starts over.
create function private_prices.rearm_price_alert()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
    if new.above is distinct from old.above then
        new.above_armed := true;
        new.above_sent := null;
    end if;
    if new.below is distinct from old.below then
        new.below_armed := true;
        new.below_sent := null;
    end if;
    return new;
end;
$$;
revoke all on function private_prices.rearm_price_alert() from public;
create trigger rearm_price_alert before update on private_prices.price_alert
    for each row execute function private_prices.rearm_price_alert();

grant select (symbol, above, below), insert (symbol, above, below),
    update (symbol, above, below), delete
    on private_prices.price_alert to authenticated;
create policy owner_manages_price_alert on private_prices.price_alert
    to authenticated using (private_prices.is_owner()) with check (private_prices.is_owner());

create view public.private_price_alerts with (security_invoker = true) as
select symbol, above, below from private_prices.price_alert;
revoke all on public.private_price_alerts from public, anon, authenticated;
grant select, insert, update, delete on public.private_price_alerts to authenticated;

grant select, update on private_prices.price_alert to stock_vision_publish_owner;
create policy publish_owner_price_alert on private_prices.price_alert
    to stock_vision_publish_owner using (true) with check (true);

-- Re-arms levels the newest price has left, and returns the armed ones it has reached.
create function private_prices.due_price_alerts()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
    newest private_prices.snapshot%rowtype;
    due jsonb;
begin
    select * into newest from private_prices.snapshot order by cutoff desc limit 1;
    if not found then
        return '[]';
    end if;

    update private_prices.price_alert as alert
    set above_armed = alert.above_armed
            or coalesce((item ->> 'close')::numeric < alert.above, false),
        below_armed = alert.below_armed
            or coalesce((item ->> 'close')::numeric > alert.below, false)
    from jsonb_array_elements(newest.rows) as item
    where item ->> 'symbol' = alert.symbol and jsonb_typeof(item -> 'close') = 'number';

    select coalesce(jsonb_agg(jsonb_build_object(
        'symbol', alert.symbol, 'side', side.name, 'level', side.level,
        'close', price.close, 'day', newest.session_date
    ) order by alert.symbol, side.name), '[]') into due
    from private_prices.price_alert as alert
    join (
        select item ->> 'symbol' as symbol, (item ->> 'close')::numeric as close
        from jsonb_array_elements(newest.rows) as item
        where jsonb_typeof(item -> 'close') = 'number'
    ) as price on price.symbol = alert.symbol
    cross join lateral (values
        ('above', alert.above, alert.above_armed, alert.above_sent, price.close >= alert.above),
        ('below', alert.below, alert.below_armed, alert.below_sent, price.close <= alert.below)
    ) as side (name, level, armed, sent, reached)
    where side.reached and side.armed
        and (side.sent is null or side.sent < newest.session_date);
    return due;
end;
$$;

-- Called only for notifications that were delivered, so a failed send is tried again.
-- Matching the level keeps a mark off a level changed in the meantime.
create function private_prices.mark_price_alerts(delivered jsonb)
returns void
language sql
security definer
set search_path = pg_catalog
as $$
    update private_prices.price_alert as alert
    set above_armed = false, above_sent = item.day
    from jsonb_to_recordset(delivered) as item(symbol text, side text, level numeric, day date)
    where item.side = 'above' and alert.symbol = item.symbol and alert.above = item.level;

    update private_prices.price_alert as alert
    set below_armed = false, below_sent = item.day
    from jsonb_to_recordset(delivered) as item(symbol text, side text, level numeric, day date)
    where item.side = 'below' and alert.symbol = item.symbol and alert.below = item.level;
$$;

revoke all on function private_prices.due_price_alerts() from public;
revoke all on function private_prices.mark_price_alerts(jsonb) from public;
grant execute on function private_prices.due_price_alerts() to stock_vision_writer;
grant execute on function private_prices.mark_price_alerts(jsonb) to stock_vision_writer;

grant create on schema private_prices to stock_vision_publish_owner;
grant stock_vision_publish_owner to current_user;
alter function private_prices.due_price_alerts() owner to stock_vision_publish_owner;
alter function private_prices.mark_price_alerts(jsonb) owner to stock_vision_publish_owner;
revoke stock_vision_publish_owner from current_user;
revoke create on schema private_prices from stock_vision_publish_owner;
commit;
