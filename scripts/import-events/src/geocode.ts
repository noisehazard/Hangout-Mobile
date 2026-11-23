import type { ImporterDb } from './db.js';
import { withinChisinau, type LatLng } from './geo.js';
import type { Fetcher } from './http.js';
import { normaliseKey } from './text.js';

export interface GeocoderOptions {
  /** Minimum gap between two Nominatim requests (default 1100 ms). */
  minIntervalMs?: number;
  /** Dry run: read the cache and ask Nominatim, but never store. */
  dryRun?: boolean;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  log?: (line: string) => void;
}

const realSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function nominatimUrl(query: string): string {
  return (
    'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=md&q=' +
    encodeURIComponent(`${query}, Chișinău, Moldova`)
  );
}

/** Street (or venue) to a point in Chișinău, through the geocode cache, then Nominatim. */
export class Geocoder {
  private readonly minIntervalMs: number;
  private readonly dryRun: boolean;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly now: () => number;
  private readonly log: (line: string) => void;
  private lastAt: number | null = null;

  constructor(
    private readonly db: Pick<ImporterDb, 'geocodeLookup' | 'geocodeStore'>,
    private readonly fetcher: Fetcher,
    opts: GeocoderOptions = {},
  ) {
    this.minIntervalMs = opts.minIntervalMs ?? 1100;
    this.dryRun = opts.dryRun ?? false;
    this.sleep = opts.sleep ?? realSleep;
    this.now = opts.now ?? Date.now;
    this.log = opts.log ?? ((line) => console.log(line));
  }

  async locate(street: string | null, venue: string | null): Promise<LatLng | null> {
    const query = (street ?? venue)?.trim();
    if (!query) return null;
    const key = normaliseKey(query);
    if (!key) return null;

    const hit = await this.db.geocodeLookup(key);
    if (hit.cached) return hit.lat != null && hit.lng != null ? { lat: hit.lat, lng: hit.lng } : null;

    if (this.lastAt !== null) {
      const wait = this.lastAt + this.minIntervalMs - this.now();
      if (wait > 0) await this.sleep(wait);
    }
    this.lastAt = this.now();

    let body: string | null;
    try {
      body = await this.fetcher.get(nominatimUrl(query));
    } catch (err) {
      // A failed request says nothing about the address: don't cache it.
      this.log(`geocode failed for "${query}": ${(err as Error).message}`);
      return null;
    }
    if (body === null) return null; // robots.txt disallowed; logged by the fetcher

    let point: LatLng | null = null;
    try {
      const results = JSON.parse(body) as unknown;
      if (!Array.isArray(results)) {
        // An error object or anything else that isn't a result list: a failed request, not "no result".
        this.log(`geocode returned no result list for "${query}"`);
        return null;
      }
      const first = results[0] as { lat?: string; lon?: string } | undefined;
      const lat = Number(first?.lat);
      const lng = Number(first?.lon);
      if (first && withinChisinau(lat, lng)) point = { lat, lng };
    } catch {
      this.log(`geocode returned unreadable JSON for "${query}"`);
      return null;
    }

    if (!this.dryRun) await this.db.geocodeStore(key, point?.lat ?? null, point?.lng ?? null);
    return point;
  }
}
