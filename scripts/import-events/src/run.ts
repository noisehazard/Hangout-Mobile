import {
  afishaCategory,
  afishaId,
  inChisinauLocality,
  isOnline,
  namesOtherTown,
  parseAfishaEvent,
  parseSitemap,
  stripTrailingDate,
  venueName,
} from './afisha.js';
import type { ImportEventInput, ImporterDb, ImportSource, ListEventInput } from './db.js';
import type { LatLng } from './geo.js';
import { distanceKm, withinChisinau } from './geo.js';
import type { Fetcher } from './http.js';
import { parseIcs } from './ics.js';
import { cleanTitle, excerpt, normaliseKey } from './text.js';
import {
  festCategory,
  festLinks,
  iticketLinks,
  ITICKET_LIST_PATHS,
  MAX_DURATION_MS,
  MAX_TICKET_PAGES,
  sameShow,
  ticketId,
} from './tickets.js';
import { venueKey } from './venues.js';
import { vibeFor } from './vibe.js';

export const WINDOW_DAYS = 14;
export const MAX_AFISHA_PAGES = 300;
const DEFAULT_DURATION_MS = 2 * 60 * 60 * 1000;

export interface SourceSummary {
  seen: number;
  created: number;
  updated: number;
  unchanged: number;
  pending: number;
  skipped: number;
  removed: number;
  /** Events in the window skipped because their venue has no coordinates yet. */
  unplaced: number;
  /** Events kept as listings for the website's list (afisha), placed or not. */
  listed: number;
  failed: boolean;
}

export interface RunSummary {
  perSource: Record<string, SourceSummary>;
}

export interface RunDeps {
  db: ImporterDb;
  fetcher: Fetcher;
  venues: { locate(venue: string | null, street: string | null): Promise<LatLng | null> };
  now: Date;
  dryRun: boolean;
  log: (line: string) => void;
}

type Candidate = Omit<ImportEventInput, 'sourceId'>;
type Listing = Omit<ListEventInput, 'sourceId'>;

/** A source end that isn't after the start counts as missing (the DB then uses start + 2 h). */
function validEnd(start: Date, end: Date | null): Date | null {
  return end && end.getTime() > start.getTime() ? end : null;
}

/** Starts within the next 14 days and hasn't ended — the same rule import_event applies. */
function inWindow(now: Date, start: Date, end: Date | null): boolean {
  const ends = (end ?? new Date(start.getTime() + DEFAULT_DURATION_MS)).getTime();
  return start.getTime() <= now.getTime() + WINDOW_DAYS * 86_400_000 && ends > now.getTime();
}

function emptySummary(): SourceSummary {
  return { seen: 0, created: 0, updated: 0, unchanged: 0, pending: 0, skipped: 0, removed: 0, unplaced: 0, listed: 0, failed: false };
}

interface Collected {
  /** Ids the feed still lists, minus the ones parsed and ruled out (cancelled, out of window, out of area). */
  seen: string[];
  /** How many distinct ids the feed listed, before anything was ruled out. */
  feedSize: number;
  /** Event pages fetched (afisha); 0 for a single-file feed. */
  pagesFetched: number;
  candidates: Candidate[];
  /** Everything in the window to show in the list, whether or not it could be placed. */
  listings: Listing[];
  /** Venues (label by key) that kept an event off the map because they have no coordinates. */
  unplaced: Map<string, { label: string | null; events: number }>;
  /** Some list pages couldn't be read, so `seen` may be incomplete: import, but remove nothing. */
  partial?: boolean;
}

