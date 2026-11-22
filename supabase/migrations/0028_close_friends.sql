-- 0028: close friends.
--
-- Each user keeps a private list of close friends. A host's close friends can
-- find (nearby_events) and join (join_event, through can_access_event) the
-- host's `private` hangouts, as can anyone the host invited whose invite is
-- still pending or accepted. A declined invite no longer opens the hangout.
--
-- Privacy rules this file keeps:
--   * Only the owner reads their own rows (RLS), and nobody writes the table
--     except through add_close_friend / remove_close_friend.
--   * No function returns another person's list or says whose list you are on.
--   * A row dies with the friendship (unfriend, or a declined request) and with
--     a block in either direction, so becoming friends again starts as a plain
--     friend.
--   * A block always wins: is_close_friend_of and the private branch of
--     can_access_event_row both check is_blocked_with.
--
-- Only the host invites to a private hangout: a close friend or an invitee who
-- could invite would hand out access the host never chose.
--
-- Result columns of existing RPCs (nearby_events, list_friends, …) are
-- unchanged, so installed phone builds keep working.
--
-- Requires 0027 (and so 0026): apply it after 0027, never before or without
-- it. Re-running any older migration means re-running 0026, 0027, then 0028.

-- guard:begin
do $guard$
begin
  if to_regprocedure('public.browse_events(double precision,double precision,double precision,double precision,timestamptz,timestamptz,text)') is null then
    raise exception '0028 needs 0027 applied first';
  end if;
end
$guard$;
-- guard:end

-- ---------------------------------------------------------------------------
-- The table
-- ---------------------------------------------------------------------------

create table if not exists public.close_friends (
  owner_id   uuid references public.profiles(id) on delete cascade,
  friend_id  uuid references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (owner_id, friend_id),
  check (owner_id <> friend_id)
);

alter table public.close_friends enable row level security;

drop policy if exists "see own close friends" on public.close_friends;
create policy "see own close friends" on public.close_friends for select to authenticated
  using (owner_id = auth.uid());

revoke insert, update, delete on public.close_friends from anon, authenticated;

-- ---------------------------------------------------------------------------
-- A friendship or a block ending the relationship removes the rows both ways
-- ---------------------------------------------------------------------------

create or replace function public.close_friends_drop_on_unfriend()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from public.close_friends cf
  where (cf.owner_id = old.requester_id and cf.friend_id = old.addressee_id)
     or (cf.owner_id = old.addressee_id and cf.friend_id = old.requester_id);
  return old;
end;
$$;

drop trigger if exists close_friends_drop_on_unfriend on public.friendships;
create trigger close_friends_drop_on_unfriend
  after delete on public.friendships
  for each row execute function public.close_friends_drop_on_unfriend();

create or replace function public.close_friends_drop_on_block()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from public.close_friends cf
  where (cf.owner_id = new.blocker_id and cf.friend_id = new.blocked_id)
     or (cf.owner_id = new.blocked_id and cf.friend_id = new.blocker_id);
  return new;
end;
$$;

drop trigger if exists close_friends_drop_on_block on public.blocks;
create trigger close_friends_drop_on_block
  after insert on public.blocks
  for each row execute function public.close_friends_drop_on_block();

-- Trigger functions are never called directly (EXECUTE is only checked when a
-- trigger is created, not when it fires).
revoke all on function public.close_friends_drop_on_unfriend() from public, anon, authenticated;
revoke all on function public.close_friends_drop_on_block() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- is_close_friend_of: is the caller on p_host's list, still a friend, unblocked
-- ---------------------------------------------------------------------------

create or replace function public.is_close_friend_of(p_host uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
           select 1 from public.close_friends cf
           where cf.owner_id = p_host and cf.friend_id = auth.uid())
     and exists (
           select 1 from public.friendships f
           where f.status = 'accepted'
             and ((f.requester_id = auth.uid() and f.addressee_id = p_host)
               or (f.requester_id = p_host and f.addressee_id = auth.uid())))
     and not public.is_blocked_with(p_host);
$$;

-- ---------------------------------------------------------------------------
-- can_access_event_row: private = close friends + invited by the host (not
-- declined)
--
-- Only an invite the host sent counts. Invites a guest sent before 0028 made
-- private hangouts host-only-invite stop opening the hangout; anyone who
-- already joined keeps access through can_access_event's attendee branch.
--
-- Same signature as 0018; only the private branch changes. The close-friend
-- part also requires p_event_id to be a real private hangout of p_host_id, so
-- calling this with a made-up or non-private event id can't reveal whose list
-- the caller is on; only seeing an actual private party does. The host branch
-- comes first, so create_event's INSERT ... RETURNING (0018) is unaffected. can_access_event
-- (0027) is left alone: its attendee branch is why someone who joined keeps
-- the detail, attendees and chat after being unstarred.
-- ---------------------------------------------------------------------------

