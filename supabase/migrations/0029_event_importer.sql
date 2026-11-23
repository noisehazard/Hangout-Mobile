-- 0029: event importer.
--
-- A daily job (scripts/import-events) puts real Chișinău events from a few
-- sources (Luma club calendars, afisha.md) on the map as public hangouts
-- hosted by a verified "Hangout" profile. This file adds:
--   * import_sources   — where events come from, and whether a source is
--                        trusted (published straight away) or not (pending
--                        until approved by hand).
--   * imported_events  — one row per source event: pending / published /
--                        rejected, and the hangout it became.
--   * import_venues    — the hand-kept venue list: venue → point. The importer
--                        records venues it meets; Daniel fills in their
--                        coordinates with set_venue. No third-party geocoder.
--   * the Hangout host — a fixed auth user with no password (nobody can sign
--                        in as it) and its verified profile.
--   * hangout_importer — a login role with no table rights at all: it can only
--                        execute the four importer functions below.
--   * approve_imported_event / reject_imported_event / set_venue — for Daniel
--                        in the SQL editor; nobody but the owner can execute
--                        them.
--
-- The rules the script must not be able to break live here, not in the
-- script: only real vibes, https links, points within 25 km of the center,
-- events starting within 14 days, at most 60 live imported hangouts, and a
-- rejected or deleted event is never brought back.
--
-- Requires 0028: apply it after 0028, never before or without it. The role
-- gets no password here; set it locally in test setup and on live by hand
-- (see LAUNCH-CHECKLIST.md).

-- guard:begin
do $guard$
begin
  if to_regprocedure('public.list_close_friend_ids()') is null then
    raise exception '0029 needs 0028 applied first';
  end if;
end
$guard$;
-- guard:end

-- ---------------------------------------------------------------------------
-- Tables (RLS on with no policies: only security-definer functions and the
-- owner reach them)
-- ---------------------------------------------------------------------------

create table if not exists public.import_sources (
  id            text primary key,
  kind          text not null check (kind in ('luma_ics', 'afisha')),
  url           text not null,
  organiser     text,
  trusted       boolean not null,
  default_theme text not null,
  enabled       boolean not null default true
);

create table if not exists public.imported_events (
  source_id     text not null references public.import_sources(id),
  external_id   text not null,
  status        text not null check (status in ('pending', 'published', 'rejected')),
  event_id      uuid references public.events(id) on delete set null,
  title         text,
  description   text,
  theme         text,
  lat           double precision,
  lng           double precision,
  location_name text,
  starts_at     timestamptz,
  ends_at       timestamptz,
  url           text,
  last_seen_at  timestamptz,
  primary key (source_id, external_id)
);

create index if not exists imported_events_event_id_idx on public.imported_events (event_id);

-- Earlier drafts of this migration had a Nominatim cache; re-applying drops it.
drop function if exists public.geocode_lookup(text);
drop function if exists public.geocode_store(text, double precision, double precision);
drop table if exists public.geocode_cache;

create table if not exists public.import_venues (
  address_key  text primary key,
  label        text not null,
  lat          double precision,  -- null until set by hand with set_venue
  lng          double precision,
  last_seen_at timestamptz not null default now()
);

alter table public.import_sources  enable row level security;
alter table public.imported_events enable row level security;
alter table public.import_venues   enable row level security;

revoke all on public.import_sources, public.imported_events, public.import_venues
  from anon, authenticated, public;

insert into public.import_sources (id, kind, url, organiser, trusted, default_theme) values
  ('luma-frc', 'luma_ics', 'https://api.lu.ma/ics/get?entity=calendar&id=cal-3aH7Cvqdyre9u3j',
   'Founders Running Club', true, 'Sports'),
  ('afisha', 'afisha', 'https://afisha.md/sitemap-events.xml', null, false, 'Chill')
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- The Hangout host: a fixed auth user with no password, confirmed so the
-- verification trigger never has to run, and its profile.
-- ---------------------------------------------------------------------------

-- GoTrue reads the token columns as plain strings, so they are '' rather than null.
insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  confirmation_token, recovery_token, email_change_token_new, email_change,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at, is_anonymous
) values (
  '00000000-0000-0000-0000-000000000000', '00000000-0000-4000-a000-00000000e7e1',
  'authenticated', 'authenticated', 'events@hangout.invalid', null, now(),
  '', '', '', '',
  '{}'::jsonb, '{}'::jsonb, now(), now(), false
)
on conflict (id) do nothing;

