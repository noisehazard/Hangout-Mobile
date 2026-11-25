-- 0034: blocks and bans cut access everywhere, not just on some readers.
--
-- Before this:
--   * a person the host blocked could still post in the hangout's chat (the
--     "post if joined" policy only checked attendance), and could still join a
--     PUBLIC hangout by id (can_access_event_row let 'public' through without a
--     block check; only the listing readers filtered blocks themselves);
--   * signed-in readers (Discover, the hangout page, my hangouts, links, friend
--     activity, chat, attendee lists) still showed hangouts hosted by banned
--     accounts. Only the logged-out website readers (0027) filtered them.
--
-- After this, the two shared access checks (can_access_event_row and
-- can_access_event) refuse a host who is banned or blocked with the caller,
-- except for the host themself. Everything that routes through them (events
-- RLS, attendee and message reads, join_event, invite_friend, nearby_events,
-- get_event) follows. Readers that don't route through them get the same
-- checks inline, and chat posting now requires can_access_event.
--
-- Requires 0033 (and so 0026-0032): apply it after 0033. Re-running any older
-- migration means re-running everything after it, ending with this file.

do $$
begin
  if to_regprocedure('public.admin_list_imported()') is null then
    raise exception '0034 needs 0033 applied first';
  end if;
end $$;

create or replace function public.is_profile_banned(p_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select banned from public.profiles where id = p_profile_id), false);
$$;

revoke all on function public.is_profile_banned(uuid) from public, anon, authenticated;

create or replace function public.can_access_event_row(p_host_id uuid, p_visibility text, p_event_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_host_id = auth.uid()
      or (not public.is_blocked_with(p_host_id)
          and not public.is_profile_banned(p_host_id)
          and (p_visibility = 'public'
               or (p_visibility = 'friends' and exists (
                     select 1 from public.friendships f
                     where f.status = 'accepted'
                       and ((f.requester_id = auth.uid() and f.addressee_id = p_host_id)
                         or (f.requester_id = p_host_id and f.addressee_id = auth.uid()))))
               or (p_visibility = 'private'
                   and ((public.is_close_friend_of(p_host_id)
                         and exists (
                           select 1 from public.events e
                           where e.id = p_event_id and e.host_id = p_host_id
                             and e.visibility = 'private'))
                        or exists (
                          select 1 from public.event_invites i
                          where i.event_id = p_event_id and i.invitee_id = auth.uid()
                            and i.inviter_id = p_host_id
                            and i.status <> 'declined')))));
$$;

create or replace function public.can_access_event(p_event_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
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
          and not public.is_profile_banned(e.host_id)
        )
      )
  );
$$;

-- Chat: an attendee may post only while they can still see the hangout.
drop policy if exists "post if joined" on public.messages;
create policy "post if joined" on public.messages
  for insert to authenticated
  with check (
    profile_id = auth.uid()
    and not public.is_banned()
    and exists (
      select 1 from public.event_attendees a
      where a.event_id = messages.event_id and a.profile_id = auth.uid()
    )
    and public.can_access_event(messages.event_id)
  );

-- Share links: a banned host's hangout no longer opens from its link.
create or replace function public.get_event_by_link(p_event_id uuid, p_token uuid)
returns table(id uuid, host_id uuid, host_handle text, title text, description text, theme text, photo_url text, latitude double precision, longitude double precision, open_to_strangers boolean, starts_at timestamp with time zone, ends_at timestamp with time zone, attendee_count bigint, location_name text, friends_going bigint, location_precision text, approximate boolean, visibility text)
language sql
stable
security definer
set search_path = public
as $$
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
      and (e.host_id = auth.uid() or not p.banned)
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

-- My hangouts: joined hangouts drop out once their host is banned or blocked
-- with you. Your own hangouts always stay.
create or replace function public.my_events()
returns table(id uuid, host_id uuid, host_handle text, title text, description text, theme text, photo_url text, latitude double precision, longitude double precision, open_to_strangers boolean, starts_at timestamp with time zone, ends_at timestamp with time zone, attendee_count bigint, location_name text, friends_going bigint, location_precision text, approximate boolean, visibility text)
language sql
stable
security definer
set search_path = public
as $$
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
           or (exists (select 1 from public.event_attendees a
                       where a.event_id = e.id and a.profile_id = auth.uid())
               and not p.banned
               and not public.is_blocked_with(e.host_id)))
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

-- Friend activity: nothing about a banned host's hangouts, and nothing from a
-- banned friend.
create or replace function public.friend_activity()
returns table(kind text, actor_id uuid, actor_handle text, actor_avatar_url text, event_id uuid, event_title text, event_theme text, at timestamp with time zone)
language sql
stable
security definer
set search_path = public
as $$
  with my_friends as (
    select case when requester_id = auth.uid() then addressee_id else requester_id end as fid
    from public.friendships
    where status = 'accepted' and (requester_id = auth.uid() or addressee_id = auth.uid())
  )
  select 'hosting' as kind, e.host_id as actor_id, p.handle as actor_handle,
         p.avatar_url as actor_avatar_url, e.id as event_id, e.title as event_title,
         e.theme as event_theme, e.created_at as at
  from public.events e
  join my_friends mf on mf.fid = e.host_id
  join public.profiles p on p.id = e.host_id
  where e.visibility in ('public', 'friends') and e.ends_at > now()
    and not public.is_blocked_with(e.host_id)
    and not p.banned
  union all
  select 'joined' as kind, a.profile_id as actor_id, p.handle as actor_handle,
         p.avatar_url as actor_avatar_url, e.id as event_id, e.title as event_title,
         e.theme as event_theme, a.joined_at as at
  from public.event_attendees a
  join my_friends mf on mf.fid = a.profile_id
  join public.events e on e.id = a.event_id
  join public.profiles p on p.id = a.profile_id
  where e.visibility in ('public', 'friends') and e.ends_at > now()
    and a.profile_id <> e.host_id
    and not public.is_blocked_with(a.profile_id)
    and not p.banned
    and not public.is_profile_banned(e.host_id)
  order by at desc
  limit 50;
$$;

-- Check: must return true.
--   select
--     pg_get_functiondef('public.can_access_event_row(uuid,text,uuid)'::regprocedure) like '%is_profile_banned%'
--     and pg_get_functiondef('public.can_access_event(uuid)'::regprocedure) like '%event_attendees%is_blocked_with%is_profile_banned%'
--     and (select with_check from pg_policies where tablename = 'messages' and policyname = 'post if joined') like '%can_access_event%'
--     and pg_get_functiondef('public.my_events()'::regprocedure) like '%banned%'
--     and pg_get_functiondef('public.get_event_by_link(uuid,uuid)'::regprocedure) like '%banned%'
--     and pg_get_functiondef('public.friend_activity()'::regprocedure) like '%banned%'
--     and not has_function_privilege('authenticated', 'public.is_profile_banned(uuid)', 'execute')
--     as migration_0034_ok;