create or replace function public.can_access_event_row(
  p_host_id uuid, p_visibility text, p_event_id uuid
)
returns boolean language sql stable security definer set search_path = public as $$
  select p_host_id = auth.uid()
      or p_visibility = 'public'
      or (p_visibility = 'friends' and exists (
            select 1 from public.friendships f
            where f.status = 'accepted'
              and ((f.requester_id = auth.uid() and f.addressee_id = p_host_id)
                or (f.requester_id = p_host_id and f.addressee_id = auth.uid()))))
      or (p_visibility = 'private'
          and not public.is_blocked_with(p_host_id)
          and ((public.is_close_friend_of(p_host_id)
                and exists (
                  select 1 from public.events e
                  where e.id = p_event_id and e.host_id = p_host_id
                    and e.visibility = 'private'))
               or exists (
                 select 1 from public.event_invites i
                 where i.event_id = p_event_id and i.invitee_id = auth.uid()
                   and i.inviter_id = p_host_id
                   and i.status <> 'declined')));
$$;

-- ---------------------------------------------------------------------------
-- nearby_events: the 0024 body; the visibility test is now the shared row
-- predicate, so close friends and invitees see private hangouts on the map.
-- Same signature and result columns.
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
      and public.can_access_event_row(e.host_id, e.visibility, e.id)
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

-- ---------------------------------------------------------------------------
-- invite_friend: the 0027 body, plus only the host invites to a private one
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
  if exists (
      select 1 from public.events e
      where e.id = p_event_id and e.visibility = 'private' and e.host_id <> auth.uid()) then
    raise exception 'Only the host can invite people to a private hangout';
  end if;
  if public.is_blocked_with(p_friend_id) then raise exception 'Cannot invite this person'; end if;
  if not exists (select 1 from public.friendships f
      where f.status = 'accepted'
        and ((f.requester_id = auth.uid() and f.addressee_id = p_friend_id)
          or (f.requester_id = p_friend_id and f.addressee_id = auth.uid()))) then
    raise exception 'You can only invite friends';
  end if;
  -- A declined invite grants nothing since 0028, so inviting again turns it
  -- back into a fresh pending invite (and trg_notify_event_invite_again tells
  -- the invitee). A pending or accepted invite is left as it is.
  insert into public.event_invites (event_id, inviter_id, invitee_id)
  values (p_event_id, auth.uid(), p_friend_id)
  on conflict (event_id, invitee_id) do update
    set status = 'pending', inviter_id = excluded.inviter_id, created_at = now()
    where public.event_invites.status = 'declined';
end;
$$;

-- A declined invite turned back into a pending one notifies the invitee the
-- same way a new invite does (0016's notify_event_invite). respond_invite
-- only moves pending to accepted or declined, so only a re-invite fires this.
drop trigger if exists trg_notify_event_invite_again on public.event_invites;
create trigger trg_notify_event_invite_again after update on public.event_invites
  for each row
  when (old.status = 'declined' and new.status = 'pending')
  execute function public.notify_event_invite();

-- ---------------------------------------------------------------------------
-- The owner's RPCs
-- ---------------------------------------------------------------------------

create or replace function public.add_close_friend(p_friend_id uuid)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.is_banned() then raise exception 'Your account is suspended'; end if;
  if not exists (select 1 from public.friendships f
      where f.status = 'accepted'
        and ((f.requester_id = auth.uid() and f.addressee_id = p_friend_id)
          or (f.requester_id = p_friend_id and f.addressee_id = auth.uid())))
     or public.is_blocked_with(p_friend_id) then
    raise exception 'You can only add friends to close friends';
  end if;
  insert into public.close_friends (owner_id, friend_id)
  values (auth.uid(), p_friend_id)
  on conflict do nothing;
end;
$$;

create or replace function public.remove_close_friend(p_friend_id uuid)
returns void
language sql security definer set search_path = public as $$
  delete from public.close_friends
  where owner_id = auth.uid() and friend_id = p_friend_id;
$$;

create or replace function public.list_close_friend_ids()
returns table (friend_id uuid)
language sql stable security invoker set search_path = public as $$
  select cf.friend_id
  from public.close_friends cf
  where cf.owner_id = auth.uid()
    and exists (
      select 1 from public.friendships f
      where f.status = 'accepted'
        and ((f.requester_id = auth.uid() and f.addressee_id = cf.friend_id)
          or (f.requester_id = cf.friend_id and f.addressee_id = auth.uid())))
  order by cf.created_at;
$$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

-- is_close_friend_of is called only inside security definer functions
-- (can_access_event_row); granting it to clients would let anyone ask whose
-- list they are on.
revoke all on function public.is_close_friend_of(uuid) from public, anon, authenticated;
revoke all on function public.can_access_event_row(uuid, text, uuid) from public, anon;
revoke all on function public.nearby_events(double precision, double precision, integer) from public, anon;
revoke all on function public.invite_friend(uuid, uuid) from public, anon;
revoke all on function public.add_close_friend(uuid) from public, anon;
revoke all on function public.remove_close_friend(uuid) from public, anon;
revoke all on function public.list_close_friend_ids() from public, anon;
grant execute on function public.can_access_event_row(uuid, text, uuid) to authenticated;
grant execute on function public.nearby_events(double precision, double precision, integer) to authenticated;
grant execute on function public.invite_friend(uuid, uuid) to authenticated;
grant execute on function public.add_close_friend(uuid) to authenticated, service_role;
grant execute on function public.remove_close_friend(uuid) to authenticated, service_role;
grant execute on function public.list_close_friend_ids() to authenticated, service_role;
