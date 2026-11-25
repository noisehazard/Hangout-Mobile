# Local Supabase stack

Used by the API's integration and privacy tests. Everything runs on
`127.0.0.1`. **Never point tests at the live project** — no `supabase link`,
no `db push`.

Needs Docker Desktop running.

## Start

```
npx supabase start -x studio,imgproxy,edge-runtime,logflare,vector,supavisor,postgres-meta --ignore-health-check
```

The excluded services are not needed by the tests and save several GB of
images (Realtime is kept: the website's chat needs it); health checks are skipped because they time out on slow machines.
Kept: db, auth, gateway, rest, realtime, storage (migrations 0003/0012 touch
`storage.buckets`), mail catcher. Only run one `supabase start` at a time.

`npx supabase db reset` applies migrations `0001`+ from scratch. After
starting on a fresh volume you may need to run it once so every migration is
applied.

To apply one migration by hand (stdin, from the repo root):

```
docker exec -i supabase_db_HangoutAI psql -1 -U postgres -d postgres -v ON_ERROR_STOP=1 < supabase/migrations/0028_close_friends.sql
```

`-1` runs the whole file as one transaction, so a failure partway through
rolls everything back instead of leaving the migration half applied. Keep
`-v ON_ERROR_STOP=1` with it: without it psql carries on past the error.

`0029_event_importer.sql` goes after `0028` (it refuses to run without it)
and is applied the same way, with `0029_event_importer.sql` as the file.
`0030_event_sources.sql` (the "From afisha.md" tags) goes after `0029`, the same way.
`0031_event_listings.sql` (the "More events in Chișinău" list) goes after `0030`, and `0032_osm_venues.sql` (venues placed from OpenStreetMap) after `0031`, and `0033_admin_imports.sql` (approve and reject from the website's `/admin` page) after `0032`, and `0034_block_and_ban_access.sql` (blocks and bans cut chat, joining and reading) after `0033`, and `0035_photo_storage_rules.sql` (event photos in your own folder, JPEG up to 5 MB) after `0034`, the same way.

Re-running any older migration by hand means re-running `0026`, `0027` and
then `0028` right after it, in that order (older files redefine RPCs and grants
those three change; `0027` refuses to run without `0026`, and `0028` without
`0027`).

## Stop

```
npx supabase stop
```

## Ports

- API gateway: `http://127.0.0.1:54321`
- Postgres: `127.0.0.1:54322`
- Mail catcher (Mailpit): `http://127.0.0.1:54324`

## Keys

Anon key, service-role key and JWT secret: `npx supabase status -o env`.
They are local-only defaults; do not commit them.

## The `hangout_api` role

Migration `0025_api_role.sql` creates the role without a password. Set it
locally with:

```
psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" -c "alter role hangout_api password 'hangout_api_local'"
```

The API then connects as
`postgresql://hangout_api:hangout_api_local@127.0.0.1:54322/postgres`.

## The `hangout_importer` role

Migration `0029_event_importer.sql` creates the event importer's role without
a password. The integration tests' global setup sets it to
`hangout_importer_local`; to set it by hand:

```
psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" -c "alter role hangout_importer password 'hangout_importer_local'"
```

The importer then connects as
`postgresql://hangout_importer:hangout_importer_local@127.0.0.1:54322/postgres`.
It can only execute `import_sources_list`, `venue_lookup`, `import_event` and
`finish_import_run`; it has no table rights.

To run the importer against the local stack (it fetches the real Luma feed
and afisha.md, politely: 2 s between requests to one host, robots.txt obeyed,
so a full afisha pass of 300 pages takes about 10 minutes):

```
IMPORTER_DATABASE_URL=postgresql://hangout_importer:hangout_importer_local@127.0.0.1:54322/postgres npm run import -w @hangout/import-events -- --dry-run
```

`--dry-run` reads the sources and the venue list (without recording new venues) and logs
`would import: <start> <title> @ <place>`; it writes nothing. Drop the flag
to import. `IMPORTER_CONTACT_URL` (optional) replaces the repo link in the
User-Agent.

To publish or reject a pending import locally, as `postgres`:

```
select public.approve_imported_event('afisha', '<external_id>');
select public.reject_imported_event('afisha', '<external_id>');
```

## Afisha venues

A (non-dry) run records every venue it meets. Unknown ones are looked up in an
OpenStreetMap address book of Chișinău, by venue name and then by street
address; a clear match gives the venue its point (`placed_by` is `osm:name` or
`osm:address`). Build the address book first (downloads Geofabrik's ~100 MB
Moldova extract at most once a week; keep it on D:):

```
OSM_CACHE_DIR=D:/DevCache/osm npm run osm-index -w @hangout/import-events
```

and pass the same `OSM_CACHE_DIR` to `npm run import`. Without the address
book, venues simply wait for coordinates. List the ones still waiting, as
`postgres`:

```
select address_key, label, last_seen_at from public.import_venues where lat is null order by last_seen_at desc;
```

For each, find the venue in Google Maps, right-click it, click the coordinates
to copy them, and run `select public.set_venue('<address_key>', <lat>, <lng>);`
(it refuses a point more than 25 km from Chișinău, and also corrects an
OpenStreetMap point; the importer never overrides it). Events at a venue
without coordinates are listed under "More events" and retried on the next run.