-- handle_new_user made the profile with a random Guest-NNNN handle. Take
-- `Hangout`, or `HangoutEvents` when someone else already has `Hangout`
-- (handles are unique case-insensitively).
do $host$
declare
  v_id constant uuid := '00000000-0000-4000-a000-00000000e7e1';
  v_handle text;
begin
  select handle into v_handle from public.profiles where id = v_id;
  if v_handle is null then
    raise exception '0029: the Hangout host profile was not created';
  end if;
  if lower(v_handle) not in ('hangout', 'hangoutevents') then
    if exists (select 1 from public.profiles where lower(handle) = 'hangout' and id <> v_id) then
      v_handle := 'HangoutEvents';
    else
      v_handle := 'Hangout';
    end if;
  end if;
  update public.profiles
     set handle = v_handle, verified = true, is_anonymous = false
   where id = v_id;
end
$host$;

-- ---------------------------------------------------------------------------
-- The importer's login: no password here, no table rights, not a member of
-- anon/authenticated. Its only powers are the execute grants below.
-- ---------------------------------------------------------------------------

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'hangout_importer') then
    create role hangout_importer login noinherit;
  end if;
end $$;
grant usage on schema public to hangout_importer;

-- ---------------------------------------------------------------------------
-- Functions the importer calls
-- ---------------------------------------------------------------------------

create or replace function public.import_sources_list()
returns table(id text, kind text, url text, organiser text, trusted boolean, default_theme text)
language sql stable security definer set search_path = public as $$
  select s.id, s.kind, s.url, s.organiser, s.trusted, s.default_theme
    from public.import_sources s
   where s.enabled
   order by s.id;
$$;

-- Always one row: the venue's point, or nulls when it's unknown or has no
-- coordinates yet. With p_record, an unknown venue is added (no point) so it
-- shows up in Daniel's to-do list, and a known one gets its label and
-- last_seen_at refreshed.
create or replace function public.venue_lookup(p_key text, p_label text, p_record boolean)
returns table(lat double precision, lng double precision)
language plpgsql security definer set search_path = public as $$
begin
  if p_record and nullif(btrim(p_key), '') is not null and nullif(btrim(p_label), '') is not null then
    insert into public.import_venues as v (address_key, label, last_seen_at)
    values (p_key, btrim(p_label), now())
    on conflict (address_key) do update
      set label = excluded.label, last_seen_at = excluded.last_seen_at;
  end if;
  return query
    select v.lat, v.lng from public.import_venues v where v.address_key = p_key
    union all
    select null::double precision, null::double precision
     where not exists (select 1 from public.import_venues v where v.address_key = p_key);
end;
$$;

create or replace function public.import_event(
  p_source_id text, p_external_id text, p_title text, p_organiser text, p_url text, p_theme text,
  p_lat double precision, p_lng double precision, p_location_name text,
  p_starts_at timestamptz, p_ends_at timestamptz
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
      then 'Listed on afisha.md. Details and tickets: ' || p_url
    else 'Organised by ' || btrim(p_organiser) || '. Details and tickets: ' || p_url
  end;

  -- Only trusted sources create events. Serialise them before reading the row,
  -- so two concurrent runs can neither both take cap slot 60 nor both create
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
           last_seen_at = now()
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
     starts_at, ends_at, url, last_seen_at)
  values
    (p_source_id, p_external_id, 'pending', null, v_title, v_description, p_theme, p_lat, p_lng,
     v_location_name, p_starts_at, v_ends, p_url, now())
  on conflict (source_id, external_id) do update
    set title = excluded.title, description = excluded.description, theme = excluded.theme,
        lat = excluded.lat, lng = excluded.lng, location_name = excluded.location_name,
        starts_at = excluded.starts_at, ends_at = excluded.ends_at, url = excluded.url,
        last_seen_at = excluded.last_seen_at;

  if not v_source.trusted then
    return 'pending';
  end if;

  -- The advisory lock taken above makes this count and insert atomic.
  select count(*) into v_live from public.imported_events i
   where i.status = 'published' and i.event_id is not null and i.ends_at > now();
  if v_live >= 60 then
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

