-- Low-privilege login role for the NestJS API. The API connects as this role
-- and runs each request inside a transaction with
-- `set local role authenticated|anon`, so RLS and auth.uid() behave exactly
-- as they do for the phone app.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'hangout_api') then
    create role hangout_api login noinherit;
  end if;
end $$;
grant anon, authenticated to hangout_api;
grant usage on schema public to hangout_api;
-- No password here. Local: set by test setup. Live: set by Daniel in the SQL editor.
