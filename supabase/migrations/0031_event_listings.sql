-- 0031: imported events shown as a plain list until they can go on the map.
--
-- An afisha event whose venue has no coordinates yet can't be a hangout (a
-- hangout needs a point), so until now it was dropped. It is now kept as a
-- listing: title, time, venue name and the link to its page on the source. The
-- website shows listings as a list ("More events in Chișinău") with a link out;
-- they have no host, no joining and no chat.
--
-- Listings need no approval: they are the source's own public listing, shown
-- as text with a link back, not a hangout. The owner can hide one with
-- reject_imported_event, which then also keeps it off the map for good.
--
-- A listing is hidden while its event is on the map (published), and for good
-- once rejected or once its hangout was deleted. While the map version waits
-- for approval (pending), the listing still shows.
--
--   import_listings      table, RLS on, no policies, no grants
--   list_event(...)      importer only: add or refresh one listing
--   upcoming_listings()  anon and signed-in: the next 14 days, at most 100
--   finish_import_run    now also removes listings the feed no longer has
--   reject_imported_event now also works on a key that is only a listing
--
-- Re-runnable.

-- guard:begin
do $guard$
begin
  if to_regprocedure('public.event_sources(uuid[])') is null then
    raise exception '0031 needs 0030 applied first';
  end if;
end
$guard$;
-- guard:end

create table if not exists public.import_listings (
  source_id     text not null references public.import_sources(id),
  external_id   text not null,
  title         text not null,
  url           text not null,
  theme         text not null,
  location_name text,
  starts_at     timestamptz not null,
  ends_at       timestamptz not null,
  last_seen_at  timestamptz not null default now(),
  primary key (source_id, external_id)
);

create index if not exists import_listings_starts_at_idx on public.import_listings (starts_at);

alter table public.import_listings enable row level security;
revoke all on public.import_listings from anon, authenticated, public;

-- Adds or refreshes a listing. Returns 'listed', or 'skipped' when it is
-- outside the 14-day window (any old copy is removed) or was rejected.
create or replace function public.list_event(
  p_source_id text, p_external_id text, p_title text, p_url text, p_theme text,
  p_location_name text, p_starts_at timestamptz, p_ends_at timestamptz
)
returns text
language plpgsql security definer set search_path = public as $$
declare
  v_title text := btrim(p_title);
  v_location_name text := nullif(btrim(p_location_name), '');
  v_ends timestamptz := coalesce(p_ends_at, p_starts_at + interval '2 hours');
begin
  if not exists (select 1 from public.import_sources s where s.id = p_source_id and s.enabled) then
    raise exception 'Unknown import source';
  end if;
  if p_external_id is null or btrim(p_external_id) = ''
     or v_title is null or v_title = '' or length(v_title) > 300
     or p_theme is null or p_theme not in ('Drinks', 'Sports', 'Coffee', 'Music', 'Food', 'Chill')
     or p_url is null or p_url not like 'https://%' or length(p_url) > 2000
     or length(v_location_name) > 300
     or p_starts_at is null or v_ends <= p_starts_at then
    raise exception 'Invalid imported event';
  end if;

  if p_starts_at > now() + interval '14 days' or v_ends <= now()
     or exists (select 1 from public.imported_events i
                 where i.source_id = p_source_id and i.external_id = p_external_id
                   and i.status = 'rejected') then
    delete from public.import_listings l
     where l.source_id = p_source_id and l.external_id = p_external_id;
    return 'skipped';
  end if;

  insert into public.import_listings as l
    (source_id, external_id, title, url, theme, location_name, starts_at, ends_at, last_seen_at)
  values
    (p_source_id, p_external_id, v_title, p_url, p_theme, v_location_name, p_starts_at, v_ends, now())
  on conflict (source_id, external_id) do update
    set title = excluded.title, url = excluded.url, theme = excluded.theme,
        location_name = excluded.location_name, starts_at = excluded.starts_at,
        ends_at = excluded.ends_at, last_seen_at = excluded.last_seen_at;
  return 'listed';
