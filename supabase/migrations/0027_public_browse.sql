-- 0027: the logged-out readers for the website.
--
-- A visitor without an account may learn that a hangout exists, roughly where,
-- and when. Nothing about people. These two functions are the only reads the
-- `anon` role gets, and neither may ever return:
--   * host or attendee ids, handles or avatars (no profile columns at all)
--   * location_name
--   * link_token or fuzz_seed
--   * the exact point: the point is ALWAYS fuzzed, whatever location_precision
--     says, because "exact" means "exact for people who joined", and a stranger
--     never has
--   * friends_going / approximate / open_to_strangers (meaningless or
--     person-derived for a stranger)
-- `business` is reserved for business listings and is always null for now.
--
-- browse_events  — public hangouts whose fuzzed point lies in a map box.
-- get_event_public — one hangout: public ones by id; friends/private ones only
--                    with the event's current share-link token.
--
-- Both are SECURITY DEFINER (anon has no grant on `events` at all) so the WHERE
-- clauses below ARE the access control. Both skip ended hangouts and hangouts
-- whose host is banned, and, when the caller is signed in, hangouts of anyone
-- they have a block with.
--
-- Also: anon could execute the signed-in readers. With auth.uid() null,
-- nearby_events returned every public hangout in range together with host_id,
-- host_handle and location_name, so the anon API key alone listed who hosts
-- what. The phone app always has a session (anonymous sign-ins are role
-- `authenticated`), so revoking anon loses nothing.
--
-- Requires 0026: apply it after 0026, never before or without it. 0026 revokes
-- INSERT on event_attendees and drops the "join as self" policy; without that,
-- the attendee branch of can_access_event below would let any signed-in user
-- insert themselves as an attendee and open every friends/private hangout. The
-- guard right below refuses to run while authenticated can still insert there.

-- guard:begin
do $guard$
begin
  if has_table_privilege('authenticated', 'public.event_attendees', 'insert') then
    raise exception '0027 needs 0026 applied first';
  end if;
end
$guard$;
-- guard:end

-- ---------------------------------------------------------------------------
-- browse_events
--
-- plpgsql rather than sql only so it can reject an inverted box. The box test
-- and the distance order both use the fuzzed point, so probing box edges or
-- ranking can't narrow down the true one.
-- ---------------------------------------------------------------------------

create or replace function public.browse_events(
  p_min_lat double precision, p_min_lng double precision,
  p_max_lat double precision, p_max_lng double precision,
  p_from timestamptz default null, p_to timestamptz default null,
  p_vibe text default null
)
returns table (
  id uuid, title text, theme text, photo_url text,
  latitude double precision, longitude double precision,
  starts_at timestamptz, ends_at timestamptz,
  attendee_count bigint, business jsonb
)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  if p_min_lat is null or p_min_lng is null or p_max_lat is null or p_max_lng is null
     or p_min_lat > p_max_lat or p_min_lng > p_max_lng then
    raise exception 'Invalid area';
  end if;

  return query
  with base as (
    select e.id, e.title, e.theme, e.photo_url, e.starts_at, e.ends_at,
           public.fuzz_lat(e.fuzz_seed, ST_Y(e.location::geometry)) as flat,
           public.fuzz_lng(e.fuzz_seed, ST_Y(e.location::geometry), ST_X(e.location::geometry)) as flng
    from public.events e
    join public.profiles p on p.id = e.host_id
    where e.visibility = 'public'
      and e.ends_at > now()
      and not p.banned
      and (auth.uid() is null or not public.is_blocked_with(e.host_id))
      and (p_from is null or e.ends_at > p_from)
      and (p_to is null or e.starts_at < p_to)
      and (p_vibe is null or e.theme = p_vibe)
  )
  select b.id, b.title, b.theme, b.photo_url, b.flat, b.flng, b.starts_at, b.ends_at,
         (select count(*) from public.event_attendees a where a.event_id = b.id),
         null::jsonb
  from base b
  where ST_Intersects(ST_SetSRID(ST_MakePoint(b.flng, b.flat), 4326),
                      ST_MakeEnvelope(p_min_lng, p_min_lat, p_max_lng, p_max_lat, 4326))
  order by (b.starts_at > now()), b.starts_at,
           ST_Distance(ST_SetSRID(ST_MakePoint(b.flng, b.flat), 4326)::geography,
                       ST_SetSRID(ST_MakePoint((p_min_lng + p_max_lng) / 2,
                                               (p_min_lat + p_max_lat) / 2), 4326)::geography)
  limit 100;
end;
$$;

