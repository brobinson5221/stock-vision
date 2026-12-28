-- A log of delivered price and percent alerts, for the marks on a stock's chart. A trigger
-- writes it when an alert's "sent" day is set, so no alert function changes. Sector alerts are
-- already kept in sector_alert_sent; one view shows the owner both.
-- Apply after 20261228020000, outside market hours; one transaction.
begin;

create table private_prices.alert_log (
    symbol text not null,
    side text not null check (side in ('above', 'below', 'move')),
    level numeric not null,
    day date not null,
    primary key (symbol, side, day, level)
);
alter table private_prices.alert_log enable row level security;

-- All that is known of earlier alerts: the last day each level was sent.
insert into private_prices.alert_log (symbol, side, level, day)
select symbol, side.name, side.level, side.sent
from private_prices.price_alert
cross join lateral (values ('above', above, above_sent), ('below', below, below_sent),
    ('move', move, move_sent)) as side (name, level, sent)
where side.sent is not null and side.level is not null;

create function private_prices.log_price_alert()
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
    return null;
end;
$$;
revoke all on function private_prices.log_price_alert() from public;
create trigger log_price_alert after update on private_prices.price_alert
    for each row execute function private_prices.log_price_alert();

-- The mark function runs as this role, so the trigger does too.
grant select, insert on private_prices.alert_log to stock_vision_publish_owner;
create policy publish_owner_alert_log on private_prices.alert_log
    to stock_vision_publish_owner using (true) with check (true);

grant select on private_prices.alert_log, private_prices.sector_alert_sent to authenticated;
create policy owner_reads_alert_log on private_prices.alert_log
    for select to authenticated using (private_prices.is_owner());
create policy owner_reads_sector_alert_sent on private_prices.sector_alert_sent
    for select to authenticated using (private_prices.is_owner());

create view public.private_alert_log with (security_invoker = true) as
select symbol as subject, side, level, day from private_prices.alert_log
union all
select sector, side, null::numeric, day from private_prices.sector_alert_sent;
revoke all on public.private_alert_log from public, anon, authenticated;
grant select on public.private_alert_log to authenticated;
commit;
