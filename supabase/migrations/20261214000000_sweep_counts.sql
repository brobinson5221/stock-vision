-- Counts for the weekly report. The writer gets dates, counts, and day statuses
-- only; it still cannot read any table. Apply outside market hours.
begin;

grant stock_vision_publish_owner to current_user;
grant create on schema private_prices to stock_vision_publish_owner;

create function private_prices.sweep_counts(first_day date, last_day date)
returns text
language sql
stable
security definer
set search_path = pg_catalog
as $$
    select coalesce(
        jsonb_object_agg(session_date, jsonb_build_object('stored', coalesce(stored, 0), 'status', status)),
        '{}'::jsonb
    )::text
    from (
        select session_date, count(*) as stored from private_prices.snapshot
        where session_date between first_day and last_day group by session_date
    ) as sweeps
    full join (
        select session_date, status from private_prices.collector_day
        where session_date between first_day and last_day
    ) as days using (session_date);
$$;

revoke all on function private_prices.sweep_counts(date, date) from public;
grant execute on function private_prices.sweep_counts(date, date) to stock_vision_writer;
alter function private_prices.sweep_counts(date, date) owner to stock_vision_publish_owner;

revoke stock_vision_publish_owner from current_user;
revoke create on schema private_prices from stock_vision_publish_owner;
commit;
