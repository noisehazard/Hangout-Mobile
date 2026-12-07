-- ---------------------------------------------------------------------------
-- 0037: publish afisha.md events automatically.
--
-- Until now afisha.md was an untrusted source: its events waited as 'pending'
-- until someone ran approve_imported_event, and nobody on live is admin, so none
-- ever reached the map. Daniel chose (2026-12-07) to publish them straight away,
-- like the Luma calendar.
--
-- Nothing else changes:
--   * the 60 live imported events cap still applies;
--   * only events with real coordinates are published (from Daniel's set_venue or
--     the OpenStreetMap matcher); the rest stay in "More events in Chișinău";
--   * to take a bad one down, delete its hangout: a deleted import is never
--     brought back (import_event treats it as a tombstone).
-- Rows already waiting as 'pending' are published on the next daily run.
--
-- Only needs 0029 (the importer); it can go before or after 0036.

do $$
begin
  if to_regclass('public.import_sources') is null then
    raise exception '0037 needs 0029 (the event importer) applied first';
  end if;
end $$;

update public.import_sources set trusted = true where id = 'afisha';

-- Check: must return true.
--   select trusted as migration_0037_ok from public.import_sources where id = 'afisha';
