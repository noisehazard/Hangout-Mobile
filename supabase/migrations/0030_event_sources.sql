-- 0030: where an imported hangout came from, so the apps can tag it
-- ("From afisha.md", "From Luma") and link to the original listing.
--
-- event_sources(p_ids) returns, for the given hangout ids, the source label and
-- the listing URL of those that were imported and are published. It reveals
-- nothing about people, and only for public hangouts that haven't ended (every
-- imported hangout is public), so anon may call it too. Ids that aren't
-- imported, aren't public, or have ended are simply absent from the result.
--
-- Re-runnable.

-- guard:begin
do $guard$
begin
  if to_regclass('public.imported_events') is null then
    raise exception '0030 needs 0029 applied first';
  end if;
end
$guard$;
-- guard:end

alter table public.import_sources add column if not exists label text;

update public.import_sources set label = 'Luma'      where kind = 'luma_ics' and label is null;
update public.import_sources set label = 'afisha.md' where kind = 'afisha'   and label is null;

-- Nullable so re-applying 0029 (whose seed rows have no label) still works;
-- a source without one shows its id.

create or replace function public.event_sources(p_ids uuid[])
returns table (event_id uuid, source_label text, url text)
language sql
stable
security definer
set search_path = ''
as $$
  select i.event_id, coalesce(s.label, s.id), i.url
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
