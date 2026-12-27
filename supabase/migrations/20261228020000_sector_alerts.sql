-- Sector alerts: the owner sets one percent on the private page, and the collector sends a
-- phone notification when a sector's median stock has moved that far since the previous
-- session's last stored price. A sector alerts once a day in each direction, within the quiet
-- hours and daily limit that price alerts already use. Without this file nothing changes.
-- Apply outside market hours; one transaction.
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

-- The sectors past the owner's percent that have not alerted yet today. The collector passes
-- the previous session's close from its calendar, so a missed day is never compared across.
create function private_prices.due_sector_alerts(prior_close timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
    newest private_prices.snapshot%rowtype;
    prior private_prices.snapshot%rowtype;
    settings private_prices.alert_settings%rowtype;
    at_time time;
    room integer;
    due jsonb;
begin
    select * into settings from private_prices.alert_settings;
    if settings.sector_move is null then
        return '[]';
    end if;
    select * into newest from private_prices.snapshot order by cutoff desc limit 1;
    if not found then
        return '[]';
    end if;
    select * into prior from private_prices.snapshot
    where session_date < newest.session_date order by cutoff desc limit 1;
    if not found
        or prior.session_date <> (prior_close at time zone 'America/New_York')::date
        or prior.cutoff < prior_close - interval '5 minutes' then
        return '[]';
    end if;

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

    -- The same median the sector strip shows: older bars are left out, and a sector with
    -- fewer than half of its stocks comparable says nothing.
    with moves as (
        select reference.sector, compared.change
        from jsonb_array_elements(newest.rows) as now_item
        join private_prices.reference as reference on reference.symbol = now_item ->> 'symbol'
        left join lateral (
            select ((now_item ->> 'close')::numeric / (then_item ->> 'close')::numeric - 1) * 100
                as change
            from jsonb_array_elements(prior.rows) as then_item
            where then_item ->> 'symbol' = now_item ->> 'symbol'
                and jsonb_typeof(now_item -> 'close') = 'number'
                and jsonb_typeof(then_item -> 'close') = 'number'
                and (then_item ->> 'close')::numeric > 0
                and (now_item ->> 'bar_end')::timestamptz >= newest.cutoff - interval '5 minutes'
                and (then_item ->> 'bar_end')::timestamptz >= prior_close - interval '5 minutes'
        ) as compared on true
    ),
    sectors as (
        select sector,
            percentile_cont(0.5) within group (order by change::double precision)::numeric as change
        from moves
        group by sector
        having count(change) * 2 >= count(*)
    )
    select coalesce(jsonb_agg(reached.alert order by reached.size desc, reached.sector), '[]')
        into due
    from (
        select sectors.sector, abs(sectors.change) as size, jsonb_build_object(
            'sector', sectors.sector,
            'side', case when sectors.change > 0 then 'up' else 'down' end,
            'change', round(sectors.change, 2),
            'level', settings.sector_move,
            'day', newest.session_date
        ) as alert
        from sectors
        where abs(sectors.change) >= settings.sector_move
            and not exists (
                select 1 from private_prices.sector_alert_sent as sent
                where sent.sector = sectors.sector and sent.day = newest.session_date
                    and sent.side = case when sectors.change > 0 then 'up' else 'down' end
            )
        -- The biggest moves first, when the daily limit has room for only some.
        order by abs(sectors.change) desc, sectors.sector
        limit room
    ) as reached;
    return due;
end;
$$;

-- Called only for notifications that were delivered; they count toward the daily limit.
create function private_prices.mark_sector_alerts(delivered jsonb)
returns void
language sql
security definer
set search_path = pg_catalog
as $$
    with marked as (
        insert into private_prices.sector_alert_sent (sector, side, day)
        select item.sector, item.side, item.day
        from jsonb_to_recordset(delivered) as item(sector text, side text, day date)
        on conflict do nothing
        returning day
    )
    update private_prices.alert_settings as settings
    set sent_day = sent.day, sent_count = sent.total + case
            when settings.sent_day = sent.day then settings.sent_count else 0
        end
    from (select day, count(*)::integer as total from marked group by day) as sent;
$$;

revoke all on function private_prices.due_sector_alerts(timestamptz) from public;
revoke all on function private_prices.mark_sector_alerts(jsonb) from public;
grant execute on function private_prices.due_sector_alerts(timestamptz) to stock_vision_writer;
grant execute on function private_prices.mark_sector_alerts(jsonb) to stock_vision_writer;

grant create on schema private_prices to stock_vision_publish_owner;
grant stock_vision_publish_owner to current_user;
alter function private_prices.due_sector_alerts(timestamptz) owner to stock_vision_publish_owner;
alter function private_prices.mark_sector_alerts(jsonb) owner to stock_vision_publish_owner;
revoke stock_vision_publish_owner from current_user;
revoke create on schema private_prices from stock_vision_publish_owner;
commit;
