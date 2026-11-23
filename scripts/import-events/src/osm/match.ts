import { distanceKm, type LatLng } from '../geo.js';
import type { OsmPlace } from './index-build.js';

/**
 * Finds a venue in the OpenStreetMap index: first by name, then by street address. Every rule
 * leans towards no answer rather than a wrong one: a venue the index can't place unambiguously
 * stays in the owner's list, as before.
 */

export type MatchHow = 'osm:name' | 'osm:address';

export interface Match extends LatLng {
  how: MatchHow;
  /** The OSM name or address that matched, for the log. */
  matched: string;
}

/** Candidates further apart than this mean two different places: no answer. */
const MAX_SPREAD_KM = 0.4;

function words(s: string): string[] {
  return s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}/]+/gu, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
}

/** Words that say what kind of place it is, not which one. */
const NAME_FILLER = new Set([
  'teatrul', 'teatru', 'teatr', 'theatre', 'theater', 'театр', 'national', 'nationala', 'national', 'национальный',
  'de', 'si', 'al', 'a', 'cu', 'и', 'им', 'имени', 'the', 'and', 'of', 'rm', 'stat', 'state', 'club', 'clubul',
  'sala', 'centrul', 'centru', 'center', 'centre', 'comercial', 'night', 'bar',
]);

export function nameWords(name: string): Set<string> {
  return new Set(words(name).filter((w) => w.length > 1 && !NAME_FILLER.has(w)));
}

/** Street-type words, in Romanian and abbreviated: dropped on both sides before comparing. */
const STREET_TYPES = new Set([
  'strada', 'str', 'stradela', 'str-la', 'bulevardul', 'bulevard', 'bd', 'bul', 'b-dul', 'soseaua', 'sos', 'piata',
  'pta', 'mun', 'or', 'chisinau', 'md',
]);
const HOUSE_NUMBER = /^\d+[a-z]?(\/\d+[a-z]?)?$/;

/** "str. Alexei Mateevici 109/1" → { words: [alexei, mateevici], number: "109/1" }. */
export function parseStreet(street: string): { words: Set<string>; number: string } | null {
  const w = words(street);
  const last = w.at(-1);
  if (!last || !HOUSE_NUMBER.test(last)) return null;
  const rest = w.slice(0, -1).filter((x) => !STREET_TYPES.has(x) && x.length > 1);
  return rest.length ? { words: new Set(rest), number: last } : null;
}

function isChisinau(city: string | null): boolean {
  return city === null || words(city).includes('chisinau');
}

/** The midpoint of the candidates, or null when they are more than MAX_SPREAD_KM apart. */
function settle(points: LatLng[]): LatLng | null {
  if (points.length === 0) return null;
  for (const a of points) for (const b of points) if (distanceKm(a, b) > MAX_SPREAD_KM) return null;
  const lat = points.reduce((s, p) => s + p.lat, 0) / points.length;
  const lng = points.reduce((s, p) => s + p.lng, 0) / points.length;
  return { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6 };
}

/**
 * How well a place's name fits a venue's, by their distinctive words:
 *  3  the venue's words are all in the place's name, sharing two or more, or the same single word
 *     ("Teatrul Dramatic Rus „A. P. Cehov”" in "Teatrul Dramatic Rus de Stat „Anton Cehov”";
 *     "Club Skal" / "Skal");
 *  2  the place's words are all in the venue's, sharing two or more ("Arena Chișinău - sala mică" /
 *     "Chișinău Arena");
 *  1  the venue is one word of five letters or more and the place's name has it ("Artico" /
 *     "Centrul Republican pentru Copii și Tineret „Artico”");
 *  0  no fit.
 */
export function nameFit(venue: Set<string>, place: Set<string>): number {
  if (venue.size === 0 || place.size === 0) return 0;
  let shared = 0;
  for (const w of venue) if (place.has(w)) shared++;
  if (shared === venue.size && (shared >= 2 || shared === place.size)) return 3;
  if (shared === place.size && shared >= 2) return 2;
  if (venue.size === 1 && shared === 1 && [...venue][0].length >= 5) return 1;
  return 0;
}

interface Indexed {
  place: OsmPlace;
  names: { name: string; words: Set<string> }[];
  streetWords: string[] | null;
  number: string | null;
}

/** The index with every name and street broken into words once, for many lookups. */
export class OsmMatcher {
  private readonly items: Indexed[];

  constructor(places: OsmPlace[]) {
    this.items = places.map((place) => ({
      place,
      names: place.names.map((name) => ({ name, words: nameWords(name) })),
      streetWords:
        place.street && place.housenumber && isChisinau(place.city)
          ? words(place.street).filter((x) => !STREET_TYPES.has(x) && x.length > 1)
          : null,
      number: place.housenumber ? words(place.housenumber).join('') : null,
    }));
  }

  /**
   * The best-fitting tier of places decides: their midpoint, or nothing when they are spread
   * out (two different places of that name). A weaker tier is never used to break that tie.
   */
  byName(venue: string): Match | null {
    const want = nameWords(venue);
    if (want.size === 0) return null;
    let best = 0;
    let hits: { place: OsmPlace; name: string }[] = [];
    for (const item of this.items) {
      let fit = 0;
      let name = '';
      for (const n of item.names) {
        const f = nameFit(want, n.words);
        if (f > fit) [fit, name] = [f, n.name];
      }
      if (fit === 0 || fit < best) continue;
      if (fit > best) [best, hits] = [fit, []];
      hits.push({ place: item.place, name });
    }
    const at = settle(hits.map((h) => h.place));
    return at && { ...at, how: 'osm:name', matched: hits[0].name };
  }

  byAddress(street: string): Match | null {
    const want = parseStreet(street);
    if (!want) return null;
    const hits = this.items.filter(
      (i) => i.streetWords && i.streetWords.length > 0 && i.number === want.number && i.streetWords.every((x) => want.words.has(x)),
    );
    const at = settle(hits.map((h) => h.place));
    const first = hits[0]?.place;
    return at && first ? { ...at, how: 'osm:address', matched: `${first.street} ${first.housenumber}` } : null;
  }

  /** By name first (the venue itself), then by address (the building). */
  match(venue: string | null, street: string | null): Match | null {
    return (venue ? this.byName(venue) : null) ?? (street ? this.byAddress(street) : null);
  }
}
