-- The morning briefing email's moves: the last stored sweep of the latest session before
-- the given day against the last one of the session before that. The writer gets only the
-- totals and the five largest moves each way; it still cannot read any table. Apply
-- outside market hours.
begin;

grant stock_vision_publish_owner to current_user;
grant create on schema private_prices to stock_vision_publish_owner;

create function private_prices.morning_brief(brief_day date)
returns text
language sql
stable
security definer
set search_path = pg_catalog
as $$
    with latest as (
        select session_date, cutoff, rows from private_prices.snapshot
        where session_date < brief_day order by cutoff desc limit 1
    ),
    prior as (
        select session_date, rows from private_prices.snapshot
        where session_date < (select session_date from latest) order by cutoff desc limit 1
    ),
    moves as (
        select now_item ->> 'symbol' as symbol,
            (now_item ->> 'close')::numeric as close,
            round(((now_item ->> 'close')::numeric / (then_item ->> 'close')::numeric - 1) * 100, 2)
                as change
        from latest
        cross join prior
        cross join lateral jsonb_array_elements(latest.rows) as now_item
        join lateral jsonb_array_elements(prior.rows) as then_item
            on then_item ->> 'symbol' = now_item ->> 'symbol'
        where jsonb_typeof(now_item -> 'close') = 'number'
            and jsonb_typeof(then_item -> 'close') = 'number'
            and (then_item ->> 'close')::numeric > 0
    )
    select jsonb_build_object(
        'session_date', (select session_date from latest),
        'cutoff', (select cutoff from latest),
        'prior_date', (select session_date from prior),
        'up', (select count(*) from moves where change > 0),
        'down', (select count(*) from moves where change < 0),
        'unchanged', (select count(*) from moves where change = 0),
        'gainers', (
            select coalesce(jsonb_agg(to_jsonb(top) order by change desc, symbol), '[]')
            from (select * from moves where change > 0 order by change desc, symbol limit 5) as top
        ),
        'losers', (
            select coalesce(jsonb_agg(to_jsonb(top) order by change, symbol), '[]')
            from (select * from moves where change < 0 order by change, symbol limit 5) as top
        )
    )::text;
$$;

revoke all on function private_prices.morning_brief(date) from public;
grant execute on function private_prices.morning_brief(date) to stock_vision_writer;
alter function private_prices.morning_brief(date) owner to stock_vision_publish_owner;

revoke stock_vision_publish_owner from current_user;
revoke create on schema private_prices from stock_vision_publish_owner;
commit;
