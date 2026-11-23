import { Client } from 'pg';
import {
  assertLocalDatabase,
  LOCAL_API_PASSWORD,
  LOCAL_API_URL,
  LOCAL_IMPORTER_PASSWORD,
  LOCAL_IMPORTER_URL,
  LOCAL_SUPERUSER_URL,
} from './helpers/local-env';

/** Runs once before the integration suite: local-only guard, then (re)set the API and importer roles' local passwords. */
export default async function setup(): Promise<void> {
  assertLocalDatabase(LOCAL_SUPERUSER_URL);
  assertLocalDatabase(LOCAL_API_URL);
  assertLocalDatabase(LOCAL_IMPORTER_URL);
  const client = new Client({ connectionString: LOCAL_SUPERUSER_URL });
  await client.connect();
  try {
    await client.query(`alter role hangout_api password '${LOCAL_API_PASSWORD}'`);
    await client.query(`alter role hangout_importer password '${LOCAL_IMPORTER_PASSWORD}'`);
  } finally {
    await client.end();
  }
}
