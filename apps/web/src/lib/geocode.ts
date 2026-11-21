// Nominatim place search and reverse geocoding, adapted from apps/mobile/src/lib/geocode.ts.
// Nominatim's usage policy allows at most 1 request per second and forbids client-side autocomplete, so every
// call waits for its turn here and callers search only on an explicit submit (Enter or a Search button).
// Browsers cannot set User-Agent, so the page's Referer identifies us.

export type PlaceResult = {
  /** Full display name, e.g. "Chișinău, Municipiul Chișinău, Moldova". */
  name: string;
  /** First part of the name, for the search pill. */
  shortName: string;
  latitude: number;
  longitude: number;
};

type NominatimRow = { display_name: string; lat: string; lon: string };

/** `ok: false` means the search itself failed (network, rate limit, server), not that nothing matched. */
export type PlaceSearchResult = { ok: true; places: PlaceResult[] } | { ok: false };
const MIN_GAP_MS = 1000;
const BASE = 'https://nominatim.openstreetmap.org';

let nextSlot = 0;

/** Resolves when this caller may send its request, keeping calls at least 1 s apart. */
async function takeTurn(): Promise<void> {
  const now = Date.now();
  const at = Math.max(now, nextSlot);
  nextSlot = at + MIN_GAP_MS;
  if (at > now) await new Promise((r) => setTimeout(r, at - now));
}

export function parseSearchResults(data: NominatimRow[]): PlaceResult[] {
  return data.map((d) => ({
    name: d.display_name,
    shortName: d.display_name.split(',')[0].trim(),
    latitude: Number(d.lat),
    longitude: Number(d.lon),
  }));
}

export async function searchPlaces(query: string, signal?: AbortSignal): Promise<PlaceSearchResult> {
  const q = query.trim();
  if (q.length < 3) return { ok: true, places: [] };
  await takeTurn();
  if (signal?.aborted) return { ok: false };
  const url = `${BASE}/search?format=jsonv2&limit=5&q=${encodeURIComponent(q)}`;
  try {
    const res = await fetch(url, { signal, headers: { Accept: 'application/json' } });
    if (!res.ok) return { ok: false };
    return { ok: true, places: parseSearchResults((await res.json()) as NominatimRow[]) };
  } catch {
    return { ok: false };
  }
}

/** `zoom` is Nominatim's detail level: 18 = building (the app's default), 10 = city. */
export async function reverseGeocode(
  latitude: number,
  longitude: number,
  opts: { zoom?: number; signal?: AbortSignal } = {},
): Promise<string | null> {
  const { zoom = 18, signal } = opts;
  await takeTurn();
  if (signal?.aborted) return null;
  const url = `${BASE}/reverse?format=jsonv2&zoom=${zoom}&lat=${latitude}&lon=${longitude}`;
  try {
    const res = await fetch(url, { signal, headers: { Accept: 'application/json' } });
    if (!res.ok) return null;
    const data = (await res.json()) as { display_name?: string };
    return data.display_name ?? null;
  } catch {
    return null;
  }
}
