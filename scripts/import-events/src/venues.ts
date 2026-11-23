import type { ImporterDb } from './db.js';
import { withinChisinau, type LatLng } from './geo.js';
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
 * Places an event at a venue from the hand-kept list (public.import_venues).
 * No geocoding service: a venue without coordinates is recorded for the owner
 * to fill in (except in a dry run) and the event is not placed.
 */
export class VenueBook {
  private readonly dryRun: boolean;

  constructor(
    private readonly db: Pick<ImporterDb, 'venueLookup'>,
    opts: { dryRun?: boolean } = {},
  ) {
    this.dryRun = opts.dryRun ?? false;
  }

  async locate(venue: string | null, street: string | null): Promise<LatLng | null> {
    const v = venueKey(venue, street);
    if (!v) return null;
    const hit = await this.db.venueLookup(v.key, v.label, !this.dryRun);
    if (hit.lat == null || hit.lng == null || !withinChisinau(hit.lat, hit.lng)) return null;
    return { lat: hit.lat, lng: hit.lng };
  }
}
