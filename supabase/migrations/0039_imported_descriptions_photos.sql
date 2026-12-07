-- ---------------------------------------------------------------------------
-- 0039: imported hangouts get the source's description and picture.
--
-- Daniel asked (2026-12-07) for imported events to carry their description and
-- photo. Claude's call, in the spirit of a link preview: a short excerpt of the
-- source's description (the importer cuts it to about 280 characters at a word,
-- this function caps it at 400), followed by the existing "Details and tickets"
-- line, and the page's own share image as a link. No text beyond the excerpt and
-- no image is copied; the image is shown through the website's image proxy, and
-- the API passes it on only from the source sites' own image hosts.
--
--   * imported_events.image_url: the page's share image (https, at most 500 chars).
--   * import_event takes two more arguments, p_summary and p_image_url. The old
--     11-argument form stays as a wrapper passing nulls, so an importer deployed
--     before this migration, or this migration before the new importer, both work.
--     Everything else in the function is unchanged from 0038.
--   * event_sources also returns image_url (dropped and recreated: its result
--     type changes; same grants as 0030).
--
-- Needs 0038. Re-runnable.

do $$
begin
  if not exists (select 1 from public.import_sources where id = 'fest') then
    raise exception '0039 needs 0038 (more event sources) applied first';
  end if;
end $$;

alter table public.imported_events add column if not exists image_url text;
alter table public.imported_events drop constraint if exists imported_events_image_url_check;
alter table public.imported_events add constraint imported_events_image_url_check
  check (image_url is null or (image_url like 'https://%' and length(image_url) <= 500));

create or replace function public.import_event(
  p_source_id text, p_external_id text, p_title text, p_organiser text, p_url text, p_theme text,
  p_lat double precision, p_lng double precision, p_location_name text,
  p_starts_at timestamptz, p_ends_at timestamptz, p_summary text, p_image_url text
)
returns text
language plpgsql security definer set search_path = public as $$
declare
  v_host constant uuid := '00000000-0000-4000-a000-00000000e7e1';
  v_source public.import_sources;
  v_row public.imported_events;
  v_title text := btrim(p_title);
  v_location_name text := nullif(btrim(p_location_name), '');
  v_ends timestamptz := coalesce(p_ends_at, p_starts_at + interval '2 hours');
  v_point geography;
  v_description text;
  -- The source's own words, already cut short by the importer; capped again here.
  v_summary text := left(nullif(btrim(p_summary), ''), 400);
  -- The page's share image: a plain https link or nothing. Which hosts may be shown is the API's call.
  v_image text := case
    when p_image_url like 'https://%' and p_image_url !~ '[[:space:]]' and length(p_image_url) <= 500
      then p_image_url
  end;
  v_event public.events;
  v_event_id uuid;
  v_live int;
