-- 0026: close direct-table writes that bypass the app's rules.
--
-- Before this, every signed-in client (including anonymous guests) could write
-- straight to tables through PostgREST, skipping the checks in the RPCs:
--   * profiles      — update ANY own column: self-grant is_admin / verified, lift a ban
--   * event_attendees — insert self: join without verification or access, unlock the exact point
--   * event_invites — insert: invite yourself into an invite-only hangout
--   * friendships   — update as addressee: rewrite requester/status into a fake friendship
--   * events        — insert/update: create hangouts unverified/banned, skip the rate limit
--
-- Fix: the RPCs that write these tables become SECURITY DEFINER (each already
-- checks auth.uid() explicitly; the few that leaned on RLS get the check added),
-- and direct INSERT/UPDATE is revoked. Direct writes the phone app still makes
-- keep working: profiles.handle / avatar_url, events DELETE (own), messages
-- INSERT, push_tokens, client_errors, and the DELETE-based leave/unfriend/unblock.

-- ---------------------------------------------------------------------------
-- profiles: only handle and avatar_url are client-writable
-- ---------------------------------------------------------------------------
revoke insert, update, delete on public.profiles from anon, authenticated;
grant update (handle, avatar_url) on public.profiles to authenticated;

-- The app updates handle directly, so set_handle's format rule must hold there too.
create or replace function public.validate_handle_change()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.handle is distinct from old.handle
     and (new.handle is null or new.handle !~ '^[A-Za-z0-9_]{3,20}$') then
    raise exception 'Handle must be 3-20 letters, numbers, or underscores';
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_validate_handle on public.profiles;
create trigger profiles_validate_handle
  before update of handle on public.profiles
  for each row execute function public.validate_handle_change();

-- ---------------------------------------------------------------------------
-- events: create/update only through RPCs; hosts may still delete directly
-- ---------------------------------------------------------------------------
revoke insert, update on public.events from anon, authenticated;
revoke delete on public.events from anon;

alter function public.create_event(text, text, text, double precision, double precision, boolean,
  timestamptz, timestamptz, text, text, text, text) security definer;
alter function public.enable_event_link(uuid) security definer;
alter function public.disable_event_link(uuid) security definer;

create or replace function public.update_event(
  p_event_id uuid, p_title text, p_description text, p_theme text,
  p_lat double precision, p_lng double precision, p_open_to_strangers boolean,
  p_starts_at timestamptz, p_ends_at timestamptz, p_location_name text,
  p_photo_url text, p_location_precision text, p_visibility text default 'public'
) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_visibility not in ('public', 'friends', 'private') then
    raise exception 'Invalid visibility';
  end if;
  update public.events set
    title = p_title, description = p_description, theme = p_theme,
    location = ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography,
    open_to_strangers = p_open_to_strangers,
    starts_at = coalesce(p_starts_at, now()), ends_at = p_ends_at,
    location_name = p_location_name, photo_url = p_photo_url,
    location_precision = coalesce(p_location_precision, 'approx'),
    visibility = coalesce(p_visibility, 'public')
  where id = p_event_id and host_id = auth.uid();  -- was enforced by RLS; definer needs it explicit
end;
$$;

-- ---------------------------------------------------------------------------
-- event_attendees: join only through join_event / join_event_by_link / respond_invite
-- ---------------------------------------------------------------------------
revoke insert, update on public.event_attendees from anon, authenticated;
revoke delete on public.event_attendees from anon;

alter function public.join_event(uuid) security definer;

-- ---------------------------------------------------------------------------
-- event_invites: only through invite_friend / respond_invite
-- ---------------------------------------------------------------------------
revoke insert, update, delete on public.event_invites from anon, authenticated;

-- Also closes a second route into invite-only hangouts: any friend could invite
-- you to an event THEY could not see. The inviter now needs access to the event
-- (the app shows "Invite friends" to anyone viewing it).
create or replace function public.invite_friend(p_event_id uuid, p_friend_id uuid)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.is_banned() then raise exception 'Your account is suspended'; end if;
  if not public.is_verified() then raise exception 'Verify your email to invite'; end if;
  if not public.can_access_event(p_event_id) then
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

