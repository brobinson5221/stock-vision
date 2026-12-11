-- Private S&P 500 snapshots for the owner-only screener.
-- The collector writes only through private_prices.publish_snapshot and
-- private_prices.record_collector_day. The owner reads through the
-- security_invoker views in public; nobody else reads anything.
-- After applying: set the writer password and add the owner's user id, as the
-- runbook describes. Neither belongs in Git.

create schema private_prices;
revoke all on schema private_prices from public;

create table private_prices.owner (
    user_id uuid primary key
);

create table private_prices.snapshot (
    id bigint generated always as identity primary key,
    session_date date not null,
    session_open timestamptz not null,
    session_close timestamptz not null,
    cutoff timestamptz not null unique,
    universe_sha256 text not null check (universe_sha256 ~ '^[0-9a-f]{64}$'),
    symbol_count integer not null check (symbol_count > 0),
    fresh integer not null,
    missing integer not null,
    published_at timestamptz not null default now(),
    rows jsonb not null,
    check (date_trunc('minute', cutoff) = cutoff),
    check (session_open < cutoff and cutoff <= session_close),
    check (jsonb_typeof(rows) = 'array' and jsonb_array_length(rows) = symbol_count),
    check (fresh between 0 and symbol_count and missing between 0 and symbol_count)
);

create table private_prices.reference (
    symbol text primary key check (symbol ~ '^[A-Z][A-Z0-9.-]*$'),
    name text not null check (length(trim(name)) > 0),
    sector text not null check (length(trim(sector)) between 1 and 100),
    as_of date not null
);

create table private_prices.collector_day (
    session_date date primary key,
    status text not null check (status in ('collecting', 'start_window_missed', 'universe_invalid')),
    updated_at timestamptz not null default now()
);

alter table private_prices.owner enable row level security;
alter table private_prices.snapshot enable row level security;
alter table private_prices.reference enable row level security;
alter table private_prices.collector_day enable row level security;

-- Owns the two write functions so the login role never holds table rights.
create role stock_vision_publish_owner nologin;
-- The collector's login. The runbook sets its password; until then it cannot log in.
create role stock_vision_writer nologin;

grant usage on schema private_prices to stock_vision_publish_owner, stock_vision_writer;
grant select, insert, delete on private_prices.snapshot to stock_vision_publish_owner;
grant select, insert, update on private_prices.collector_day to stock_vision_publish_owner;
create policy publish_owner_snapshot on private_prices.snapshot
    to stock_vision_publish_owner using (true) with check (true);
create policy publish_owner_collector_day on private_prices.collector_day
    to stock_vision_publish_owner using (true) with check (true);

create function private_prices.is_owner()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog
as $$
    select coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
        and exists (select 1 from private_prices.owner where user_id = auth.uid());
$$;
revoke all on function private_prices.is_owner() from public;

create function private_prices.publish_snapshot(payload jsonb)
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
            raise exception 'invalid price row for %', item ->> 'symbol' using errcode = '22023';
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

create function private_prices.record_collector_day(day date, day_status text)
returns void
language sql
security definer
set search_path = pg_catalog
as $$
    insert into private_prices.collector_day (session_date, status)
    values (day, day_status)
    on conflict (session_date)
    do update set status = excluded.status, updated_at = now()
    -- A late restart on a day that already published keeps the day's status;
    -- the worker log still records the missed start.
    where excluded.status <> 'start_window_missed'
        or not exists (
            select 1 from private_prices.snapshot
            where snapshot.session_date = excluded.session_date
        );
$$;

-- Set execute rights first: ALTER OWNER carries them over, and afterwards the
-- migrating role no longer owns the functions and could not change them.
revoke all on function private_prices.publish_snapshot(jsonb) from public;
revoke all on function private_prices.record_collector_day(date, text) from public;
grant execute on function private_prices.publish_snapshot(jsonb) to stock_vision_writer;
grant execute on function private_prices.record_collector_day(date, text) to stock_vision_writer;

-- Hosted Supabase runs migrations as a non-superuser, so a new owner needs CREATE
-- on the schema and the migrating role must be able to SET ROLE to it. Both
-- rights are dropped again once the functions have moved.
grant create on schema private_prices to stock_vision_publish_owner;
grant stock_vision_publish_owner to current_user;
alter function private_prices.publish_snapshot(jsonb) owner to stock_vision_publish_owner;
alter function private_prices.record_collector_day(date, text) owner to stock_vision_publish_owner;
revoke stock_vision_publish_owner from current_user;
revoke create on schema private_prices from stock_vision_publish_owner;

-- Owner reads: schema usage and table SELECT are needed because the views run as the caller.
grant usage on schema private_prices to authenticated;
grant execute on function private_prices.is_owner() to authenticated;
grant select on private_prices.snapshot, private_prices.reference, private_prices.collector_day
    to authenticated;
create policy owner_reads_snapshot on private_prices.snapshot
    for select to authenticated using (private_prices.is_owner());
create policy owner_reads_reference on private_prices.reference
    for select to authenticated using (private_prices.is_owner());
create policy owner_reads_collector_day on private_prices.collector_day
    for select to authenticated using (private_prices.is_owner());

create view public.latest_private_snapshot with (security_invoker = true) as
select session_date, session_open, session_close, cutoff, universe_sha256,
    symbol_count, fresh, missing, published_at, rows
from private_prices.snapshot
order by cutoff desc
limit 1;

create view public.private_reference with (security_invoker = true) as
select symbol, name, sector, as_of from private_prices.reference;

create view public.private_collector_days with (security_invoker = true) as
select session_date, status, updated_at
from private_prices.collector_day
order by session_date desc
limit 10;

-- Supabase grants new public objects to anon and authenticated by default.
revoke all on public.latest_private_snapshot, public.private_reference,
    public.private_collector_days from public, anon, authenticated;
grant select on public.latest_private_snapshot, public.private_reference,
    public.private_collector_days to authenticated;
