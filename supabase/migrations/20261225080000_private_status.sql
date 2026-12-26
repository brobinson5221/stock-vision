-- For the private status page: whether each email went out, and how many sweeps each recent
-- session stored. The collector records its emails; the owner reads both. Apply outside
-- market hours.
begin;

create table private_prices.email_log (
    report text not null check (
        report in ('morning_brief', 'weekly_report', 'weekend_recap', 'monthly_recap')
    ),
    session_date date not null,
    sent boolean not null,
    recorded_at timestamptz not null default now(),
    primary key (report, session_date)
);
alter table private_prices.email_log enable row level security;

grant select, insert, update, delete on private_prices.email_log to stock_vision_publish_owner;
create policy publish_owner_email_log on private_prices.email_log
    to stock_vision_publish_owner using (true) with check (true);

grant select on private_prices.email_log to authenticated;
create policy owner_reads_email_log on private_prices.email_log
    for select to authenticated using (private_prices.is_owner());

grant stock_vision_publish_owner to current_user;
grant create on schema private_prices to stock_vision_publish_owner;

create function private_prices.record_email(report text, day date, sent boolean)
returns text
language plpgsql
security definer
set search_path = pg_catalog
as $$
begin
    -- A sent email stays sent: a later retry or restart cannot mark it failed.
    insert into private_prices.email_log as stored (report, session_date, sent)
    values (record_email.report, record_email.day, record_email.sent)
    on conflict on constraint email_log_pkey do update
        set sent = excluded.sent, recorded_at = excluded.recorded_at
        where not stored.sent;
    delete from private_prices.email_log where session_date < record_email.day - 90;
    return 'recorded';
end;
$$;

revoke all on function private_prices.record_email(text, date, boolean) from public;
grant execute on function private_prices.record_email(text, date, boolean)
    to stock_vision_writer;
alter function private_prices.record_email(text, date, boolean)
    owner to stock_vision_publish_owner;

revoke stock_vision_publish_owner from current_user;
revoke create on schema private_prices from stock_vision_publish_owner;

create view public.private_emails with (security_invoker = true) as
select report, session_date, sent, recorded_at
from private_prices.email_log;

create view public.private_sweep_days with (security_invoker = true) as
select session_date, count(*) as stored
from private_prices.snapshot
where session_date >= current_date - 30
group by session_date;

revoke all on public.private_emails, public.private_sweep_days from public, anon, authenticated;
grant select on public.private_emails, public.private_sweep_days to authenticated;
commit;
