import { userAgentFor } from './http.js';
import { ensureOsmIndex } from './osm/cache.js';

/** `npm run osm-index`: download the Moldova extract if needed and (re)build the Chișinău index. */
ensureOsmIndex({ userAgent: userAgentFor(process.env.IMPORTER_CONTACT_URL) }).then(
  () => {
    process.exitCode = 0;
  },
  (err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  },
);
