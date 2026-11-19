import { Client } from 'pg';
import { assertLocalDatabase, LOCAL_API_PASSWORD, LOCAL_API_URL, LOCAL_SUPERUSER_URL } from './helpers/local-env';

/** Runs once before the integration suite: local-only guard, then (re)set the API role's local password. */
export default async function setup(): Promise<void> {
  assertLocalDatabase(LOCAL_SUPERUSER_URL);
  assertLocalDatabase(LOCAL_API_URL);
  const client = new Client({ connectionString: LOCAL_SUPERUSER_URL });
  await client.connect();
  try {
    await client.query(`alter role hangout_api password '${LOCAL_API_PASSWORD}'`);
  } finally {
    await client.end();
  }
}