create or replace function public.respond_invite(p_invite_id uuid, p_accept boolean)
returns void
language plpgsql security definer set search_path = public as $$
declare v_event uuid;
begin
  select event_id into v_event from public.event_invites
    where id = p_invite_id and invitee_id = auth.uid() and status = 'pending';
  if v_event is null then return; end if;
  if p_accept then
    if public.is_banned() then raise exception 'Your account is suspended'; end if;
    if not public.is_verified() then raise exception 'Verify your email to join'; end if;
    insert into public.event_attendees (event_id, profile_id)
    values (v_event, auth.uid()) on conflict do nothing;
    update public.event_invites set status = 'accepted' where id = p_invite_id;
  else
    update public.event_invites set status = 'declined' where id = p_invite_id;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- friendships: send/accept only through RPCs; either side may still delete
-- ---------------------------------------------------------------------------
revoke insert, update on public.friendships from anon, authenticated;
revoke delete on public.friendships from anon;


-- ---------------------------------------------------------------------------
-- messages: banned users can no longer post
-- ---------------------------------------------------------------------------
drop policy if exists "post if joined" on public.messages;
create policy "post if joined"
  on public.messages for insert to authenticated
  with check (
    profile_id = auth.uid()
    and not public.is_banned()
    and exists (select 1 from public.event_attendees a
                where a.event_id = messages.event_id and a.profile_id = auth.uid())
  );
revoke update, delete on public.messages from anon, authenticated;

-- ---------------------------------------------------------------------------
-- reports, app_opens, blocks: only through their RPCs (the app uses the RPCs)
-- ---------------------------------------------------------------------------
revoke insert, update, delete on public.reports from anon, authenticated;    -- submit_report validates target_type
revoke insert, update, delete on public.app_opens from anon, authenticated;  -- record_app_open clamps the count
revoke insert, update on public.blocks from anon, authenticated;            -- block_user also drops the friendship
alter function public.submit_report(text, uuid, text) security definer;
alter function public.record_app_open(integer) security definer;
alter function public.block_user(uuid) security definer;

-- banned accounts can't make new friend connections either
create or replace function public.send_friend_request(p_handle text)
returns void
language plpgsql security definer set search_path = public as $$
declare v_target uuid;
begin
  if public.is_banned() then raise exception 'Your account is suspended'; end if;
  select id into v_target from public.profiles where lower(handle) = lower(p_handle);
  if v_target is null then raise exception 'No one found with that handle'; end if;
  if v_target = auth.uid() then raise exception 'You can''t add yourself'; end if;
  if public.is_blocked_with(v_target) then raise exception 'No one found with that handle'; end if;
  if exists (select 1 from public.friendships
             where (requester_id = auth.uid() and addressee_id = v_target)
                or (requester_id = v_target and addressee_id = auth.uid())) then
    raise exception 'You are already connected or have a pending request';
  end if;
  insert into public.friendships (requester_id, addressee_id) values (auth.uid(), v_target);
end;
$$;

create or replace function public.respond_friend_request(p_request_id uuid, p_accept boolean)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_accept then
    if public.is_banned() then raise exception 'Your account is suspended'; end if;
    update public.friendships set status = 'accepted'
      where id = p_request_id and addressee_id = auth.uid() and status = 'pending';
  else
    delete from public.friendships
      where id = p_request_id and addressee_id = auth.uid() and status = 'pending';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- tables clients never write
-- ---------------------------------------------------------------------------
revoke insert, update, delete on public.notification_outbox from anon, authenticated;
revoke update, delete on public.client_errors from anon, authenticated;

