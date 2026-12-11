-- Hardening from the PR 84 security review. Apply after the first migration,
-- outside market hours; it changes no table and no grant. One transaction, so a
-- failure never leaves the migrating role with the function owner's rights.
begin;

-- The writer is the collector's only login. By default for its sessions, a
-- server-side timeout ends a hung statement before the collector's 15-second
-- wait gives up on it (a client can still change it in its own session), an idle open
-- transaction cannot hold the publish lock, and a leaked password cannot use up
-- the project's connections. The collector opens one connection per write and
-- retries once, so five leaves room for a slow write to overlap the next one.
alter role stock_vision_writer connection limit 5;
alter role stock_vision_writer set statement_timeout = '10s';
alter role stock_vision_writer set idle_in_transaction_session_timeout = '30s';

-- Same function, but a rejected price row no longer names its ticker, so error
-- text and database logs never carry list contents. CREATE OR REPLACE keeps the
-- owner and execute rights; the migrating role needs the owner's rights for it,
-- and gives them up again afterwards, as in the first migration.
grant stock_vision_publish_owner to current_user;
create or replace function private_prices.publish_snapshot(payload jsonb)
returns text
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
    header jsonb := payload - 'rows';
    item jsonb;
    previous_symbol text := '';
    close_value jsonb;
    bar_end timestamptz;
    new_cutoff timestamptz;
    new_open timestamptz;
    new_close timestamptz;
    new_date date;
    row_count integer;
    missing_count integer := 0;
    fresh_count integer;
    existing private_prices.snapshot%rowtype;
begin
    -- One publisher at a time, so the newest-cutoff check and the insert cannot interleave.
    perform pg_advisory_xact_lock(hashtext('stock_vision_publish_snapshot'));

    -- coalesce: a test on an absent key is NULL, and IF would skip the rejection.
    if coalesce(jsonb_typeof(payload) <> 'object' or jsonb_typeof(payload -> 'rows') <> 'array'
        or (select count(*) from jsonb_object_keys(payload)) <> 7
        or not payload ?& array['session_date', 'session_open', 'session_close', 'cutoff',
            'universe_sha256', 'fresh', 'rows'], true) then
        raise exception 'invalid snapshot payload' using errcode = '22023';
    end if;
    new_cutoff := (payload ->> 'cutoff')::timestamptz;
    new_open := (payload ->> 'session_open')::timestamptz;
    new_close := (payload ->> 'session_close')::timestamptz;
    new_date := (payload ->> 'session_date')::date;
    fresh_count := (payload ->> 'fresh')::integer;
    row_count := jsonb_array_length(payload -> 'rows');
    if new_cutoff is null or new_open is null or new_close is null or new_date is null
        or fresh_count is null or row_count = 0
        -- A cutoff from the future would prune every real snapshot.
        or new_cutoff > now() + interval '5 minutes'
        or (new_open at time zone 'America/New_York')::date <> new_date
        or (new_close at time zone 'America/New_York')::date <> new_date then
        raise exception 'invalid snapshot header' using errcode = '22023';
    end if;

    for item in select value from jsonb_array_elements(payload -> 'rows') loop
        if coalesce(jsonb_typeof(item) <> 'object'
            or (select count(*) from jsonb_object_keys(item)) <> 3
            or not item ?& array['symbol', 'close', 'bar_end']
            or jsonb_typeof(item -> 'symbol') <> 'string'
            or not (item ->> 'symbol') ~ '^[A-Z][A-Z0-9.-]*$'
            or (item ->> 'symbol') collate "C" <= previous_symbol collate "C", true) then
            raise exception 'invalid row or unsorted symbol' using errcode = '22023';
        end if;
        previous_symbol := item ->> 'symbol';
        close_value := item -> 'close';
        if jsonb_typeof(close_value) = 'null' and jsonb_typeof(item -> 'bar_end') = 'null' then
            missing_count := missing_count + 1;
            continue;
        end if;
        bar_end := (item ->> 'bar_end')::timestamptz;
        if coalesce(jsonb_typeof(close_value) <> 'number' or (close_value::text)::numeric <= 0
            or bar_end is null or date_trunc('minute', bar_end) <> bar_end
            or bar_end <= new_open or bar_end > new_cutoff, true) then
            raise exception 'invalid price row' using errcode = '22023';
        end if;
    end loop;
    if fresh_count < 0 or fresh_count > row_count - missing_count then
        raise exception 'invalid fresh count' using errcode = '22023';
    end if;

    select * into existing from private_prices.snapshot where cutoff = new_cutoff;
    if found then
        -- A retry after a lost acknowledgment repeats the same payload.
        if existing.rows = payload -> 'rows' and existing.session_date = new_date
            and existing.session_open = new_open and existing.session_close = new_close
            and existing.universe_sha256 = header ->> 'universe_sha256'
            and existing.fresh = fresh_count then
            return 'duplicate';
        end if;
        raise exception 'a different snapshot exists for this cutoff' using errcode = '23505';
    end if;
    if exists (select 1 from private_prices.snapshot where cutoff > new_cutoff) then
        raise exception 'a newer snapshot already exists' using errcode = '22023';
    end if;

    insert into private_prices.snapshot (
        session_date, session_open, session_close, cutoff, universe_sha256,
        symbol_count, fresh, missing, rows
    ) values (
        new_date, new_open, new_close, new_cutoff, header ->> 'universe_sha256',
        row_count, fresh_count, missing_count, payload -> 'rows'
    );
    delete from private_prices.snapshot where cutoff < new_cutoff - interval '7 days';
    return 'published';
end;
$$;
revoke stock_vision_publish_owner from current_user;
commit;