-- ---------------------------------------------------------------------------
-- get_event_public
--
-- The token must equal the event's CURRENT link_token: disabling the link sets
-- it to null and re-enabling mints a new one, so an old link stops working.
-- ---------------------------------------------------------------------------

create or replace function public.get_event_public(p_event_id uuid, p_token uuid default null)
returns table (
  id uuid, title text, description text, theme text, photo_url text,
  latitude double precision, longitude double precision,
  starts_at timestamptz, ends_at timestamptz,
  attendee_count bigint, visibility text, business jsonb
)
language sql stable security definer set search_path = public as $$
  select e.id, e.title, e.description, e.theme, e.photo_url,
         public.fuzz_lat(e.fuzz_seed, ST_Y(e.location::geometry)),
         public.fuzz_lng(e.fuzz_seed, ST_Y(e.location::geometry), ST_X(e.location::geometry)),
         e.starts_at, e.ends_at,
         (select count(*) from public.event_attendees a where a.event_id = e.id),
         e.visibility,
         null::jsonb
  from public.events e
  join public.profiles p on p.id = e.host_id
  where e.id = p_event_id
    and e.ends_at > now()
    and not p.banned
    and (auth.uid() is null or not public.is_blocked_with(e.host_id))
    and (e.visibility = 'public'
         or (p_token is not null and e.link_token is not null and e.link_token = p_token));
$$;

revoke all on function public.browse_events(double precision, double precision, double precision,
  double precision, timestamptz, timestamptz, text) from public;
revoke all on function public.get_event_public(uuid, uuid) from public;
grant execute on function public.browse_events(double precision, double precision, double precision,
  double precision, timestamptz, timestamptz, text) to anon, authenticated;
grant execute on function public.get_event_public(uuid, uuid) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- The signed-in readers are for signed-in callers only.
-- ---------------------------------------------------------------------------

