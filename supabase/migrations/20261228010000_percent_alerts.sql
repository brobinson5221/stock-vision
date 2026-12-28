-- "Moves N% in a day" alerts beside the price levels: the change from the last stored price of
-- the previous session, either direction, at most once a day for each ticker. They share the
-- quiet hours and daily limit of the price levels. Apply only after the collector runs the
-- code that words a move, outside market hours; one transaction.
begin;

alter table private_prices.price_alert
    add column move numeric check (move > 0 and move < 1000),
    add column move_sent date,
    drop constraint price_alert_check,
    add constraint price_alert_check
        check (above is not null or below is not null or move is not null);
grant select (move), insert (move), update (move) on private_prices.price_alert to authenticated;

create or replace view public.private_price_alerts with (security_invoker = true) as
select symbol, above, below, move from private_prices.price_alert;

-- A changed level or percent starts over.
create or replace function private_prices.rearm_price_alert()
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
    if new.move is distinct from old.move then
        new.move_sent := null;
    end if;
    return new;
end;
$$;

grant stock_vision_publish_owner to current_user;
grant create on schema private_prices to stock_vision_publish_owner;
set local role stock_vision_publish_owner;

-- What one share's earlier price is multiplied by after a split. 1 until the split warnings
-- migration is applied, in whichever order the two are.
create function private_prices.alert_split_factor(ticker text, after_day date, through_day date)
returns numeric
language plpgsql
stable
set search_path = pg_catalog
as $$
declare
    factor numeric := 1;
begin
    if to_regprocedure('private_prices.split_factor(text,date,date)') is not null then
        execute 'select private_prices.split_factor($1, $2, $3)'
            into factor using ticker, after_day, through_day;
    end if;
    return factor;
end;
$$;

-- Each symbol's price at one sweep beside its price at the last stored sweep of the session
-- before, in the same shares. The collector knows the market calendar and names that session
-- in `stock_vision.previous_session`; with no name, or nothing stored for it, there are no
-- moves, since the change would not be one day's. A bar over five minutes old, now or at that
-- close, is left out.
create function private_prices.day_moves(at_cutoff timestamptz)
returns table (symbol text, close numeric, prior numeric)
language sql
stable
set search_path = pg_catalog
as $$
    with newest as (
        select session_date, rows from private_prices.snapshot where cutoff = at_cutoff
    ),
    before as (
        select snapshot.session_date, snapshot.session_close, snapshot.rows
        from private_prices.snapshot, newest
        where snapshot.session_date < newest.session_date
            and snapshot.session_date
                = nullif(current_setting('stock_vision.previous_session', true), '')::date
        order by snapshot.cutoff desc limit 1
    )
    select now_item ->> 'symbol', (now_item ->> 'close')::numeric,
        (then_item ->> 'close')::numeric * private_prices.alert_split_factor(
            now_item ->> 'symbol', before.session_date, newest.session_date)
    from newest
    cross join before
    cross join lateral jsonb_array_elements(newest.rows) as now_item
    join lateral jsonb_array_elements(before.rows) as then_item
        on then_item ->> 'symbol' = now_item ->> 'symbol'
    where jsonb_typeof(now_item -> 'close') = 'number'
        and jsonb_typeof(then_item -> 'close') = 'number'
        and (then_item ->> 'close')::numeric > 0
        and (now_item ->> 'bar_end')::timestamptz >= at_cutoff - interval '5 minutes'
        and (then_item ->> 'bar_end')::timestamptz >= before.session_close - interval '5 minutes'
$$;

-- How many more alerts may go out at this sweep: none in quiet hours, null for no limit.
create function private_prices.alert_room(at_cutoff timestamptz, day date)
returns integer
language sql
stable
set search_path = pg_catalog
as $$
    select case
        when case
            when quiet_start < quiet_end
                then at_time >= quiet_start and at_time < quiet_end
            else at_time >= quiet_start or at_time < quiet_end
        end then 0
        when daily_limit is not null
            then greatest(daily_limit - case when sent_day = day then sent_count else 0 end, 0)
    end
    from private_prices.alert_settings,
        lateral (select (at_cutoff at time zone 'America/New_York')::time as at_time) as clock
$$;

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

    select coalesce(jsonb_agg(reached.alert order by reached.symbol, reached.name), '[]') into due
    from (
        select every.symbol, every.name, every.alert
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
        ) as every
        order by every.symbol, every.name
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

revoke all on function private_prices.alert_split_factor(text, date, date) from public;
revoke all on function private_prices.day_moves(timestamptz) from public;
revoke all on function private_prices.alert_room(timestamptz, date) from public;
reset role;
revoke stock_vision_publish_owner from current_user;
revoke create on schema private_prices from stock_vision_publish_owner;
commit;
