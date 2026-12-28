-- Sector alerts: the owner sets one percent on the private page, and the collector sends a
-- phone notification when a sector's median stock has moved that far since the previous
-- session's last stored price. A sector alerts once a day in each direction, within the quiet
-- hours and daily limit that price alerts already use. The collector gets sectors from the
-- same two calls as price alerts. Apply after 20261228010000 and after the collector runs the
-- code that words a sector, outside market hours; one transaction.
begin;

alter table private_prices.alert_settings
    add column sector_move numeric check (sector_move > 0 and sector_move <= 50);
grant select (sector_move), update (sector_move) on private_prices.alert_settings to authenticated;
create or replace view public.private_alert_settings with (security_invoker = true) as
select id, quiet_start, quiet_end, daily_limit, sector_move from private_prices.alert_settings;

create table private_prices.sector_alert_sent (
    sector text not null,
    side text not null check (side in ('up', 'down')),
    day date not null,
    primary key (sector, side, day)
);
alter table private_prices.sector_alert_sent enable row level security;
grant select, insert on private_prices.sector_alert_sent to stock_vision_publish_owner;
create policy publish_owner_sector_alert_sent on private_prices.sector_alert_sent
    to stock_vision_publish_owner using (true) with check (true);

grant stock_vision_publish_owner to current_user;
grant create on schema private_prices to stock_vision_publish_owner;
set local role stock_vision_publish_owner;

-- The percent alerts versions, with sectors added.
create or replace function private_prices.due_price_alerts()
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

    select coalesce(jsonb_agg(reached.alert order by reached.place), '[]') into due
    from (
        select every.alert,
            -- Tickers first, so they get the daily limit's room; then the biggest sectors.
            row_number() over (
                order by every.name = 'sector',
                    case when every.name = 'sector'
                        then abs((every.alert ->> 'change')::numeric) end desc,
                    every.symbol, every.name
            ) as place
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
                ('above', alert.above, alert.above_armed, alert.above_sent,
                    price.close >= alert.above),
                ('below', alert.below, alert.below_armed, alert.below_sent,
                    price.close <= alert.below)
            ) as side (name, level, armed, sent, reached)
            where side.reached and side.armed
                and (side.sent is null or side.sent < newest.session_date)
            union all
            select alert.symbol, 'move', jsonb_build_object(
                'symbol', alert.symbol, 'side', 'move', 'level', alert.move,
                'close', moved.close, 'day', newest.session_date,
                'change', round((moved.close / moved.prior - 1) * 100, 2)
            )
            from private_prices.price_alert as alert
            join private_prices.day_moves(newest.cutoff) as moved on moved.symbol = alert.symbol
            -- No division, so exactly N percent counts.
            where abs(moved.close - moved.prior) * 100 >= alert.move * moved.prior
                and (alert.move_sent is null or alert.move_sent < newest.session_date)
            union all
            select sectors.sector, 'sector', jsonb_build_object(
                'sector', sectors.sector, 'side', 'sector', 'level', settings.sector_move,
                -- Unrounded: its sign records the direction. The collector rounds the text.
                'change', sectors.change, 'day', newest.session_date
            )
            from private_prices.alert_settings as settings
            cross join (
                -- The median of the sector's stocks, as the sector strip shows it: an older
                -- bar, now or at the previous close, is left out, and fewer than half of a sector cannot speak for it.
                select reference.sector,
                    percentile_cont(0.5) within group (order by
                        ((moved.close / moved.prior - 1) * 100)::double precision)::numeric as change
                from jsonb_array_elements(newest.rows) as item
                join private_prices.reference as reference on reference.symbol = item ->> 'symbol'
                left join private_prices.day_moves(newest.cutoff) as moved
                    on moved.symbol = item ->> 'symbol' and moved.prior_fresh
                    and (item ->> 'bar_end')::timestamptz >= newest.cutoff - interval '5 minutes'
                group by reference.sector
                having count(moved.symbol) * 2 >= count(*)
            ) as sectors
            where abs(sectors.change) >= settings.sector_move
                and not exists (
                    select 1 from private_prices.sector_alert_sent as sent
                    where sent.sector = sectors.sector and sent.day = newest.session_date
                        and sent.side = case when sectors.change > 0 then 'up' else 'down' end
                )
        ) as every
        order by place
        limit private_prices.alert_room(newest.cutoff, newest.session_date)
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

    update private_prices.price_alert as alert
    set move_sent = item.day
    from jsonb_to_recordset(delivered) as item(symbol text, side text, level numeric, day date)
    where item.side = 'move' and alert.symbol = item.symbol and alert.move = item.level;

    insert into private_prices.sector_alert_sent (sector, side, day)
    select item.sector, case when item.change > 0 then 'up' else 'down' end, item.day
    from jsonb_to_recordset(delivered) as item(sector text, side text, change numeric, day date)
    where item.side = 'sector'
    on conflict do nothing;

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
