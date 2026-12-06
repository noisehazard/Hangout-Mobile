-- 0036: a short bio on profiles, and the hangouts someone is hosting.
--
-- Testers opened other people's profiles and found nothing to read. This adds:
--   * profiles.bio: up to 160 characters, written by the owner only (column grant,
--     like handle and avatar_url since 0026). Empty text is stored as null.
--   * get_public_profile returns bio as a new last column (same arguments; the
--     function is dropped and recreated because its result type changes).
--   * list_user_hangouts(p_id): that person's upcoming and ongoing hangouts that the
--     caller may see, using the same check as Discover (can_access_event_row: blocks,
--     banned hosts, friends-only and close-friends hangouts). No coordinates or place
--     names: the list links to each hangout's own page, which applies its own rules.
--
-- Requires 0035 (and so everything before it).

do $$
begin
  if to_regprocedure('public.is_profile_banned(uuid)') is null
     or not exists (select 1 from pg_policies where schemaname = 'storage' and policyname = 'event-photos owner upload') then
    raise exception '0036 needs 0035 applied first';
  end if;
end $$;

alter table public.profiles add column if not exists bio text;

alter table public.profiles drop constraint if exists profiles_bio_length;
alter table public.profiles add constraint profiles_bio_length
  check (bio is null or (char_length(bio) between 1 and 160));

-- Trim on write, and store an all-blank bio as null.
create or replace function public.normalize_bio()
returns trigger language plpgsql set search_path = public as $$
begin
  new.bio := nullif(btrim(new.bio), '');
  return new;
end;
$$;

drop trigger if exists profiles_normalize_bio on public.profiles;
create trigger profiles_normalize_bio
  before insert or update of bio on public.profiles
  for each row execute function public.normalize_bio();

grant update (bio) on public.profiles to authenticated;

drop function if exists public.get_public_profile(uuid);
create function public.get_public_profile(p_id uuid)
returns table (
  id uuid,
  handle text,
  avatar_url text,
  verified boolean,
  created_at timestamptz,
  mutual_friends integer,
  relationship text,
  request_id uuid,
  bio text
)
language sql stable security definer set search_path = public as $$
  with me as (select auth.uid() as uid),
  visible as (
    select 1
    where not exists (
      select 1 from public.blocks b, me
      where b.blocker_id = p_id and b.blocked_id = me.uid
    )
  ),
  rel as (
    select case
      when p_id = (select uid from me) then 'self'
      when exists (select 1 from public.blocks b, me
                   where b.blocker_id = me.uid and b.blocked_id = p_id) then 'i_blocked'
      when exists (select 1 from public.friendships f, me
                   where f.status = 'accepted'
                     and ((f.requester_id = me.uid and f.addressee_id = p_id)
                       or (f.requester_id = p_id and f.addressee_id = me.uid))) then 'friends'
      when exists (select 1 from public.friendships f, me
                   where f.status = 'pending'
                     and f.requester_id = me.uid and f.addressee_id = p_id) then 'outgoing'
      when exists (select 1 from public.friendships f, me
                   where f.status = 'pending'
                     and f.requester_id = p_id and f.addressee_id = me.uid) then 'incoming'
      else 'none'
    end as relationship
  ),
  req as (
    select f.id as request_id
    from public.friendships f, me
    where f.status = 'pending'
      and ((f.requester_id = me.uid and f.addressee_id = p_id)
        or (f.requester_id = p_id and f.addressee_id = me.uid))
    limit 1
  ),
  mutual as (
    select count(*)::int as n
    from (
      select case when requester_id = (select uid from me) then addressee_id else requester_id end as fid
      from public.friendships
      where status = 'accepted' and (select uid from me) in (requester_id, addressee_id)
    ) mine
    join (
      select case when requester_id = p_id then addressee_id else requester_id end as fid
      from public.friendships
      where status = 'accepted' and p_id in (requester_id, addressee_id)
    ) theirs on theirs.fid = mine.fid
  )
  select p.id, p.handle, p.avatar_url, p.verified, p.created_at,
         (select n from mutual),
         (select relationship from rel),
         (select request_id from req),
         -- Someone you blocked shows no bio, like the rest of their profile.
         case when (select relationship from rel) = 'i_blocked' then null else p.bio end
  from public.profiles p, visible
  where p.id = p_id;
$$;

revoke all on function public.get_public_profile(uuid) from public, anon;
grant execute on function public.get_public_profile(uuid) to authenticated, service_role;

create or replace function public.list_user_hangouts(p_id uuid)
returns table (
  id uuid,
  title text,
  theme text,
  starts_at timestamptz,
  ends_at timestamptz,
  attendee_count bigint
)
language sql stable security definer set search_path = public as $$
  select e.id, e.title, e.theme, e.starts_at, e.ends_at,
         (select count(*) from public.event_attendees a where a.event_id = e.id)
  from public.events e
  where e.host_id = p_id
    and e.ends_at > now()
    and public.can_access_event_row(e.host_id, e.visibility, e.id)
  order by e.starts_at
  limit 20;
$$;

revoke all on function public.list_user_hangouts(uuid) from public, anon;
grant execute on function public.list_user_hangouts(uuid) to authenticated, service_role;

-- Check: must return true.
--   select
--     exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'bio')
--     and has_column_privilege('authenticated', 'public.profiles', 'bio', 'update')
--     and pg_get_function_result('public.get_public_profile(uuid)'::regprocedure) like '%bio text%'
--     and not has_function_privilege('anon', 'public.get_public_profile(uuid)', 'execute')
--     and has_function_privilege('authenticated', 'public.list_user_hangouts(uuid)', 'execute')
--     and not has_function_privilege('anon', 'public.list_user_hangouts(uuid)', 'execute')
--     as migration_0036_ok;
