-- Shares traded so far in each session, one row per session, replaced by each passing sweep.
-- Its own table and function, so publish_snapshot is unchanged and this can be applied before
-- or after any other migration. Apply outside market hours.
begin;

create table private_prices.day_volume (
    session_date date primary key,
    cutoff timestamptz not null,
    volumes jsonb not null check (jsonb_typeof(volumes) = 'object')
);
alter table private_prices.day_volume enable row level security;

grant select, insert, update, delete on private_prices.day_volume to stock_vision_publish_owner;
create policy publish_owner_day_volume on private_prices.day_volume
    to stock_vision_publish_owner using (true) with check (true);

grant select on private_prices.day_volume to authenticated;
create policy owner_reads_day_volume on private_prices.day_volume
    for select to authenticated using (private_prices.is_owner());

grant stock_vision_publish_owner to current_user;
grant create on schema private_prices to stock_vision_publish_owner;

create function private_prices.publish_volume(day date, cutoff timestamptz, volumes jsonb)
returns text
language plpgsql
security definer
set search_path = pg_catalog
as $$
begin
    -- Only for a stored sweep, so a stray call cannot add a day or prune the others.
    if not exists (
        select 1 from private_prices.snapshot as s
        where s.cutoff = publish_volume.cutoff and s.session_date = publish_volume.day
    ) then
        raise exception 'no snapshot for this cutoff' using errcode = '22023';
    end if;
    -- coalesce: a NULL argument must be rejected, not skip the test.
    if coalesce(jsonb_typeof(volumes) <> 'object'
        or exists (
            select 1 from jsonb_each(volumes) as item
            where item.key !~ '^[A-Z][A-Z0-9.-]*$' or item.value::text !~ '^[0-9]{1,15}$'
        ), true) then
        raise exception 'invalid volumes' using errcode = '22023';
    end if;
    insert into private_prices.day_volume as stored (session_date, cutoff, volumes)
    values (publish_volume.day, publish_volume.cutoff, publish_volume.volumes)
    on conflict (session_date) do update
        set cutoff = excluded.cutoff, volumes = excluded.volumes
        where excluded.cutoff >= stored.cutoff;
    delete from private_prices.day_volume where session_date < publish_volume.day - 90;
    return 'stored';
end;
$$;

revoke all on function private_prices.publish_volume(date, timestamptz, jsonb) from public;
grant execute on function private_prices.publish_volume(date, timestamptz, jsonb)
    to stock_vision_writer;
alter function private_prices.publish_volume(date, timestamptz, jsonb)
    owner to stock_vision_publish_owner;

revoke stock_vision_publish_owner from current_user;
revoke create on schema private_prices from stock_vision_publish_owner;

create view public.private_day_volume with (security_invoker = true) as
select session_date, cutoff, volumes
from private_prices.day_volume
order by session_date desc
limit 1;

revoke all on public.private_day_volume from public, anon, authenticated;
grant select on public.private_day_volume to authenticated;
commit;
