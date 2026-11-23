import { CHISINAU, distanceKm } from '../geo.js';
import { readOsmPbf, type Tags } from './pbf.js';

/**
 * One place from OpenStreetMap near Chișinău that a venue could be: something with a street
 * address, or something with a name that isn't a road, area or boundary.
 */
export interface OsmPlace {
  lat: number;
  lng: number;
  names: string[];
  street: string | null;
  housenumber: string | null;
  city: string | null;
}

export interface OsmIndex {
  /** When the index was built, and from which extract. */
  builtAt: string;
  source: string;
  places: OsmPlace[];
}

/** The same 25 km the importer uses, plus a little for buildings on the edge. */
const RADIUS_KM = 26;
const NAME_KEYS = ['name', 'name:ro', 'name:ru', 'name:en', 'alt_name', 'official_name', 'short_name', 'old_name'];
/** Named things that are never a venue. */
const NOT_A_VENUE = ['highway', 'railway', 'route', 'boundary', 'place', 'natural', 'waterway', 'landuse', 'power', 'public_transport', 'barrier'];

export function placeFromTags(tags: Tags, lat: number, lng: number): OsmPlace | null {
  const street = tags['addr:street'] ?? null;
  const housenumber = tags['addr:housenumber'] ?? null;
  const hasAddress = street !== null && housenumber !== null;
  const names = NOT_A_VENUE.some((k) => k in tags)
    ? []
    : [...new Set(NAME_KEYS.map((k) => tags[k]).filter((v): v is string => !!v))];
  if (!hasAddress && names.length === 0) return null;
  return {
    lat: Math.round(lat * 1e6) / 1e6,
    lng: Math.round(lng * 1e6) / 1e6,
    names,
    street: hasAddress ? street : null,
    housenumber: hasAddress ? housenumber : null,
    city: tags['addr:city'] ?? null,
  };
}

function near(lat: number, lng: number): boolean {
  return distanceKm(CHISINAU, { lat, lng }) <= RADIUS_KM;
}

/**
 * Two passes over the file so memory stays small: the first keeps the ways worth indexing and
 * notes two of their nodes (first and middle: a building's outline is tens of metres across,
 * so their midpoint is inside or beside it); the second reads node coordinates for those, and
 * indexes tagged nodes near Chișinău.
 */
export function buildOsmIndex(pbfPath: string, source: string, now = new Date()): OsmIndex {
  const ways: { place: OsmPlace; a: number; b: number }[] = [];
  const wanted = new Map<number, [number, number] | null>();
  readOsmPbf(pbfPath, {
    onWay: (w) => {
      const place = w.refs.length > 0 ? placeFromTags(w.tags, 0, 0) : null;
      if (!place) return;
      const a = w.refs[0];
      const b = w.refs[Math.floor(w.refs.length / 2)];
      ways.push({ place, a, b });
      wanted.set(a, null);
      wanted.set(b, null);
    },
  });

  const places: OsmPlace[] = [];
  readOsmPbf(pbfPath, {
    onNode: (n) => {
      if (wanted.has(n.id)) wanted.set(n.id, [n.lat, n.lng]);
      if (n.tags && near(n.lat, n.lng)) {
        const p = placeFromTags(n.tags, n.lat, n.lng);
        if (p) places.push(p);
      }
    },
  });

  for (const w of ways) {
    const a = wanted.get(w.a);
    const b = wanted.get(w.b);
    if (!a || !b) continue;
    const lat = (a[0] + b[0]) / 2;
    const lng = (a[1] + b[1]) / 2;
    if (!near(lat, lng)) continue;
    places.push({ ...w.place, lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6 });
  }
  return { builtAt: now.toISOString(), source, places };
}
