-- 0033: moderate imported events from the website.
--
-- Until now an afisha event reached the map only when the owner ran
-- approve_imported_event in the SQL editor. These wrappers let a signed-in
-- admin (profiles.is_admin) do the same from the website's admin page.
--
--   admin_list_imported()          admins: imported events waiting for approval
--                                  that have not ended and have a point, soonest
--                                  first, at most 200
--   admin_approve_imported(s, e)   admins: approve_imported_event; returns the hangout id
--   admin_reject_imported(s, e)    admins: reject_imported_event
--
-- approve_imported_event / reject_imported_event stay owner-only; the wrappers
-- add the admin check and nothing else.
--
-- Re-runnable.

-- guard:begin
do $guard$
begin
  if to_regprocedure('public.place_venue(text, double precision, double precision, text)') is null then
    raise exception '0033 needs 0032 applied first';
  end if;
end
$guard$;
-- guard:end

create or replace function public.admin_list_imported()
returns table (
  source_id text, source_label text, external_id text, title text, description text, theme text,
  location_name text, lat double precision, lng double precision,
  starts_at timestamptz, ends_at timestamptz, url text
)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Not authorized'; end if;
  return query
    select i.source_id, coalesce(s.label, s.id), i.external_id, i.title, i.description, i.theme,
           i.location_name, i.lat, i.lng, i.starts_at, i.ends_at, i.url
      from public.imported_events i
      join public.import_sources s on s.id = i.source_id
     where i.status = 'pending' and i.ends_at > now() and i.lat is not null and i.lng is not null
     order by i.starts_at, i.source_id, i.external_id
     limit 200;
end;
$$;

create or replace function public.admin_approve_imported(p_source_id text, p_external_id text)
returns uuid
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Not authorized'; end if;
  return public.approve_imported_event(p_source_id, p_external_id);
end;
$$;

create or replace function public.admin_reject_imported(p_source_id text, p_external_id text)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Not authorized'; end if;
  perform public.reject_imported_event(p_source_id, p_external_id);
end;
$$;

revoke all on function public.admin_list_imported() from public, anon;
revoke all on function public.admin_approve_imported(text, text) from public, anon;
revoke all on function public.admin_reject_imported(text, text) from public, anon;
grant execute on function public.admin_list_imported() to authenticated;
grant execute on function public.admin_approve_imported(text, text) to authenticated;
grant execute on function public.admin_reject_imported(text, text) to authenticated;
