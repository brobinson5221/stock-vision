-- The volume totals as they stood at each half hour, so a stock can be compared with what it
-- had usually traded by the same time of day. day_volume keeps only each session's newest
-- totals, so this history starts when this is applied. A trigger copies them: the collector
-- and publish_volume are unchanged. Apply outside market hours, after day_volume.
begin;

create table private_prices.volume_mark (
    session_date date not null,
    mark time not null,  -- Eastern wall clock.
    cutoff timestamptz not null,
    volumes jsonb not null check (jsonb_typeof(volumes) = 'object'),
    primary key (session_date, mark)
);
alter table private_prices.volume_mark enable row level security;

grant select, insert, delete on private_prices.volume_mark to stock_vision_publish_owner;
create policy publish_owner_volume_mark on private_prices.volume_mark
    to stock_vision_publish_owner using (true) with check (true);

grant select on private_prices.volume_mark to authenticated;
create policy owner_reads_volume_mark on private_prices.volume_mark
    for select to authenticated using (private_prices.is_owner());

create function private_prices.keep_volume_mark()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
declare
    local_time time := (new.cutoff at time zone 'America/New_York')::time;
    half_hour time := make_time(
        extract(hour from local_time)::int, 30 * (extract(minute from local_time)::int / 30), 0
    );
begin
    -- Only a sweep within five minutes after the half hour compares like with like.
    if half_hour between '10:00' and '16:00' and local_time - half_hour < interval '5 minutes' then
        insert into private_prices.volume_mark (session_date, mark, cutoff, volumes)
        values (new.session_date, half_hour, new.cutoff, new.volumes)
        on conflict (session_date, mark) do nothing;
        delete from private_prices.volume_mark where session_date < new.session_date - 35;
    end if;
    return new;
exception when others then
    return new;  -- A lost mark must never lose the volume write itself.
end;
$$;

create trigger keep_volume_mark after insert or update on private_prices.day_volume
    for each row execute function private_prices.keep_volume_mark();

create view public.private_volume_marks with (security_invoker = true) as
select session_date, mark, cutoff, volumes
from private_prices.volume_mark;

revoke all on public.private_volume_marks from public, anon, authenticated;
grant select on public.private_volume_marks to authenticated;
commit;