begin
  select * into v_source from public.import_sources s where s.id = p_source_id and s.enabled;
  if not found then
    raise exception 'Unknown import source';
  end if;

  if p_external_id is null or btrim(p_external_id) = ''
     or v_title is null or v_title = ''
     or p_theme is null or p_theme not in ('Drinks', 'Sports', 'Coffee', 'Music', 'Food', 'Chill')
     or p_url is null or p_url not like 'https://%'
     or p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180
     or p_starts_at is null or v_ends <= p_starts_at then
    raise exception 'Invalid imported event';
  end if;

  v_point := ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography;
  if ST_Distance(v_point, ST_SetSRID(ST_MakePoint(28.8638, 47.0105), 4326)::geography) > 25000 then
    raise exception 'Invalid imported event';
  end if;

  v_description := case
    when nullif(btrim(p_organiser), '') is null
      then 'Listed on ' || coalesce(v_source.label, v_source.id) || '. Details and tickets: ' || p_url
    else 'Organised by ' || btrim(p_organiser) || '. Details and tickets: ' || p_url
  end;
  if v_summary is not null then
    v_description := v_summary || chr(10) || chr(10) || v_description;
  end if;

  -- Only trusted sources create events. Serialise them before reading the row,
  -- so two concurrent runs can neither both take the last cap slot nor both create
  -- an event for the same new row: the second waits, then reads the row the
  -- first published and takes the update path.
  if v_source.trusted then
    perform pg_advisory_xact_lock(hashtext('public.import_event'));
  end if;

  select * into v_row from public.imported_events i
   where i.source_id = p_source_id and i.external_id = p_external_id
   for update;

  -- Outside the window. A live row (pending, or published with its event)
  -- moved more than 14 days out or has ended: drop its event and the row. A
  -- tombstone (rejected, or published whose event was deleted) stays, seen.
  if p_starts_at > now() + interval '14 days' or v_ends <= now() then
    if v_row.status = 'pending' or (v_row.status = 'published' and v_row.event_id is not null) then
      if v_row.event_id is not null then
        delete from public.events e where e.id = v_row.event_id;
      end if;
      delete from public.imported_events i
       where i.source_id = p_source_id and i.external_id = p_external_id;
    else
      update public.imported_events i set last_seen_at = now()
       where i.source_id = p_source_id and i.external_id = p_external_id;
    end if;
    return 'skipped';
  end if;

  -- Rejected by hand, or published and then deleted (by its host, a moderator
  -- or the cleanup job): never brought back.
  if v_row.status = 'rejected' or (v_row.status = 'published' and v_row.event_id is null) then
    update public.imported_events i set last_seen_at = now()
     where i.source_id = p_source_id and i.external_id = p_external_id;
    return 'skipped';
  end if;

  if v_row.status = 'published' then
    select * into v_event from public.events e where e.id = v_row.event_id for update;
    update public.imported_events i
       set title = v_title, description = v_description, theme = p_theme, lat = p_lat, lng = p_lng,
           location_name = v_location_name, starts_at = p_starts_at, ends_at = v_ends, url = p_url,
           image_url = v_image, last_seen_at = now()
     where i.source_id = p_source_id and i.external_id = p_external_id;
    if v_event.title is distinct from v_title
       or v_event.description is distinct from v_description
       or v_event.theme is distinct from p_theme
       or not ST_Equals(v_event.location::geometry, v_point::geometry)
       or v_event.location_name is distinct from v_location_name
       or v_event.starts_at is distinct from p_starts_at
       or v_event.ends_at is distinct from v_ends then
      update public.events e
         set title = v_title, description = v_description, theme = p_theme, location = v_point,
             location_name = v_location_name, starts_at = p_starts_at, ends_at = v_ends
       where e.id = v_row.event_id;
      return 'updated';
    end if;
    return 'unchanged';
  end if;

  -- New or pending.
  insert into public.imported_events as i
    (source_id, external_id, status, event_id, title, description, theme, lat, lng, location_name,
     starts_at, ends_at, url, image_url, last_seen_at)
  values
    (p_source_id, p_external_id, 'pending', null, v_title, v_description, p_theme, p_lat, p_lng,
     v_location_name, p_starts_at, v_ends, p_url, v_image, now())
  on conflict (source_id, external_id) do update
    set title = excluded.title, description = excluded.description, theme = excluded.theme,
        lat = excluded.lat, lng = excluded.lng, location_name = excluded.location_name,
        starts_at = excluded.starts_at, ends_at = excluded.ends_at, url = excluded.url,
        image_url = excluded.image_url, last_seen_at = excluded.last_seen_at;

  if not v_source.trusted then
    return 'pending';
  end if;

  -- The advisory lock taken above makes this count and insert atomic.
  select count(*) into v_live from public.imported_events i
   where i.status = 'published' and i.event_id is not null and i.ends_at > now();
  if v_live >= 150 then
    return 'pending';
  end if;

  insert into public.events
    (host_id, title, description, theme, photo_url, location, open_to_strangers, starts_at, ends_at,
     visibility, location_name, location_precision)
  values
    (v_host, v_title, v_description, p_theme, null, v_point, true, p_starts_at, v_ends,
     'public', v_location_name, 'exact')
  returning id into v_event_id;

  update public.imported_events i set status = 'published', event_id = v_event_id
   where i.source_id = p_source_id and i.external_id = p_external_id;
  return 'created';
end;
$$;

revoke all on function public.import_event(text, text, text, text, text, text, double precision, double precision, text, timestamptz, timestamptz, text, text) from public, anon, authenticated;
grant execute on function public.import_event(text, text, text, text, text, text, double precision, double precision, text, timestamptz, timestamptz, text, text) to hangout_importer;

-- The 0038 form, for an importer that doesn't send the two new arguments yet.
create or replace function public.import_event(
  p_source_id text, p_external_id text, p_title text, p_organiser text, p_url text, p_theme text,
  p_lat double precision, p_lng double precision, p_location_name text,
  p_starts_at timestamptz, p_ends_at timestamptz
)
returns text
language sql security definer set search_path = public as $$
  select public.import_event(p_source_id, p_external_id, p_title, p_organiser, p_url, p_theme,
                             p_lat, p_lng, p_location_name, p_starts_at, p_ends_at, null, null);
$$;

revoke all on function public.import_event(text, text, text, text, text, text, double precision, double precision, text, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.import_event(text, text, text, text, text, text, double precision, double precision, text, timestamptz, timestamptz) to hangout_importer;

drop function if exists public.event_sources(uuid[]);
create function public.event_sources(p_ids uuid[])
returns table (event_id uuid, source_label text, url text, image_url text)
language sql
stable
security definer
set search_path = ''
as $$
  select i.event_id, coalesce(s.label, s.id), i.url, i.image_url
  from public.imported_events i
  join public.import_sources s on s.id = i.source_id
  join public.events e on e.id = i.event_id
  where i.event_id = any (p_ids)
    and i.status = 'published'
    and e.visibility = 'public'
    and e.ends_at > now()
    and cardinality(p_ids) <= 200
$$;

revoke all on function public.event_sources(uuid[]) from public;
grant execute on function public.event_sources(uuid[]) to anon, authenticated;

-- Check: must return true.
--   select exists (select 1 from information_schema.columns
--                   where table_schema = 'public' and table_name = 'imported_events' and column_name = 'image_url')
--     and has_function_privilege('hangout_importer', 'public.import_event(text, text, text, text, text, text, double precision, double precision, text, timestamptz, timestamptz, text, text)', 'execute')
--     and has_function_privilege('hangout_importer', 'public.import_event(text, text, text, text, text, text, double precision, double precision, text, timestamptz, timestamptz)', 'execute')
--     and not has_function_privilege('anon', 'public.import_event(text, text, text, text, text, text, double precision, double precision, text, timestamptz, timestamptz, text, text)', 'execute')
--     and pg_get_function_result('public.event_sources(uuid[])'::regprocedure) like '%image_url%'
--     as migration_0039_ok;