async function collectLuma(source: ImportSource, deps: RunDeps): Promise<Collected | null> {
  const text = await deps.fetcher.get(source.url);
  if (text === null) return null;
  const theme = vibeFor({ kind: 'luma_ics', default_theme: source.default_theme }, null);
  const seen = new Set<string>();
  const ruledOut = new Set<string>();
  const candidates: Candidate[] = [];
  for (const ev of parseIcs(text)) {
    seen.add(ev.uid);
    const end = validEnd(ev.start, ev.end);
    if (ev.cancelled) {
      ruledOut.add(ev.uid);
      continue;
    }
    if (!inWindow(deps.now, ev.start, end)) {
      ruledOut.add(ev.uid);
      continue;
    }
    if (ev.lat == null || ev.lng == null) {
      deps.log(`[${source.id}] ${ev.uid}: no GEO, not imported`);
      continue;
    }
    if (!withinChisinau(ev.lat, ev.lng)) {
      ruledOut.add(ev.uid);
      continue;
    }
    if (!ev.url?.startsWith('https://')) {
      deps.log(`[${source.id}] ${ev.uid}: no https link, not imported`);
      continue;
    }
    candidates.push({
      externalId: ev.uid,
      title: cleanTitle(ev.summary),
      organiser: source.organiser,
      url: ev.url,
      theme,
      lat: ev.lat,
      lng: ev.lng,
      locationName: ev.location?.split(',')[0].trim() || null,
      startsAt: ev.start,
      endsAt: end,
      // Luma's feed DESCRIPTION is only "Address: … Hosted by …", nothing worth showing.
      summary: null,
      imageUrl: null,
    });
  }
  return {
    seen: [...seen].filter((id) => !ruledOut.has(id)),
    feedSize: seen.size,
    pagesFetched: 0,
    candidates,
    listings: [],
    unplaced: new Map(),
  };
}

async function collectAfisha(source: ImportSource, deps: RunDeps): Promise<Collected | null> {
  const xml = await deps.fetcher.get(source.url);
  if (xml === null) return null;
  const pages = new Map<string, string>(); // id -> first URL listed for it
  for (const loc of parseSitemap(xml)) {
    const id = afishaId(loc);
    if (id && !pages.has(id)) pages.set(id, loc);
  }
  const ruledOut = new Set<string>();
  const candidates: Candidate[] = [];
  const byShow = new Set<string>();
  const unplaced = new Map<string, { label: string | null; events: number }>();
  const listings: Listing[] = [];
  let tried = 0;
  let pagesFetched = 0;
  for (const [id, pageUrl] of pages) {
    if (tried >= MAX_AFISHA_PAGES) break;
    tried++;
    let html: string | null;
    try {
      html = await deps.fetcher.get(pageUrl);
    } catch (err) {
      deps.log(`[${source.id}] ${id}: page fetch failed (${(err as Error).message})`);
      continue;
    }
    if (html === null) continue;
    pagesFetched++;
    const ev = parseAfishaEvent(html);
    if (!ev) {
      deps.log(`[${source.id}] ${id}: no event data on the page`);
      continue;
    }
    const end = validEnd(ev.start, ev.end);
    if (ev.cancelled || !inWindow(deps.now, ev.start, end)) {
      ruledOut.add(id);
      continue;
    }
    // RO and RU listings of one show share a start and a venue.
    const showKey = `${ev.start.toISOString()}|${normaliseKey(ev.venue ?? ev.street ?? '')}`;
    if (byShow.has(showKey)) {
      deps.log(`[${source.id}] ${id}: same show as an earlier listing, not imported again`);
      continue;
    }
    byShow.add(showKey);
    const url = ev.url?.startsWith('https://') ? ev.url : pageUrl;
    const title = cleanTitle(stripTrailingDate(ev.name));
    const theme = vibeFor({ kind: 'afisha', default_theme: source.default_theme }, afishaCategory(pageUrl));
    // Another town or online: neither listed nor placed, and out of seen so an earlier copy goes.
    const otherTown = inChisinauLocality(ev.locality) ? namesOtherTown(ev.name, ev.venue, ev.street) : ev.locality;
    if (otherTown || isOnline(ev.venue, ev.street)) {
      deps.log(`[${source.id}] ${id}: ${otherTown ? `in ${otherTown}` : 'online'}, not listed`);
      ruledOut.add(id);
      continue;
    }
    listings.push({
      externalId: id,
      title,
      url,
      theme,
      locationName: venueName(ev.venue),
      startsAt: ev.start,
      endsAt: end,
    });
    const point = await deps.venues.locate(ev.venue, ev.street);
    if (!point) {
      const v = venueKey(ev.venue, ev.street);
      const k = v?.key ?? '';
      const entry = unplaced.get(k) ?? { label: v?.label ?? null, events: 0 };
      entry.events++;
      unplaced.set(k, entry);
      continue;
    }
    candidates.push({
      externalId: id,
      title,
      organiser: ev.organiser,
      url,
      theme,
      lat: point.lat,
      lng: point.lng,
      locationName: ev.venue,
      startsAt: ev.start,
      endsAt: end,
      summary: excerpt(ev.description),
      imageUrl: ev.image,
    });
  }
  return {
    seen: [...pages.keys()].filter((id) => !ruledOut.has(id)),
    feedSize: pages.size,
    pagesFetched,
    candidates,
    listings,
    unplaced,
  };
}