-- TRUNCATE ignores RLS. PostgREST can't issue it, but the API runs SQL as
-- `authenticated`, so one bad query must not be able to wipe a table.
-- TRIGGER (create triggers on someone else's table) and REFERENCES (point a
-- foreign key at it, which blocks deletes and probes for values) aren't needed
-- by any client either.
revoke truncate, references, trigger on all tables in schema public from anon, authenticated;
alter default privileges for role postgres in schema public
  revoke truncate, references, trigger on tables from anon, authenticated;

-- Policies whose grants are gone: drop them so a future re-grant can't revive the loose rules.
drop policy if exists "update own profile" on public.profiles;
drop policy if exists "insert own events" on public.events;
drop policy if exists "update own events" on public.events;
drop policy if exists "join as self" on public.event_attendees;
drop policy if exists "invite as self" on public.event_invites;
drop policy if exists "respond as invitee" on public.event_invites;
drop policy if exists "send as self" on public.friendships;
drop policy if exists "respond as addressee" on public.friendships;
drop policy if exists "block as self" on public.blocks;
drop policy if exists "file as self" on public.reports;
drop policy if exists "insert own app opens" on public.app_opens;

-- profiles keeps a narrow UPDATE: own row, and the column grant limits it to handle/avatar_url
drop policy if exists "update own handle or avatar" on public.profiles;
create policy "update own handle or avatar"
  on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- anon (no user at all) never writes anything
revoke insert, update, delete on
  public.app_opens, public.blocks, public.client_errors, public.event_attendees,
  public.event_invites, public.events, public.friendships, public.messages,
  public.notification_outbox, public.profiles, public.push_tokens, public.reports
from anon;

-- NOT fixable here: PostGIS's public.spatial_ref_sys (owned by supabase_admin, no RLS)
-- is writable by every signed-in client, and only its owner can revoke that. A client
-- deleting SRID 4326 would break every location query. See LAUNCH-CHECKLIST.md.

-- ---------------------------------------------------------------------------
-- the functions made SECURITY DEFINER above: signed-in callers only
-- ---------------------------------------------------------------------------
revoke all on function public.create_event(text, text, text, double precision, double precision, boolean,
  timestamptz, timestamptz, text, text, text, text) from public, anon;
revoke all on function public.update_event(uuid, text, text, text, double precision, double precision, boolean,
  timestamptz, timestamptz, text, text, text, text) from public, anon;
revoke all on function public.enable_event_link(uuid) from public, anon;
revoke all on function public.disable_event_link(uuid) from public, anon;
revoke all on function public.join_event(uuid) from public, anon;
revoke all on function public.invite_friend(uuid, uuid) from public, anon;
revoke all on function public.respond_invite(uuid, boolean) from public, anon;
revoke all on function public.send_friend_request(text) from public, anon;
revoke all on function public.respond_friend_request(uuid, boolean) from public, anon;
revoke all on function public.submit_report(text, uuid, text) from public, anon;
revoke all on function public.record_app_open(integer) from public, anon;
revoke all on function public.block_user(uuid) from public, anon;
revoke all on function public.validate_handle_change() from public, anon, authenticated;
grant execute on function public.submit_report(text, uuid, text) to authenticated;
grant execute on function public.record_app_open(integer) to authenticated;
grant execute on function public.block_user(uuid) to authenticated;

grant execute on function public.create_event(text, text, text, double precision, double precision, boolean,
  timestamptz, timestamptz, text, text, text, text) to authenticated;
grant execute on function public.update_event(uuid, text, text, text, double precision, double precision, boolean,
  timestamptz, timestamptz, text, text, text, text) to authenticated;
grant execute on function public.enable_event_link(uuid) to authenticated;
grant execute on function public.disable_event_link(uuid) to authenticated;
grant execute on function public.join_event(uuid) to authenticated;
grant execute on function public.invite_friend(uuid, uuid) to authenticated;
grant execute on function public.respond_invite(uuid, boolean) to authenticated;
grant execute on function public.send_friend_request(text) to authenticated;
grant execute on function public.respond_friend_request(uuid, boolean) to authenticated;
