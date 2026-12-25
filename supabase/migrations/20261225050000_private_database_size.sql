-- For the owner-only storage gauge: the space Supabase counts toward its quota (every database,
-- as its docs measure it), and what the stored sweeps take, to estimate where it levels off.
-- Apply outside market hours.
begin;

create view public.private_database_size with (security_invoker = true) as
select
    (
        select sum(pg_database_size(datname)) from pg_database
        where has_database_privilege(datname, 'CONNECT')
    )::bigint as bytes,
    pg_total_relation_size('private_prices.snapshot') as snapshot_bytes,
    (select count(distinct session_date) from private_prices.snapshot) as sessions
where private_prices.is_owner();

revoke all on public.private_database_size from public, anon, authenticated;
grant select on public.private_database_size to authenticated;

commit;