/** A site's end more than 12 hours after the start (a day, a month) is a placeholder: unknown. */
function plausibleEnd(start: Date, end: Date | null): Date | null {
  const e = validEnd(start, end);
  return e && e.getTime() - start.getTime() <= MAX_DURATION_MS ? e : null;
}

/**
 * fest.md gives permanent exhibitions and open-ended courses the moment the page was loaded as
 * their start, seconds and all. A start with seconds that falls inside this run (from its start to
 * an hour after, longer than any run) is that placeholder, not a date anyone chose.
 */
function isFetchTimePlaceholder(runStart: Date, start: Date): boolean {
  const offset = start.getTime() - runStart.getTime();
  return start.getUTCSeconds() !== 0 && offset >= -60_000 && offset <= 60 * 60_000;
}

/**
 * iticket.md and fest.md: read the list pages, then each event page's schema.org event. The site's
 * own venue point is used when it lies within 25 km of Chișinău, unless the venue book (Daniel's
 * set_venue or the OpenStreetMap matcher) places the venue more than 1 km away, in which case the
 * book wins. With neither, the event waits like an unplaced afisha one (no list for these sites).
 */
async function collectTickets(source: ImportSource, kind: 'iticket' | 'fest', deps: RunDeps): Promise<Collected | null> {
  const listUrls =
    kind === 'iticket' ? ITICKET_LIST_PATHS.map((p) => `${source.url.replace(/\/$/, '')}/${p}`) : [source.url];
  const pages = new Map<string, { url: string; category: string | null }>();
  let listsRead = 0;
  let partial = false;
  for (const listUrl of listUrls) {
    let html: string | null;
    try {
      html = await deps.fetcher.get(listUrl);
    } catch (err) {
      deps.log(`[${source.id}] list ${listUrl} failed (${(err as Error).message}); nothing will be removed this run`);
      partial = true;
      continue;
    }
    if (html === null) {
      partial = true;
      continue;
    }
    listsRead++;
    const category = kind === 'iticket' ? listUrl.split('/').pop()! : null;
    for (const url of kind === 'iticket' ? iticketLinks(html) : festLinks(html)) {
      const id = ticketId(kind, url);
      if (id && !pages.has(id)) pages.set(id, { url, category: kind === 'fest' ? festCategory(url) : category });
    }
  }
  if (listsRead === 0) return null;

  const ruledOut = new Set<string>();
  const candidates: Candidate[] = [];
  const unplaced = new Map<string, { label: string | null; events: number }>();
  let tried = 0;
  let pagesFetched = 0;
  for (const [id, { url: pageUrl, category }] of pages) {
    if (tried >= MAX_TICKET_PAGES) break;
    tried++;
    let html: string | null;
    try {
      html = await deps.fetcher.get(pageUrl);
    } catch (err) {
      deps.log(`[${source.id}] ${id}: page fetch failed (${(err as Error).message})`);
      continue;
    }
    if (html === null) continue;
    pagesFetched++;
    const ev = parseAfishaEvent(html);
    if (!ev) {
      deps.log(`[${source.id}] ${id}: no event data on the page`);
      continue;
    }
    if (isFetchTimePlaceholder(deps.now, ev.start)) {
      deps.log(`[${source.id}] ${id}: the page gives the time it was loaded as the start (no real date), not imported`);
      ruledOut.add(id);
      continue;
    }
    const end = plausibleEnd(ev.start, ev.end);
    if (ev.cancelled || !inWindow(deps.now, ev.start, end)) {
      ruledOut.add(id);
      continue;
    }
    const otherTown = inChisinauLocality(ev.locality) ? namesOtherTown(ev.name, ev.venue, ev.street) : ev.locality;
    if (otherTown || isOnline(ev.venue, ev.street)) {
      deps.log(`[${source.id}] ${id}: ${otherTown ? `in ${otherTown}` : 'online'}, not imported`);
      ruledOut.add(id);
      continue;
    }
    const site = ev.lat != null && ev.lng != null && withinChisinau(ev.lat, ev.lng) ? { lat: ev.lat, lng: ev.lng } : null;
    const book = await deps.venues.locate(ev.venue, ev.street);
    let point = site ?? book;
    if (site && book) {
      const km = distanceKm(site, book);
      if (km > 1) {
        deps.log(`[${source.id}] ${id}: the site's point is ${km.toFixed(1)} km from the venue book's for "${ev.venue}"; using the venue book`);
        point = book;
      }
    }
    if (!point) {
      const v = venueKey(ev.venue, ev.street);
      const k = v?.key ?? '';
      const entry = unplaced.get(k) ?? { label: v?.label ?? null, events: 0 };
      entry.events++;
      unplaced.set(k, entry);
      continue;
    }
    candidates.push({
      externalId: id,
      title: cleanTitle(stripTrailingDate(ev.name)),
      organiser: null,
      url: ev.url?.startsWith('https://') ? ev.url : pageUrl,
      theme: vibeFor({ kind, default_theme: source.default_theme }, category, ev.type),
      lat: point.lat,
      lng: point.lng,
      locationName: venueName(ev.venue),
      startsAt: ev.start,
      endsAt: end,
      summary: excerpt(ev.description),
      imageUrl: ev.image,
    });
  }
  return {
    seen: [...pages.keys()].filter((id) => !ruledOut.has(id)),
    feedSize: pages.size,
    pagesFetched,
    candidates,
    listings: [],
    unplaced,
    partial,
  };
}

