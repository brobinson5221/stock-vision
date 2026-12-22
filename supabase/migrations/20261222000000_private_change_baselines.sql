-- Comparison prices for the owner-only "Today's movers" and "Since last close" views:
-- the first stored sweep of the latest session, and the last stored sweep of the session
-- before it. The caller's row security on the snapshot table applies.
create view public.private_change_baselines with (security_invoker = true) as
(
    select 'movers' as screen, session_date, cutoff, rows
    from private_prices.snapshot
    where session_date = (select max(session_date) from private_prices.snapshot)
    order by cutoff
    limit 1
)
union all
(
    select 'close' as screen, session_date, cutoff, rows
    from private_prices.snapshot
    where session_date < (select max(session_date) from private_prices.snapshot)
    order by cutoff desc
    limit 1
);

revoke all on public.private_change_baselines from public, anon, authenticated;
grant select on public.private_change_baselines to authenticated;
