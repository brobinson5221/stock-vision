-- Unusual-move alerts: the owner switches them on for a ticker, and the collector sends a phone
-- notification when its move since the previous session's last stored price is at least three
-- times what is usual for it. Once a day for each ticker, within the quiet hours and daily limit
-- of the other alerts. Apply after 20261228060000 and after the collector runs the code that
-- words this alert, outside market hours; one transaction.
begin;

alter table private_prices.price_alert
    add column unusual boolean not null default false,
    add column unusual_sent date,
    drop constraint price_alert_check,
    add constraint price_alert_check
        check (above is not null or below is not null or move is not null or unusual);
grant select (unusual), insert (unusual), update (unusual)
    on private_prices.price_alert to authenticated;
create or replace view public.private_price_alerts with (security_invoker = true) as
select symbol, above, below, move, unusual from private_prices.price_alert;

-- The stock chart's alert log takes the new kind. Its level is the multiple of a usual day.
alter table private_prices.alert_log
    drop constraint alert_log_side_check,
    add constraint alert_log_side_check check (side in ('above', 'below', 'move', 'unusual'));

create or replace function private_prices.log_price_alert()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
    if new.above_sent is distinct from old.above_sent and new.above_sent is not null then
        insert into private_prices.alert_log values (new.symbol, 'above', new.above, new.above_sent)
        on conflict do nothing;
    end if;
    if new.below_sent is distinct from old.below_sent and new.below_sent is not null then
        insert into private_prices.alert_log values (new.symbol, 'below', new.below, new.below_sent)
        on conflict do nothing;
    end if;
    if new.move_sent is distinct from old.move_sent and new.move_sent is not null then
        insert into private_prices.alert_log values (new.symbol, 'move', new.move, new.move_sent)
        on conflict do nothing;
    end if;
    if new.unusual_sent is distinct from old.unusual_sent and new.unusual_sent is not null then
        insert into private_prices.alert_log values (new.symbol, 'unusual', 3, new.unusual_sent)
        on conflict do nothing;
    end if;
    return null;
end;
$$;

grant stock_vision_publish_owner to current_user;
grant create on schema private_prices to stock_vision_publish_owner;
set local role stock_vision_publish_owner;

-- Each switched-on ticker's usual day: the median absolute change between neighbouring stored
-- sessions, over up to 20 of them before the day, in percent. A day whose last sweep has no
-- fresh bar for it is not bridged. Fewer than 10 changes say too little, so no row.
-- shortcut: a session never stored at all makes one two-day change; the median barely moves.
create function private_prices.usual_moves(before_day date)
returns table (symbol text, usual numeric)
language sql
stable
set search_path = pg_catalog
as $$
    with wanted as (
        -- Asking once per ticker, not once per pair of days, keeps a long list quick.
        select alert.symbol,
            private_prices.alert_split_factor(alert.symbol, before_day - 45, before_day) <> 1
                as split
        from private_prices.price_alert as alert
        where alert.unusual
    ),
    days as (
        select session_date, max(cutoff) as cutoff,
            row_number() over (order by session_date) as number
        from (
            select session_date, cutoff
            from private_prices.snapshot
            -- 21 sessions always fit in 45 days; nothing is read when no ticker wants it.
            where session_date < before_day and session_date >= before_day - 45
                and exists (select 1 from wanted)
        ) as recent
        group by session_date
        order by session_date desc
        limit 21
    ),
    closes as (
        select item ->> 'symbol' as symbol, days.number, days.session_date,
            (item ->> 'close')::numeric as close
        from days
        join private_prices.snapshot as sweep on sweep.cutoff = days.cutoff
        cross join lateral jsonb_array_elements(sweep.rows) as item
        where item ->> 'symbol' in (select wanted.symbol from wanted)
            and jsonb_typeof(item -> 'close') = 'number'
            and (item ->> 'close')::numeric > 0
            and (item ->> 'bar_end')::timestamptz >= sweep.session_close - interval '5 minutes'
    )
    select later.symbol,
        percentile_cont(0.5) within group (order by abs(
            later.close / (earlier.close * case when wanted.split
                then private_prices.alert_split_factor(
                    later.symbol, earlier.session_date, later.session_date)
                else 1
            end) - 1
        )::double precision)::numeric * 100
    from closes as later
    join closes as earlier
        on earlier.symbol = later.symbol and earlier.number = later.number - 1
    join wanted on wanted.symbol = later.symbol
    group by later.symbol
    having count(*) >= 10
$$;

-- The sector alerts versions, with unusual moves added.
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
                -- Unrounded: its sign words the direction.
                'change', (moved.close / moved.prior - 1) * 100
            )
            from private_prices.price_alert as alert
            join private_prices.day_moves(newest.cutoff) as moved on moved.symbol = alert.symbol
            -- No division, so exactly N percent counts.
            where abs(moved.close - moved.prior) * 100 >= alert.move * moved.prior
                and (alert.move_sent is null or alert.move_sent < newest.session_date)
            union all
            select alert.symbol, 'unusual', jsonb_build_object(
                'symbol', alert.symbol, 'side', 'unusual', 'level', normal.usual,
                'close', moved.close, 'day', newest.session_date,
                'change', (moved.close / moved.prior - 1) * 100
            )
            from private_prices.price_alert as alert
            join private_prices.day_moves(newest.cutoff) as moved on moved.symbol = alert.symbol
            join private_prices.usual_moves(newest.session_date) as normal
                on normal.symbol = alert.symbol
            -- No division, so exactly three times counts.
            where alert.unusual and normal.usual > 0
                and abs(moved.close - moved.prior) * 100 >= 3 * normal.usual * moved.prior
                and (alert.unusual_sent is null or alert.unusual_sent < newest.session_date)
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
                    on moved.symbol = item ->> 'symbol'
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

    update private_prices.price_alert as alert
    set unusual_sent = item.day
    from jsonb_to_recordset(delivered) as item(symbol text, side text, day date)
    where item.side = 'unusual' and alert.symbol = item.symbol and alert.unusual;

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

revoke all on function private_prices.usual_moves(date) from public;
reset role;
revoke stock_vision_publish_owner from current_user;
revoke create on schema private_prices from stock_vision_publish_owner;
commit;