type Collection = { collected: Collected } | { failed: true };

async function collectSource(source: ImportSource, deps: RunDeps): Promise<Collection> {
  let collected: Collected | null;
  try {
    if (source.kind === 'luma_ics') collected = await collectLuma(source, deps);
    else if (source.kind === 'afisha') collected = await collectAfisha(source, deps);
    else if (source.kind === 'iticket' || source.kind === 'fest') collected = await collectTickets(source, source.kind, deps);
    else throw new Error(`unknown source kind "${source.kind}"`);
  } catch (err) {
    deps.log(`[${source.id}] failed: ${(err as Error).message}`);
    return { failed: true };
  }
  if (collected === null) {
    deps.log(`[${source.id}] failed: the list URL is disallowed by robots.txt`);
    return { failed: true };
  }
  return { collected };
}

/**
 * One hangout per show: a candidate that is the same show as one an earlier source (in the order
 * PREFERENCE: Luma, afisha, iticket, fest.md) already offers is dropped, and its
 * id leaves `seen`, so a copy imported on an earlier day is removed.
 */
function mergeAcrossSources(results: { source: ImportSource; c: Collection }[], log: (line: string) => void): void {
  const kept: { sourceId: string; c: Candidate }[] = [];
  for (const { source, c } of results) {
    if (!('collected' in c)) continue;
    const mine: Candidate[] = [];
    const dropped = new Set<string>();
    for (const cand of c.collected.candidates) {
      const twin = kept.find((k) => sameShow(k.c, cand));
      if (twin) {
        log(`[${source.id}] ${cand.externalId}: same show as ${twin.sourceId}'s "${twin.c.title}", not imported`);
        dropped.add(cand.externalId);
        // The kept copy borrows what it lacks (Luma has no picture; some pages no description).
        twin.c.summary ??= cand.summary;
        twin.c.imageUrl ??= cand.imageUrl;
      } else {
        mine.push(cand);
      }
    }
    c.collected.candidates = mine;
    c.collected.seen = c.collected.seen.filter((id) => !dropped.has(id));
    for (const cand of mine) kept.push({ sourceId: source.id, c: cand });
  }
}

