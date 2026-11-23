import type { ImportEventInput, ImporterDb, ImportSource, ListEventInput, VenueHit } from '../src/db.js';
import type { Fetcher } from '../src/http.js';

/** A clock that only moves when something sleeps. */
export function fakeClock(start = 1_000_000) {
  let t = start;
  const sleeps: number[] = [];
  return {
    now: () => t,
    sleep: async (ms: number) => {
      sleeps.push(ms);
      t += ms;
    },
    sleeps,
  };
}

export type Route = string | number | Error | { redirect: string; status?: number };

/** A fetch that answers from a URL -> body map (a number is an HTTP status, an Error is thrown). */
export function fakeFetch(routes: Record<string, Route>, at?: () => number) {
  const calls: { url: string; userAgent: string | null; at: number }[] = [];
  const impl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    calls.push({ url, userAgent: headers.get('User-Agent'), at: at ? at() : 0 });
    const r = routes[url];
    if (r instanceof Error) throw r;
    if (r === undefined) return new Response('not found', { status: 404 });
    if (typeof r === 'number') return new Response('', { status: r });
    if (typeof r === 'object') return new Response('', { status: r.status ?? 302, headers: { Location: r.redirect } });
    return new Response(r, { status: 200 });
  }) as typeof fetch;
  return { impl, calls };
}

/** A Fetcher answering from a URL -> body map, with no robots.txt or spacing. */
export function mapFetcher(routes: Record<string, string | Error | null>): Fetcher & { urls: string[] } {
  const urls: string[] = [];
  return {
    urls,
    async get(url: string) {
      urls.push(url);
      const r = routes[url];
      if (r instanceof Error) throw r;
      if (r === undefined) throw new Error(`GET ${url} -> HTTP 404`);
      return r;
    },
  };
}

export class FakeDb implements ImporterDb {
  imports: ImportEventInput[] = [];
  listings: ListEventInput[] = [];
  finished: { sourceId: string; seen: string[]; feedSize: number }[] = [];
  lookups: { key: string; label: string; record: boolean }[] = [];
  /** The venue list: key -> label and point (null until the owner fills it in). */
  venues = new Map<string, { label: string; lat: number | null; lng: number | null }>();
  status: (e: ImportEventInput) => string = () => 'created';

  constructor(public list: ImportSource[] = []) {}

  async sources() {
    return this.list;
  }
  async venueLookup(key: string, label: string, record: boolean): Promise<VenueHit> {
    this.lookups.push({ key, label, record });
    const v = this.venues.get(key);
    if (record) this.venues.set(key, { label, lat: v?.lat ?? null, lng: v?.lng ?? null });
    return v ? { lat: v.lat, lng: v.lng } : { lat: null, lng: null };
  }
  async importEvent(e: ImportEventInput) {
    this.imports.push(e);
    return this.status(e);
  }
  placed: { key: string; lat: number; lng: number; how: string }[] = [];
  async placeVenue(key: string, lat: number, lng: number, how: string) {
    this.placed.push({ key, lat, lng, how });
    const v = this.venues.get(key);
    if (!v || v.lat != null) return false;
    this.venues.set(key, { ...v, lat, lng });
    return true;
  }
  async listEvent(e: ListEventInput) {
    this.listings.push(e);
    return 'listed';
  }
  async finishRun(sourceId: string, seen: string[], feedSize: number) {
    this.finished.push({ sourceId, seen, feedSize });
    return 0;
  }
}

export const LUMA: ImportSource = {
  id: 'luma-frc',
  kind: 'luma_ics',
  url: 'https://api.lu.ma/ics/get?entity=calendar&id=cal-x',
  organiser: 'Founders Running Club',
  trusted: true,
  default_theme: 'Sports',
};

export const AFISHA: ImportSource = {
  id: 'afisha',
  kind: 'afisha',
  url: 'https://afisha.md/sitemap-events.xml',
  organiser: null,
  trusted: false,
  default_theme: 'Chill',
};
