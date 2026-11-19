-- Location privacy hardening.
--
-- Two holes made the "approximate location" promise in the privacy policy
-- untrue, and either one alone was enough to recover a host's exact spot.
--
-- 1. `events` was directly selectable over PostgREST. The RLS policy
--    ("accessible events readable") let any authenticated user read the row,
--    and the row carries `location` — the real coordinates. Every bit of
--    fuzzing in nearby_events/get_event was decoration on top of a table you
--    could just SELECT. `link_token` leaked the same way, handing out share
--    links for events you could see but were not given a link to.
--
-- 2. The fuzz offset was derived from md5(event_id), and the event id is sent
--    to every client in the same row. The offset was therefore public
--    arithmetic: compute it, subtract it, recover the exact point. A secret
--    was needed and there wasn't one.
--
-- The fix for 1 is to stop granting SELECT on the sensitive columns and route
-- every read through a definer function that decides what to reveal. The fix
-- for 2 is a per-event random seed that never leaves the database.

-- ---------------------------------------------------------------------------
-- 1. A secret the client never sees.
-- ---------------------------------------------------------------------------

alter table public.events
  add column if not exists fuzz_seed uuid not null default gen_random_uuid();

-- ---------------------------------------------------------------------------
-- 2. Fuzz from the seed instead of the id.
--
-- Dropped rather than replaced: the signature is unchanged, so `create or
-- replace` would refuse to rename the first parameter. Nothing depends on
-- these at the catalogue level — the callers hold them as text in function
-- bodies — so the drop is safe as long as the callers below are recreated in
-- the same transaction.
-- ---------------------------------------------------------------------------

drop function if exists public.fuzz_lat(uuid, double precision);
drop function if exists public.fuzz_lng(uuid, double precision, double precision);

create function public.fuzz_lat(p_seed uuid, p_lat double precision)
returns double precision language sql immutable set search_path = public as $$
  select p_lat
    + ((('x' || substr(md5(p_seed::text), 1, 8))::bit(32)::bigint)::double precision
        / 4294967295.0 - 0.5) * 0.006;
$$;

create function public.fuzz_lng(p_seed uuid, p_lat double precision, p_lng double precision)
returns double precision language sql immutable set search_path = public as $$
  select p_lng
    + ((('x' || substr(md5(p_seed::text), 9, 8))::bit(32)::bigint)::double precision
        / 4294967295.0 - 0.5) * 0.006 / cos(radians(p_lat));
$$;

-- ---------------------------------------------------------------------------
-- 3. Hide the sensitive columns from clients.
--
-- Revoke the table grant, then hand back only the columns a client is allowed
-- to see. This is fail-closed: a column added later is invisible until someone
-- adds it to this list on purpose. `location`, `link_token` and `fuzz_seed`
-- are deliberately absent.
--
-- SELECT(id) stays granted because the client deletes its own events with
-- `.delete().eq('id', ...)`, and a filtered delete needs to read the column it
-- filters on.
-- ---------------------------------------------------------------------------

revoke select on public.events from anon, authenticated;

grant select (
  id, host_id, title, description, theme, photo_url,
  open_to_strangers, starts_at, ends_at, visibility, created_at,
  location_name, location_precision
) on public.events to authenticated;

-- ---------------------------------------------------------------------------
-- 4. The readers become SECURITY DEFINER.
--
-- They can no longer read `location` as the caller, so they run as the owner.
-- Each one already carried a complete access predicate of its own — that is
-- what makes this safe — and those predicates are reproduced here unchanged
-- except for the fuzz call. RLS no longer filters them, so the predicate IS
-- the access control now. Do not remove a WHERE clause from these without
-- reading this comment first.
-- ---------------------------------------------------------------------------