async function runSource(source: ImportSource, collection: Collection, deps: RunDeps): Promise<SourceSummary> {
  const s = emptySummary();
  if (!('collected' in collection)) return { ...s, failed: true };
  const { collected } = collection;

  s.seen = collected.seen.length;
  for (const [key, u] of collected.unplaced) {
    s.unplaced += u.events;
    deps.log(
      key
        ? `[${source.id}] needs coordinates: "${u.label}" (key "${key}", ${u.events} event${u.events === 1 ? '' : 's'})`
        : `[${source.id}] ${u.events} event${u.events === 1 ? '' : 's'} with no venue or street, not placed`,
    );
  }
  let accepted = 0;
  for (const c of collected.candidates) {
    const place = c.locationName ?? `${c.lat.toFixed(5)},${c.lng.toFixed(5)}`;
    if (deps.dryRun) {
      deps.log(`would import: ${c.startsAt.toISOString()} ${c.title} @ ${place}`);
      continue;
    }
    try {
      const status = await deps.db.importEvent({ sourceId: source.id, ...c });
      accepted++;
      if (status === 'created' || status === 'updated' || status === 'unchanged' || status === 'pending' || status === 'skipped') {
        s[status]++;
      } else {
        s.skipped++;
      }
      deps.log(`[${source.id}] ${status}: ${c.startsAt.toISOString()} ${c.title} @ ${place}`);
    } catch (err) {
      s.skipped++;
      deps.log(`[${source.id}] ${c.externalId} rejected by the database: ${(err as Error).message}`);
    }
  }

  for (const l of collected.listings) {
    if (deps.dryRun) {
      deps.log(`would list: ${l.startsAt.toISOString()} ${l.title} @ ${l.locationName ?? '?'}`);
      continue;
    }
    try {
      if ((await deps.db.listEvent({ sourceId: source.id, ...l })) === 'listed') s.listed++;
    } catch (err) {
      deps.log(`[${source.id}] ${l.externalId} listing rejected by the database: ${(err as Error).message}`);
    }
  }

  if (collected.pagesFetched > 0 && collected.listings.length === 0 && (collected.candidates.length === 0 || (!deps.dryRun && accepted === 0))) {
    deps.log(
      `[${source.id}] warning: fetched ${collected.pagesFetched} event pages but ` +
        (collected.candidates.length === 0 ? 'placed none' : 'the database took none'),
    );
  }

  // Whenever the list was read: the DB function does nothing for an empty feed, and
  // otherwise removes what is no longer listed, even when seen is empty.
  if (collected.partial) {
    deps.log(`[${source.id}] some list pages failed: nothing removed this run`);
  } else if (!deps.dryRun) {
    try {
      s.removed = await deps.db.finishRun(source.id, collected.seen, collected.feedSize);
    } catch (err) {
      deps.log(`[${source.id}] finish failed: ${(err as Error).message}`);
      s.failed = true;
    }
  }
  return s;
}

/** Any failed source (broken feed, robots block) turns the run red; a quiet day stays green. */
export function exitCodeFor(summary: RunSummary): number {
  return Object.values(summary.perSource).some((r) => r.failed) ? 1 : 0;
}

/** Which copy of a show wins when sites overlap: organisers' calendars, then afisha, iticket, fest.md. */
const PREFERENCE = ['luma_ics', 'afisha', 'iticket', 'fest'];

function preferred(sources: ImportSource[]): ImportSource[] {
  const rank = (k: string) => (PREFERENCE.includes(k) ? PREFERENCE.indexOf(k) : PREFERENCE.length);
  return [...sources].sort((a, b) => rank(a.kind) - rank(b.kind));
}

export async function runImport(deps: RunDeps): Promise<RunSummary> {
  const perSource: Record<string, SourceSummary> = {};
  const results: { source: ImportSource; c: Collection }[] = [];
  for (const source of preferred(await deps.db.sources())) {
    deps.log(`[${source.id}] ${source.kind} ${source.url}`);
    results.push({ source, c: await collectSource(source, deps) });
  }
  mergeAcrossSources(results, deps.log);
  for (const { source, c } of results) perSource[source.id] = await runSource(source, c, deps);
  return { perSource };
}