revoke all on function public.nearby_events(double precision, double precision, integer) from public, anon;
revoke all on function public.get_event(uuid) from public, anon;
revoke all on function public.get_event_by_link(uuid, uuid) from public, anon;
revoke all on function public.my_events() from public, anon;
revoke all on function public.list_attendees(uuid) from public, anon;
grant execute on function public.nearby_events(double precision, double precision, integer) to authenticated;
grant execute on function public.get_event(uuid) to authenticated;
grant execute on function public.get_event_by_link(uuid, uuid) to authenticated;
grant execute on function public.my_events() to authenticated;
grant execute on function public.list_attendees(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Every other SECURITY DEFINER function that only makes sense signed in.
--
-- These reached anon through PUBLIC and/or Supabase's default grants.
-- get_public_profile handed a handle and avatar to anyone holding a profile id.
-- Every RLS policy that calls one of the helpers (can_access_event,
-- can_access_event_row, is_blocked_with, is_banned, is_admin) is `to
-- authenticated`, so no anon query evaluates them. Trigger functions are left
-- alone (a trigger runs whatever role fired it). service_role keeps its own
-- explicit grant on each.
-- ---------------------------------------------------------------------------

revoke all on function public.get_public_profile(uuid) from public, anon;
revoke all on function public.friend_activity() from public, anon;
revoke all on function public.can_access_event(uuid) from public, anon;
revoke all on function public.can_access_event_row(uuid, text, uuid) from public, anon;
revoke all on function public.can_see_exact(uuid, uuid) from public, anon;
revoke all on function public.is_blocked_with(uuid) from public, anon;
revoke all on function public.is_admin() from public, anon;
revoke all on function public.is_banned() from public, anon;
revoke all on function public.is_verified() from public, anon;
revoke all on function public.delete_my_account() from public, anon;
revoke all on function public.register_push_token(text, text) from public, anon;
revoke all on function public.admin_ban_user(uuid) from public, anon;
revoke all on function public.admin_list_reports() from public, anon;
revoke all on function public.admin_remove_event(uuid) from public, anon;
revoke all on function public.admin_resolve_report(uuid) from public, anon;
grant execute on function public.get_public_profile(uuid) to authenticated;
grant execute on function public.friend_activity() to authenticated;
grant execute on function public.can_access_event(uuid) to authenticated;
grant execute on function public.can_access_event_row(uuid, text, uuid) to authenticated;
grant execute on function public.can_see_exact(uuid, uuid) to authenticated;
grant execute on function public.is_blocked_with(uuid) to authenticated;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.is_banned() to authenticated;
grant execute on function public.is_verified() to authenticated;
grant execute on function public.delete_my_account() to authenticated;
grant execute on function public.register_push_token(text, text) to authenticated;
grant execute on function public.admin_ban_user(uuid) to authenticated;
grant execute on function public.admin_list_reports() to authenticated;
grant execute on function public.admin_remove_event(uuid) to authenticated;
grant execute on function public.admin_resolve_report(uuid) to authenticated;

-- error_digest is read by the scheduled digest job only (service_role).
revoke all on function public.error_digest(timestamptz) from public, anon, authenticated;
grant execute on function public.error_digest(timestamptz) to service_role;

-- ---------------------------------------------------------------------------
-- The plain (SECURITY INVOKER) RPCs that only make sense signed in. They kept
-- anon's EXECUTE from PUBLIC and Supabase's default grants; with no auth.uid()
-- they do nothing useful, so anon loses nothing.
-- ---------------------------------------------------------------------------

revoke all on function public.leave_event(uuid) from public, anon;
revoke all on function public.list_blocked() from public, anon;
revoke all on function public.list_friend_requests() from public, anon;
revoke all on function public.list_friends() from public, anon;
revoke all on function public.list_my_invites() from public, anon;
revoke all on function public.remove_friend(uuid) from public, anon;
revoke all on function public.set_handle(text) from public, anon;
revoke all on function public.unblock_user(uuid) from public, anon;
grant execute on function public.leave_event(uuid) to authenticated, service_role;
grant execute on function public.list_blocked() to authenticated, service_role;
grant execute on function public.list_friend_requests() to authenticated, service_role;
grant execute on function public.list_friends() to authenticated, service_role;
grant execute on function public.list_my_invites() to authenticated, service_role;
grant execute on function public.remove_friend(uuid) to authenticated, service_role;
grant execute on function public.set_handle(text) to authenticated, service_role;
grant execute on function public.unblock_user(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- my_event_link_token
--
-- `link_token` is not column-granted to authenticated (0024), so the API reads
-- it through this: it returns the token only to the event's host, else null.
-- ---------------------------------------------------------------------------

create or replace function public.my_event_link_token(p_event_id uuid)
returns uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select e.link_token from public.events e where e.id = p_event_id and e.host_id = auth.uid();
$$;

revoke all on function public.my_event_link_token(uuid) from public, anon;
grant execute on function public.my_event_link_token(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- can_access_event: attendees keep access, unless a block stands
--
-- Someone who joined a friends/private hangout through a share link has no
-- friendship or invite, so the 0018 predicate shut them out of its attendee
-- list and chat right after joining. Being an attendee now also grants access,
-- but never across a block with the host: block_user does not remove the
-- attendance, and a block must always cut contact. Attendance (and so access)
-- survives an unfriend or a disabled link on purpose: "you joined, you stay".
-- ---------------------------------------------------------------------------

create or replace function public.can_access_event(p_event_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.events e
    where e.id = p_event_id
      and (
        public.can_access_event_row(e.host_id, e.visibility, e.id)
        or (
          exists (
            select 1 from public.event_attendees a
            where a.event_id = e.id and a.profile_id = auth.uid()
          )
          and not public.is_blocked_with(e.host_id)
        )
      )
  );
$$;

revoke all on function public.can_access_event(uuid) from public, anon;
grant execute on function public.can_access_event(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- invite_friend keeps the pre-0027 predicate
--
-- Inviting is a way in to invite-only hangouts, so being an attendee is not
-- enough: a link joiner whose link was disabled, or an attendee the host
-- blocked, must not keep adding people. Same as 0026 except the access check
-- uses the 0018 row predicate instead of the attendee-widened can_access_event.
-- ---------------------------------------------------------------------------

create or replace function public.invite_friend(p_event_id uuid, p_friend_id uuid)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.is_banned() then raise exception 'Your account is suspended'; end if;
  if not public.is_verified() then raise exception 'Verify your email to invite'; end if;
  if not exists (
      select 1 from public.events e
      where e.id = p_event_id
        and public.can_access_event_row(e.host_id, e.visibility, e.id)) then
    raise exception 'You can''t invite people to this hangout';
  end if;
  if public.is_blocked_with(p_friend_id) then raise exception 'Cannot invite this person'; end if;
  if not exists (select 1 from public.friendships f
      where f.status = 'accepted'
        and ((f.requester_id = auth.uid() and f.addressee_id = p_friend_id)
          or (f.requester_id = p_friend_id and f.addressee_id = auth.uid()))) then
    raise exception 'You can only invite friends';
  end if;
  insert into public.event_invites (event_id, inviter_id, invitee_id)
  values (p_event_id, auth.uid(), p_friend_id)
  on conflict (event_id, invitee_id) do nothing;
end;
$$;

revoke all on function public.invite_friend(uuid, uuid) from public, anon;
grant execute on function public.invite_friend(uuid, uuid) to authenticated;