end;
$$;

-- What the website lists. Nothing about people; the same facts the source
-- itself publishes.
create or replace function public.upcoming_listings()
returns table (
  source_label text, external_id text, title text, url text, theme text,
  location_name text, starts_at timestamptz, ends_at timestamptz
)
language sql stable security definer set search_path = '' as $$
  select coalesce(s.label, s.id), l.external_id, l.title, l.url, l.theme,
         l.location_name, l.starts_at, l.ends_at
  from public.import_listings l
  join public.import_sources s on s.id = l.source_id and s.enabled
  where l.ends_at > now()
    and l.starts_at < now() + interval '14 days'
    and not exists (
      select 1 from public.imported_events i
       where i.source_id = l.source_id and i.external_id = l.external_id
         and i.status in ('published', 'rejected'))
  order by l.starts_at, l.title
  limit 100
$$;

-- Same as 0029, plus: listings of this source the feed no longer lists go too.
-- The returned count is still hangouts and import rows only.
create or replace function public.finish_import_run(p_source_id text, p_seen text[], p_feed_size integer)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_gone int;
begin
  if not exists (select 1 from public.import_sources s where s.id = p_source_id and s.enabled) then
    raise exception 'Unknown import source';
  end if;
  if p_feed_size is null or p_feed_size <= 0 then
    return 0;
  end if;

  delete from public.import_listings l
   where l.source_id = p_source_id
     and not (l.external_id = any (coalesce(p_seen, '{}'::text[])));

  with gone as (
    delete from public.imported_events i
     where i.source_id = p_source_id
       and not (i.external_id = any (coalesce(p_seen, '{}'::text[])))
       and i.starts_at > now()
       and (i.status = 'pending' or (i.status = 'published' and i.event_id is not null))
    returning i.event_id
  ), dropped as (
    delete from public.events e where e.id in (select g.event_id from gone g where g.event_id is not null)
  )
  select count(*) into v_gone from gone;
  return v_gone;
end;
$$;

-- Same as 0029, plus: a key that is only a listing (its venue has no point
-- yet) gets a rejected row, so it leaves the list and never reaches the map.
create or replace function public.reject_imported_event(p_source_id text, p_external_id text)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_row public.imported_events;
begin
  select * into v_row from public.imported_events i
   where i.source_id = p_source_id and i.external_id = p_external_id
   for update;
  if not found then
    if not exists (select 1 from public.import_listings l
                    where l.source_id = p_source_id and l.external_id = p_external_id) then
      raise exception 'No imported event %/%', p_source_id, p_external_id;
    end if;
    insert into public.imported_events (source_id, external_id, status, last_seen_at)
    values (p_source_id, p_external_id, 'rejected', now());
  else
    if v_row.event_id is not null then
      delete from public.events e where e.id = v_row.event_id;
    end if;
    update public.imported_events i set status = 'rejected', event_id = null
     where i.source_id = p_source_id and i.external_id = p_external_id;
  end if;
  delete from public.import_listings l
   where l.source_id = p_source_id and l.external_id = p_external_id;
end;
$$;

revoke all on function public.list_event(text, text, text, text, text, text, timestamptz, timestamptz)
  from public, anon, authenticated;
grant execute on function public.list_event(text, text, text, text, text, text, timestamptz, timestamptz)
  to hangout_importer;

revoke all on function public.upcoming_listings() from public;
grant execute on function public.upcoming_listings() to anon, authenticated;

-- create or replace keeps grants, but restate them so a fresh database matches.
revoke all on function public.finish_import_run(text, text[], integer) from public, anon, authenticated;
grant execute on function public.finish_import_run(text, text[], integer) to hangout_importer;
revoke all on function public.reject_imported_event(text, text) from public, anon, authenticated, hangout_importer;
