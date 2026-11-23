import type { ImporterDb } from './db.js';
import { withinChisinau, type LatLng } from './geo.js';
import type { OsmMatcher } from './osm/match.js';
import { normaliseKey } from './text.js';

/** Address fields some listings fill with a word instead of a place. */
const PLACEHOLDERS = new Set(['offline', 'online']);

function usable(s: string | null): string | null {
  const t = s?.replace(/\s+/g, ' ').trim();
  if (!t || PLACEHOLDERS.has(t.toLowerCase())) return null;
  return t;
}

/** The venue-list key and the label shown to the owner, or null when neither field names a place. */
export function venueKey(venue: string | null, street: string | null): { key: string; label: string } | null {
  const v = usable(venue);
  const s = usable(street);
  const key = normaliseKey(v ?? s ?? '');
  if (!key) return null;
  const both = v && s && normaliseKey(v) !== normaliseKey(s);
  return { key, label: both ? `${v}, ${s}` : (v ?? s)! };
}

/**
 * Places an event at a venue from the venue list (public.import_venues). A venue without
 * coordinates is recorded (except in a dry run); when an OpenStreetMap matcher is given, it is
 * looked up there (by name, then address) and, if found, gets that point. Otherwise it waits for
 * the owner and the event is not placed.
 */
export class VenueBook {
  private readonly dryRun: boolean;
  private readonly matcher: OsmMatcher | null;
  private readonly log: (line: string) => void;
  /** One OSM lookup per venue per run. */
  private readonly tried = new Map<string, LatLng | null>();

  constructor(
    private readonly db: Pick<ImporterDb, 'venueLookup' | 'placeVenue'>,
    opts: { dryRun?: boolean; matcher?: OsmMatcher | null; log?: (line: string) => void } = {},
  ) {
    this.dryRun = opts.dryRun ?? false;
    this.matcher = opts.matcher ?? null;
    this.log = opts.log ?? (() => undefined);
  }

  async locate(venue: string | null, street: string | null): Promise<LatLng | null> {
    const v = venueKey(venue, street);
    if (!v) return null;
    const hit = await this.db.venueLookup(v.key, v.label, !this.dryRun);
    if (hit.lat != null && hit.lng != null) {
      return withinChisinau(hit.lat, hit.lng) ? { lat: hit.lat, lng: hit.lng } : null;
    }
    return this.fromOsm(v.key, v.label, usable(venue), usable(street));
  }

  private async fromOsm(key: string, label: string, venue: string | null, street: string | null): Promise<LatLng | null> {
    if (!this.matcher) return null;
    if (this.tried.has(key)) return this.tried.get(key)!;
    const m = this.matcher.match(venue, street);
    let point: LatLng | null = null;
    if (m && withinChisinau(m.lat, m.lng)) {
      point = { lat: m.lat, lng: m.lng };
      if (this.dryRun) {
        this.log(`would place "${label}" at ${m.lat},${m.lng} (OpenStreetMap ${m.how.slice(4)}: ${m.matched})`);
      } else if (await this.db.placeVenue(key, m.lat, m.lng, m.how)) {
        this.log(`placed "${label}" at ${m.lat},${m.lng} (OpenStreetMap ${m.how.slice(4)}: ${m.matched})`);
      }
    }
    this.tried.set(key, point);
    return point;
  }
}