create or replace function public.nearby_events(
  user_lat double precision, user_lng double precision, radius_m integer default 30000
)
returns table (
  id uuid, host_id uuid, host_handle text, title text, description text,
  theme text, photo_url text, latitude double precision, longitude double precision,
  open_to_strangers boolean, starts_at timestamptz, ends_at timestamptz,
  attendee_count bigint, location_name text, friends_going bigint,
  location_precision text, approximate boolean, visibility text
)
language sql stable security definer set search_path = public as $$
  with base as (
    select e.id, e.host_id, p.handle as host_handle, e.title, e.description,
           e.theme, e.photo_url,
           ST_Y(e.location::geometry) as tlat,
           ST_X(e.location::geometry) as tlng,
           e.fuzz_seed,
           e.open_to_strangers, e.starts_at, e.ends_at, e.location_name,
           e.location_precision, e.visibility,
           (e.location_precision = 'approx'
            and not public.can_see_exact(e.id, e.host_id)) as approximate
    from public.events e
    join public.profiles p on p.id = e.host_id
    where e.ends_at > now()
      and not public.is_blocked_with(e.host_id)
      and (
        e.visibility = 'public'
        or e.host_id = auth.uid()
        or (e.visibility = 'friends' and exists (
              select 1 from public.friendships f
              where f.status = 'accepted'
                and ((f.requester_id = auth.uid() and f.addressee_id = e.host_id)
                  or (f.requester_id = e.host_id and f.addressee_id = auth.uid()))))
      )
      and ST_DWithin(e.location,
                     ST_SetSRID(ST_MakePoint(user_lng, user_lat), 4326)::geography,
                     radius_m)
  )
  select b.id, b.host_id, b.host_handle, b.title, b.description, b.theme, b.photo_url,
         case when b.approximate then public.fuzz_lat(b.fuzz_seed, b.tlat) else b.tlat end,
         case when b.approximate then public.fuzz_lng(b.fuzz_seed, b.tlat, b.tlng) else b.tlng end,
         b.open_to_strangers, b.starts_at, b.ends_at,
         (select count(*) from public.event_attendees a where a.event_id = b.id),
         b.location_name,
         (select count(*) from public.event_attendees fa
          join public.friendships f
            on ((f.requester_id = auth.uid() and f.addressee_id = fa.profile_id)
             or (f.requester_id = fa.profile_id and f.addressee_id = auth.uid()))
          where fa.event_id = b.id and f.status = 'accepted'),
         b.location_precision, b.approximate, b.visibility
  from base b;
$$;

create or replace function public.get_event(p_event_id uuid)
returns table (
  id uuid, host_id uuid, host_handle text, title text, description text,
  theme text, photo_url text, latitude double precision, longitude double precision,
  open_to_strangers boolean, starts_at timestamptz, ends_at timestamptz,
  attendee_count bigint, location_name text, friends_going bigint,
  location_precision text, approximate boolean, visibility text
)
language sql stable security definer set search_path = public as $$
  with base as (
    select e.id, e.host_id, p.handle as host_handle, e.title, e.description,
           e.theme, e.photo_url,
           ST_Y(e.location::geometry) as tlat,
           ST_X(e.location::geometry) as tlng,
           e.fuzz_seed,
           e.open_to_strangers, e.starts_at, e.ends_at, e.location_name,
           e.location_precision, e.visibility,
           (e.location_precision = 'approx'
            and not public.can_see_exact(e.id, e.host_id)) as approximate
    from public.events e
    join public.profiles p on p.id = e.host_id
    where e.id = p_event_id and public.can_access_event(e.id)
      and not public.is_blocked_with(e.host_id)
  )
  select b.id, b.host_id, b.host_handle, b.title, b.description, b.theme, b.photo_url,
         case when b.approximate then public.fuzz_lat(b.fuzz_seed, b.tlat) else b.tlat end,
         case when b.approximate then public.fuzz_lng(b.fuzz_seed, b.tlat, b.tlng) else b.tlng end,
         b.open_to_strangers, b.starts_at, b.ends_at,
         (select count(*) from public.event_attendees a where a.event_id = b.id),
         b.location_name,
         (select count(*) from public.event_attendees fa
          join public.friendships f
            on ((f.requester_id = auth.uid() and f.addressee_id = fa.profile_id)
             or (f.requester_id = fa.profile_id and f.addressee_id = auth.uid()))
          where fa.event_id = b.id and f.status = 'accepted'),
         b.location_precision, b.approximate, b.visibility
  from base b;
$$;

create or replace function public.my_events()
returns table (
  id uuid, host_id uuid, host_handle text, title text, description text,
  theme text, photo_url text, latitude double precision, longitude double precision,
  open_to_strangers boolean, starts_at timestamptz, ends_at timestamptz,
  attendee_count bigint, location_name text, friends_going bigint,
  location_precision text, approximate boolean, visibility text
)
language sql stable security definer set search_path = public as $$
  with base as (
    select e.id, e.host_id, p.handle as host_handle, e.title, e.description,
           e.theme, e.photo_url,
           ST_Y(e.location::geometry) as tlat,
           ST_X(e.location::geometry) as tlng,
           e.fuzz_seed,
           e.open_to_strangers, e.starts_at, e.ends_at, e.location_name,
           e.location_precision, e.visibility,
           (e.location_precision = 'approx'
            and not public.can_see_exact(e.id, e.host_id)) as approximate
    from public.events e
    join public.profiles p on p.id = e.host_id
    where e.ends_at > now()
      and (e.host_id = auth.uid()
           or exists (select 1 from public.event_attendees a
                      where a.event_id = e.id and a.profile_id = auth.uid()))
  )
  select b.id, b.host_id, b.host_handle, b.title, b.description, b.theme, b.photo_url,
         case when b.approximate then public.fuzz_lat(b.fuzz_seed, b.tlat) else b.tlat end,
         case when b.approximate then public.fuzz_lng(b.fuzz_seed, b.tlat, b.tlng) else b.tlng end,
         b.open_to_strangers, b.starts_at, b.ends_at,
         (select count(*) from public.event_attendees a where a.event_id = b.id),
         b.location_name,
         (select count(*) from public.event_attendees fa
          join public.friendships f
            on ((f.requester_id = auth.uid() and f.addressee_id = fa.profile_id)
             or (f.requester_id = fa.profile_id and f.addressee_id = auth.uid()))
          where fa.event_id = b.id and f.status = 'accepted'),
         b.location_precision, b.approximate, b.visibility
  from base b
  order by b.starts_at desc;
