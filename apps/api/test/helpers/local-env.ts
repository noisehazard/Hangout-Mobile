import { parse } from 'pg-connection-string';
import type { Env } from '../../src/config/env';
import { loadEnv } from '../../src/config/env';

/*
 * LOCAL-ONLY test configuration. Every value here only works against the
 * local Supabase stack started with `npx supabase start` (see
 * scripts/local-db.md). Nothing here is a secret of the live project.
 */

/** Superuser connection — used only by the integration global setup. */
export const LOCAL_SUPERUSER_URL = 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';

/** Local-only password the global setup assigns to the `hangout_api` role. */
export const LOCAL_API_PASSWORD = 'hangout_api_local';

/** The API's own low-privilege login against the local stack. */
export const LOCAL_API_URL = `postgresql://hangout_api:${LOCAL_API_PASSWORD}@127.0.0.1:54322/postgres`;

/** Supabase CLI's well-known local JWT secret (local stack only). */
const LOCAL_JWT_SECRET = 'super-secret-jwt-token-with-at-least-32-characters-long';

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost']);

/**
 * Throws unless pg would connect to 127.0.0.1 or localhost over TCP. Validates the host as
 * `pg-connection-string` (what pg itself uses) resolves it, where a `?host=` query parameter
 * overrides the URL host, and refuses any `host`/`hostaddr` parameter or socket path outright.
 */
export function assertLocalDatabase(url: string): void {
  const refuse = (why: string): never => {
    throw new Error(`Refusing to run integration tests: ${why}`);
  };
  if (url.trim().startsWith('/')) refuse('socket-path connection strings are not allowed');
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url);
  } catch {
    return refuse('DATABASE_URL is not a valid URL');
  }
  if (parsedUrl.protocol !== 'postgresql:' && parsedUrl.protocol !== 'postgres:') {
    refuse(`unsupported protocol "${parsedUrl.protocol}"`);
  }
  for (const key of parsedUrl.searchParams.keys()) {
    const k = key.toLowerCase();
    if (k === 'host' || k === 'hostaddr') refuse(`the "${key}" query parameter is not allowed`);
  }
  const host = parse(url).host;
  if (!host || !LOCAL_HOSTS.has(host)) refuse(`non-local database host "${host ?? ''}"`);
}

/** Env for integration tests, always pointing at the local stack. */
export function localEnv(): Env {
  const env = loadEnv({
    DATABASE_URL: LOCAL_API_URL,
    SUPABASE_URL: 'http://127.0.0.1:54321',
    SUPABASE_JWT_SECRET: LOCAL_JWT_SECRET,
    NODE_ENV: 'test',
  });
  assertLocalDatabase(env.DATABASE_URL);
  return env;
}
