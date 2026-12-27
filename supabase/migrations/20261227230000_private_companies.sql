-- Website, industry and a short description per ticker for the owner-only stock
-- page. The writer upserts rows and reads nothing back. Apply outside market hours.
begin;

create table private_prices.companies (
    symbol text primary key check (symbol ~ '^[A-Z][A-Z0-9.-]*$'),
    website text,
    industry text,
    description text,
    article text,
    fetched_at timestamptz not null default now()
);
alter table private_prices.companies enable row level security;
grant select, insert, update, delete on private_prices.companies to stock_vision_publish_owner;
create policy publish_owner_companies on private_prices.companies
    to stock_vision_publish_owner using (true) with check (true);
grant select on private_prices.companies to authenticated;
create policy owner_reads_companies on private_prices.companies
    for select to authenticated using (private_prices.is_owner());

create view public.private_companies with (security_invoker = true) as
select symbol, website, industry, description, article, fetched_at
from private_prices.companies;
revoke all on public.private_companies from public, anon, authenticated;
grant select on public.private_companies to authenticated;

grant stock_vision_publish_owner to current_user;
grant create on schema private_prices to stock_vision_publish_owner;

create function private_prices.publish_companies(payload jsonb)
returns text
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
    entry jsonb;
    previous_symbol text := '';
    field record;
begin
    perform pg_advisory_xact_lock(hashtext('stock_vision_publish_companies'));
    if coalesce(jsonb_typeof(payload) <> 'array' or jsonb_array_length(payload) = 0, true) then
        raise exception 'invalid companies payload' using errcode = '22023';
    end if;
    -- Checked here so a constraint error never puts a ticker in error text.
    for entry in select value from jsonb_array_elements(payload) loop
        if coalesce(jsonb_typeof(entry) <> 'object'
            or (select count(*) from jsonb_object_keys(entry)) <> 5
            or jsonb_typeof(entry -> 'symbol') <> 'string'
            or not (entry ->> 'symbol') ~ '^[A-Z][A-Z0-9.-]*$'
            or (entry ->> 'symbol') collate "C" <= previous_symbol collate "C", true) then
            raise exception 'invalid row or unsorted symbol' using errcode = '22023';
        end if;
        previous_symbol := entry ->> 'symbol';
        -- Each field is present: null, or text that is not too long.
        for field in select * from (values
            ('website', 300, '^https?://'),
            ('industry', 100, '.'),
            ('description', 1500, '.'),
            ('article', 500, '^https://en\.wikipedia\.org/wiki/')
        ) as fields(name, longest, shape) loop
            if (entry -> field.name) is distinct from 'null'::jsonb
                and coalesce(jsonb_typeof(entry -> field.name) <> 'string'
                    or length(entry ->> field.name) > field.longest
                    or not (entry ->> field.name) ~ field.shape, true) then
                raise exception 'invalid field' using errcode = '22023';
            end if;
        end loop;
        -- The description's licence needs its article link.
        if (entry ->> 'description') is not null and (entry ->> 'article') is null then
            raise exception 'description without article' using errcode = '22023';
        end if;
    end loop;

    -- A symbol left out of the payload keeps its row and date; only symbols
    -- that left the newest snapshot are dropped.
    delete from private_prices.companies where symbol not in (
        select item ->> 'symbol'
        from (select rows from private_prices.snapshot order by cutoff desc limit 1) as newest,
            jsonb_array_elements(newest.rows) as item
    );
    insert into private_prices.companies as stored
        (symbol, website, industry, description, article)
    select symbol, website, industry, description, article
    from jsonb_to_recordset(payload) as incoming(
        symbol text, website text, industry text, description text, article text
    )
    -- A source that has nothing today does not erase what it had.
    on conflict (symbol) do update set
        website = coalesce(excluded.website, stored.website),
        industry = coalesce(excluded.industry, stored.industry),
        description = coalesce(excluded.description, stored.description),
        article = coalesce(excluded.article, stored.article),
        fetched_at = now();
    return 'published';
end;
$$;

revoke all on function private_prices.publish_companies(jsonb) from public;
grant execute on function private_prices.publish_companies(jsonb) to stock_vision_writer;
alter function private_prices.publish_companies(jsonb) owner to stock_vision_publish_owner;

revoke stock_vision_publish_owner from current_user;
revoke create on schema private_prices from stock_vision_publish_owner;
commit;
