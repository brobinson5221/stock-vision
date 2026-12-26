-- Quiet hours and a daily limit for price alerts. A held alert stays armed, so it is sent at
-- the first check afterwards if the price is still past the level. The collector's calls are
-- unchanged: without this file it sends as before.
-- Apply outside market hours; one transaction.
begin;

create table private_prices.alert_settings (
    id boolean primary key default true check (id),
    -- Eastern time; the start is quiet and the end is not. It may run past midnight.
    quiet_start time,
    quiet_end time,
    daily_limit integer check (daily_limit between 1 and 500),
    -- Alerts delivered on sent_day, counted here so removing a level frees no room.
    sent_day date,
    sent_count integer not null default 0,
    check ((quiet_start is null) = (quiet_end is null)),
    check (quiet_start is distinct from quiet_end or quiet_start is null)
);
alter table private_prices.alert_settings enable row level security;
insert into private_prices.alert_settings default values;

grant select (id, quiet_start, quiet_end, daily_limit), update (quiet_start, quiet_end, daily_limit)
    on private_prices.alert_settings to authenticated;
create policy owner_manages_alert_settings on private_prices.alert_settings
    to authenticated using (private_prices.is_owner()) with check (private_prices.is_owner());

create view public.private_alert_settings with (security_invoker = true) as
select id, quiet_start, quiet_end, daily_limit from private_prices.alert_settings;
revoke all on public.private_alert_settings from public, anon, authenticated;
grant select, update on public.private_alert_settings to authenticated;

grant select, update on private_prices.alert_settings to stock_vision_publish_owner;
create policy publish_owner_alert_settings on private_prices.alert_settings
    to stock_vision_publish_owner using (true) with check (true);

grant create on schema private_prices to stock_vision_publish_owner;
grant stock_vision_publish_owner to current_user;
set local role stock_vision_publish_owner;

create or replace function private_prices.due_price_alerts()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
    newest private_prices.snapshot%rowtype;
    settings private_prices.alert_settings%rowtype;
    at_time time;
    room integer;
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

    select * into settings from private_prices.alert_settings;
    at_time := (newest.cutoff at time zone 'America/New_York')::time;
    if (case
        when settings.quiet_start < settings.quiet_end
            then at_time >= settings.quiet_start and at_time < settings.quiet_end
        else at_time >= settings.quiet_start or at_time < settings.quiet_end
    end) then
        return '[]';
    end if;
    -- Null is no limit.
    if settings.daily_limit is not null then
        room := greatest(settings.daily_limit - case
            when settings.sent_day = newest.session_date then settings.sent_count else 0
        end, 0);
    end if;

    select coalesce(jsonb_agg(reached.alert order by reached.symbol, reached.name), '[]') into due
    from (
        select alert.symbol, side.name, jsonb_build_object(
            'symbol', alert.symbol, 'side', side.name, 'level', side.level,
            'close', price.close, 'day', newest.session_date
        ) as alert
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
            and (side.sent is null or side.sent < newest.session_date)
        order by alert.symbol, side.name
        limit room
    ) as reached;
    return due;
end;
$$;

create or replace function private_prices.mark_price_alerts(delivered jsonb)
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

reset role;
revoke stock_vision_publish_owner from current_user;
revoke create on schema private_prices from stock_vision_publish_owner;
commit;
