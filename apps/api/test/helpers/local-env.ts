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

/** Throws unless the URL points at 127.0.0.1 or localhost. */
export function assertLocalDatabase(url: string): void {
  let host: string;
  try {
    host = new URL(url).hostname;
  } catch {
    throw new Error('Refusing to run against an unparseable DATABASE_URL');
  }
  if (host !== '127.0.0.1' && host !== 'localhost') {
    throw new Error(`Refusing to run integration tests against non-local database host "${host}"`);
  }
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
