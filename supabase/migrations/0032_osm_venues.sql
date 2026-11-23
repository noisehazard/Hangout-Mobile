-- 0032: venues placed from OpenStreetMap.
--
-- The importer now looks unknown venues up in an OpenStreetMap address book of
-- Chișinău (built from Geofabrik's Moldova extract, © OpenStreetMap
-- contributors, ODbL): by venue name first, then by street address. A match
-- gives the venue its point; afisha events there still wait for the owner's
-- approval before they reach the map.
--
--   import_venues.placed_by  'owner' (set_venue), 'osm:name' or 'osm:address'
--   place_venue(...)         importer only: fills a venue that has no point yet;
--                            never touches one the owner placed
--   set_venue                unchanged, plus placed_by = 'owner' (it can
--                            correct an OpenStreetMap point)
--
-- Re-runnable.

-- guard:begin
do $guard$
begin
  if to_regprocedure('public.upcoming_listings()') is null then
    raise exception '0032 needs 0031 applied first';
  end if;
end
$guard$;
-- guard:end

alter table public.import_venues add column if not exists placed_by text;
update public.import_venues set placed_by = 'owner' where lat is not null and placed_by is null;
alter table public.import_venues drop constraint if exists import_venues_placed_by_check;
alter table public.import_venues add constraint import_venues_placed_by_check
  check (placed_by in ('owner', 'osm:name', 'osm:address'));

-- Returns true when it placed the venue, false when the venue already has a
-- point (from anyone) or isn't in the list.
create or replace function public.place_venue(
  p_key text, p_lat double precision, p_lng double precision, p_how text
)
returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_done int;
begin
  if p_how is null or p_how not in ('osm:name', 'osm:address')
     or p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180
     or ST_Distance(ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography,
                    ST_SetSRID(ST_MakePoint(28.8638, 47.0105), 4326)::geography) > 25000 then
    raise exception 'Invalid venue point';
  end if;
  update public.import_venues v
     set lat = p_lat, lng = p_lng, placed_by = p_how
   where v.address_key = p_key and v.lat is null;
  get diagnostics v_done = row_count;
  return v_done > 0;
end;
$$;

-- Same as 0029, plus placed_by = 'owner'.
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
  update public.import_venues v set lat = p_lat, lng = p_lng, placed_by = 'owner' where v.address_key = p_key;
end;
$$;

revoke all on function public.place_venue(text, double precision, double precision, text)
  from public, anon, authenticated;
grant execute on function public.place_venue(text, double precision, double precision, text) to hangout_importer;
revoke all on function public.set_venue(text, double precision, double precision)
  from public, anon, authenticated, hangout_importer;