-- After a successful run of a source: every live row (pending, or published
-- with its event) of that source that still lies ahead but wasn't in the feed
-- this time was cancelled or removed, so the row and its hangout go.
-- Tombstones (rejected, or published whose event was deleted) always stay, so
-- a reappearing id is still skipped. p_feed_size is how many ids the feed
-- listed: 0 means the feed came back empty (most likely broken), so touch
-- nothing. Otherwise p_seen may be empty (every listed event was cancelled or
-- moved out of the window or area), and every live future row goes.
drop function if exists public.finish_import_run(text, text[]);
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

-- ---------------------------------------------------------------------------
-- Moderation, by hand in the SQL editor (owner only)
-- ---------------------------------------------------------------------------

-- Publishes a pending row that hasn't ended, whatever the cap, and returns the
-- new hangout's id.
create or replace function public.approve_imported_event(p_source_id text, p_external_id text)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_row public.imported_events;
  v_event_id uuid;
begin
  select * into v_row from public.imported_events i
   where i.source_id = p_source_id and i.external_id = p_external_id
   for update;
  if not found or v_row.status <> 'pending' then
    raise exception 'No pending imported event %/%', p_source_id, p_external_id;
  end if;
  if v_row.ends_at <= now() then
    raise exception 'This event has already ended';
  end if;

  insert into public.events
    (host_id, title, description, theme, photo_url, location, open_to_strangers, starts_at, ends_at,
     visibility, location_name, location_precision)
  values
    ('00000000-0000-4000-a000-00000000e7e1', v_row.title, v_row.description, v_row.theme, null,
     ST_SetSRID(ST_MakePoint(v_row.lng, v_row.lat), 4326)::geography, true, v_row.starts_at, v_row.ends_at,
     'public', v_row.location_name, 'exact')
  returning id into v_event_id;

  update public.imported_events i set status = 'published', event_id = v_event_id
   where i.source_id = p_source_id and i.external_id = p_external_id;
  return v_event_id;
end;
$$;

-- Removes any hangout the row made and marks it rejected: the importer skips
-- it from now on.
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
    raise exception 'No imported event %/%', p_source_id, p_external_id;
  end if;
  if v_row.event_id is not null then
    delete from public.events e where e.id = v_row.event_id;
  end if;
  update public.imported_events i set status = 'rejected', event_id = null
   where i.source_id = p_source_id and i.external_id = p_external_id;
end;
$$;

-- Gives a recorded venue its point (owner only, in the SQL editor).
create or replace function public.set_venue(p_key text, p_lat double precision, p_lng double precision)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.import_venues v where v.address_key = p_key) then
    raise exception 'Unknown venue';
  end if;
  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180
     or ST_Distance(ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography,
                    ST_SetSRID(ST_MakePoint(28.8638, 47.0105), 4326)::geography) > 25000 then
    raise exception 'Venue is more than 25 km from Chișinău';
  end if;
  update public.import_venues v set lat = p_lat, lng = p_lng where v.address_key = p_key;
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants. Postgres grants EXECUTE to PUBLIC and Supabase's default privileges
-- to anon/authenticated on every new function: take all of that back.
-- ---------------------------------------------------------------------------

revoke all on function public.import_sources_list() from public, anon, authenticated;
revoke all on function public.venue_lookup(text, text, boolean) from public, anon, authenticated;
revoke all on function public.set_venue(text, double precision, double precision) from public, anon, authenticated, hangout_importer;
revoke all on function public.import_event(text, text, text, text, text, text, double precision, double precision,
                                           text, timestamptz, timestamptz) from public, anon, authenticated;
revoke all on function public.finish_import_run(text, text[], integer) from public, anon, authenticated;
revoke all on function public.approve_imported_event(text, text) from public, anon, authenticated;
revoke all on function public.reject_imported_event(text, text) from public, anon, authenticated;

grant execute on function public.import_sources_list() to hangout_importer;
grant execute on function public.venue_lookup(text, text, boolean) to hangout_importer;
grant execute on function public.import_event(text, text, text, text, text, text, double precision, double precision,
                                              text, timestamptz, timestamptz) to hangout_importer;
grant execute on function public.finish_import_run(text, text[], integer) to hangout_importer;
