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