$$;

create or replace function public.get_event_by_link(p_event_id uuid, p_token uuid)
returns table (
  id uuid, host_id uuid, host_handle text, title text, description text,
  theme text, photo_url text, latitude double precision, longitude double precision,
  open_to_strangers boolean, starts_at timestamptz, ends_at timestamptz,
  attendee_count bigint, location_name text, friends_going bigint,
  location_precision text, approximate boolean, visibility text
)
language sql stable security definer set search_path = public as $$
  with base as (
    select e.id, e.host_id, p.handle as host_handle, e.title, e.description,
           e.theme, e.photo_url,
           ST_Y(e.location::geometry) as tlat,
           ST_X(e.location::geometry) as tlng,
           e.fuzz_seed,
           e.open_to_strangers, e.starts_at, e.ends_at, e.location_name,
           e.location_precision, e.visibility,
           (e.location_precision = 'approx'
            and not public.can_see_exact(e.id, e.host_id)) as approximate
    from public.events e
    join public.profiles p on p.id = e.host_id
    where e.id = p_event_id
      and e.ends_at > now()
      and e.link_token is not null
      and e.link_token = p_token
      and not public.is_blocked_with(e.host_id)
  )
  select b.id, b.host_id, b.host_handle, b.title, b.description, b.theme, b.photo_url,
         case when b.approximate then public.fuzz_lat(b.fuzz_seed, b.tlat) else b.tlat end,
         case when b.approximate then public.fuzz_lng(b.fuzz_seed, b.tlat, b.tlng) else b.tlng end,
         b.open_to_strangers, b.starts_at, b.ends_at,
         (select count(*) from public.event_attendees a where a.event_id = b.id),
         b.location_name,
         (select count(*) from public.event_attendees fa
          join public.friendships f
            on ((f.requester_id = auth.uid() and f.addressee_id = fa.profile_id)
             or (f.requester_id = fa.profile_id and f.addressee_id = auth.uid()))
          where fa.event_id = b.id and f.status = 'accepted'),
         b.location_precision, b.approximate, b.visibility
  from base b;
$$;

revoke all on function public.get_event_by_link(uuid, uuid) from public, anon;
grant execute on function public.get_event_by_link(uuid, uuid) to authenticated;

-- Copies a row the caller hosts, so it needs to read `location` to copy it.
create or replace function public.duplicate_event(p_event_id uuid, p_starts_at timestamptz)
returns uuid
language plpgsql security definer set search_path = public as $$
declare v_src public.events; v_id uuid; v_duration interval;
begin
  if public.is_banned() then raise exception 'Your account is suspended'; end if;
  if not public.is_verified() then
    raise exception 'Save your account to create a hangout';
  end if;

  select * into v_src from public.events
  where id = p_event_id and host_id = auth.uid();
  if not found then
    raise exception 'You can only repeat a hangout you hosted';
  end if;

  perform public.check_rate_limit('create_event', 10, interval '1 hour');

  v_duration := v_src.ends_at - v_src.starts_at;

  -- fuzz_seed and link_token are deliberately not copied: the duplicate gets
  -- its own seed from the column default, and a share link has to be enabled
  -- again on purpose.
  insert into public.events
    (host_id, title, description, theme, location, open_to_strangers,
     starts_at, ends_at, location_name, photo_url, location_precision, visibility)
  values
    (auth.uid(), v_src.title, v_src.description, v_src.theme, v_src.location,
     v_src.open_to_strangers, p_starts_at, p_starts_at + v_duration,
     v_src.location_name, v_src.photo_url, v_src.location_precision, v_src.visibility)
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.duplicate_event(uuid, timestamptz) from public, anon;
grant execute on function public.duplicate_event(uuid, timestamptz) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Cap client_errors inserts.
--
-- Clients insert straight into this table, a fatal row fires the alert webhook,
-- and the webhook posts to the operator's Telegram. Without a cap one account
-- can flood that channel until the alerts are worthless. A trigger rather than
-- an RPC because the insert path is PostgREST, not a function.
-- ---------------------------------------------------------------------------

create or replace function public.limit_client_errors()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_count integer;
begin
  select count(*) into v_count
  from public.client_errors
  where profile_id = new.profile_id
    and created_at > now() - interval '1 hour';

  if v_count >= 60 then
    raise exception 'Too many error reports';
  end if;

  return new;
end;
$$;

drop trigger if exists client_errors_rate_limit on public.client_errors;
create trigger client_errors_rate_limit
  before insert on public.client_errors
  for each row execute function public.limit_client_errors();
