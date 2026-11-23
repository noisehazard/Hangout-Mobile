import { PgImporterDb } from './db.js';
import { Geocoder } from './geocode.js';
import { PoliteFetcher, userAgentFor } from './http.js';
import { runImport } from './run.js';

async function main(): Promise<number> {
  const dbUrl = process.env.IMPORTER_DATABASE_URL;
  if (!dbUrl) {
    console.error('IMPORTER_DATABASE_URL is required');
    return 1;
  }
  const dryRun = process.argv.slice(2).includes('--dry-run');
  const log = (line: string) => console.log(line);
  const fetcher = new PoliteFetcher({ userAgent: userAgentFor(process.env.IMPORTER_CONTACT_URL), log });

  const db = await PgImporterDb.connect(dbUrl);
  try {
    const geocoder = new Geocoder(db, fetcher, { dryRun, log });
    const summary = await runImport({ db, fetcher, geocoder, now: new Date(), dryRun, log });
    console.log(`\nSummary${dryRun ? ' (dry run, nothing written)' : ''}:`);
    console.table(summary.perSource);
    const results = Object.values(summary.perSource);
    return results.length > 0 && results.every((r) => r.failed) ? 1 : 0;
  } finally {
    try {
      await db.close();
    } catch (err) {
      console.error(`closing the database connection failed: ${(err as Error).message}`);
    }
  }
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  },
);
