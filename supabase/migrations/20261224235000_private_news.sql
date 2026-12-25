-- Up to five recent headlines per ticker for the owner-only stock page. The
-- writer upserts rows and reads nothing back. Apply outside market hours.
begin;

create table private_prices.news (
    symbol text primary key check (symbol ~ '^[A-Z][A-Z0-9.-]*$'),
    items jsonb not null,
    fetched_at timestamptz not null default now()
);
alter table private_prices.news enable row level security;
grant select, insert, update, delete on private_prices.news to stock_vision_publish_owner;
create policy publish_owner_news on private_prices.news
    to stock_vision_publish_owner using (true) with check (true);
grant select on private_prices.news to authenticated;
create policy owner_reads_news on private_prices.news
    for select to authenticated using (private_prices.is_owner());

create view public.private_news with (security_invoker = true) as
select symbol, items, fetched_at from private_prices.news;
revoke all on public.private_news from public, anon, authenticated;
grant select on public.private_news to authenticated;

grant stock_vision_publish_owner to current_user;
grant create on schema private_prices to stock_vision_publish_owner;

create function private_prices.publish_news(payload jsonb)
returns text
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
    entry jsonb;
    story jsonb;
    previous_symbol text := '';
begin
    perform pg_advisory_xact_lock(hashtext('stock_vision_publish_news'));
    if coalesce(jsonb_typeof(payload) <> 'array' or jsonb_array_length(payload) = 0, true) then
        raise exception 'invalid news payload' using errcode = '22023';
    end if;
    -- Checked here so a constraint error never puts a ticker in error text.
    for entry in select value from jsonb_array_elements(payload) loop
        if coalesce(jsonb_typeof(entry) <> 'object'
            or (select count(*) from jsonb_object_keys(entry)) <> 2
            or jsonb_typeof(entry -> 'symbol') <> 'string'
            or not (entry ->> 'symbol') ~ '^[A-Z][A-Z0-9.-]*$'
            or (entry ->> 'symbol') collate "C" <= previous_symbol collate "C"
            or jsonb_typeof(entry -> 'items') <> 'array', true) then
            raise exception 'invalid row or unsorted symbol' using errcode = '22023';
        end if;
        if jsonb_array_length(entry -> 'items') > 5 then
            raise exception 'too many stories' using errcode = '22023';
        end if;
        previous_symbol := entry ->> 'symbol';
        for story in select value from jsonb_array_elements(entry -> 'items') loop
            if coalesce(jsonb_typeof(story) <> 'object'
                or (select count(*) from jsonb_object_keys(story)) <> 4
                or jsonb_typeof(story -> 'headline') <> 'string'
                or jsonb_typeof(story -> 'source') <> 'string'
                or jsonb_typeof(story -> 'url') <> 'string'
                or jsonb_typeof(story -> 'published_at') <> 'string'
                or length(story ->> 'headline') not between 1 and 300
                or length(story ->> 'source') > 100
                or length(story ->> 'url') > 1000
                or not starts_with(story ->> 'url', 'https://'), true) then
                raise exception 'invalid story' using errcode = '22023';
            end if;
        end loop;
    end loop;

    -- A symbol left out of the payload (Finnhub did not answer) keeps its row and
    -- date; only symbols that left the newest snapshot are dropped.
    delete from private_prices.news where symbol not in (
        select item ->> 'symbol'
        from (select rows from private_prices.snapshot order by cutoff desc limit 1) as newest,
            jsonb_array_elements(newest.rows) as item
    );
    insert into private_prices.news (symbol, items)
    select symbol, items from jsonb_to_recordset(payload) as incoming(symbol text, items jsonb)
    on conflict (symbol) do update set items = excluded.items, fetched_at = now();
    return 'published';
end;
$$;

revoke all on function private_prices.publish_news(jsonb) from public;
grant execute on function private_prices.publish_news(jsonb) to stock_vision_writer;
alter function private_prices.publish_news(jsonb) owner to stock_vision_publish_owner;

revoke stock_vision_publish_owner from current_user;
revoke create on schema private_prices from stock_vision_publish_owner;
commit;
