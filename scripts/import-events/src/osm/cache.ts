import { createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { buildOsmIndex, type OsmIndex } from './index-build.js';
import { OsmMatcher } from './match.js';

/**
 * The OpenStreetMap address book for Chișinău, built from Geofabrik's Moldova extract
 * (© OpenStreetMap contributors, ODbL). The extract is downloaded at most once a week; the
 * importer only ever reads the small index built from it.
 */

export const EXTRACT_URL = 'https://download.geofabrik.de/europe/moldova-latest.osm.pbf';
export const MAX_AGE_DAYS = 7;

/** OSM_CACHE_DIR, or `.cache` in this package (git-ignored). */
export function cacheDir(): string {
  return process.env.OSM_CACHE_DIR ?? resolve(dirname(fileURLToPath(import.meta.url)), '../../.cache');
}

export const indexPath = (dir = cacheDir()) => join(dir, 'osm-chisinau.json');
const extractPath = (dir: string) => join(dir, 'moldova-latest.osm.pbf');

function ageDays(path: string, now: number): number {
  return existsSync(path) ? (now - statSync(path).mtimeMs) / 86_400_000 : Infinity;
}

async function download(url: string, to: string, userAgent: string, log: (l: string) => void): Promise<string> {
  log(`downloading ${url}`);
  const res = await fetch(url, { headers: { 'User-Agent': userAgent }, redirect: 'follow' });
  if (!res.ok || !res.body) throw new Error(`GET ${url} -> HTTP ${res.status}`);
  const tmp = `${to}.part`;
  await pipeline(Readable.fromWeb(res.body as import('node:stream/web').ReadableStream), createWriteStream(tmp));
  renameSync(tmp, to);
  return res.headers.get('last-modified') ?? new Date().toUTCString();
}

/** Makes sure a fresh index exists (downloading and rebuilding when it is a week old). Returns its path. */
export async function ensureOsmIndex(opts: {
  userAgent: string;
  dir?: string;
  now?: number;
  log?: (line: string) => void;
}): Promise<string> {
  const dir = opts.dir ?? cacheDir();
  const now = opts.now ?? Date.now();
  const log = opts.log ?? ((l) => console.log(l));
  const out = indexPath(dir);
  if (ageDays(out, now) < MAX_AGE_DAYS) {
    log(`OSM index is fresh: ${out}`);
    return out;
  }
  mkdirSync(dir, { recursive: true });
  const pbf = extractPath(dir);
  let extractDate = existsSync(pbf) ? new Date(statSync(pbf).mtimeMs).toUTCString() : '';
  if (ageDays(pbf, now) >= MAX_AGE_DAYS) extractDate = await download(EXTRACT_URL, pbf, opts.userAgent, log);
  const index = buildOsmIndex(pbf, `© OpenStreetMap contributors (ODbL), Geofabrik Moldova extract of ${extractDate}`);
  writeFileSync(out, JSON.stringify(index));
  log(`OSM index built: ${index.places.length} places near Chișinău -> ${out}`);
  return out;
}

/** The matcher from the index, or null (with a log line) when there is none: venues then wait for the owner. */
export function loadOsmMatcher(path = indexPath(), log: (line: string) => void = console.log): OsmMatcher | null {
  if (!existsSync(path)) {
    log(`no OSM index at ${path}; unknown venues wait for coordinates (build it with: npm run osm-index)`);
    return null;
  }
  try {
    const index = JSON.parse(readFileSync(path, 'utf8')) as OsmIndex;
    if (!Array.isArray(index.places)) throw new Error('no places');
    log(`OSM index: ${index.places.length} places, built ${index.builtAt}`);
    return new OsmMatcher(index.places);
  } catch (err) {
    log(`OSM index at ${path} is unreadable (${(err as Error).message}); unknown venues wait for coordinates`);
    return null;
  }
}
