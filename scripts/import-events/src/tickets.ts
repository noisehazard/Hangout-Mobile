import { distanceKm, type LatLng } from './geo.js';
import { normaliseKey } from './text.js';

/**
 * iticket.md's own list pages for upcoming events (each shows the next ~26). Its "more" button
 * loads the rest by script, so the importer reads the Chișinău page and every category page and
 * takes the union: about 180 distinct events, which covers the 14-day window.
 */
export const ITICKET_LIST_PATHS = [
  'city/chisinau',
  'concert',
  'teatru',
  'festival',
  'divers',
  'training',
  'copii',
  'opera',
  'standup',
  'iticket',
  'all',
] as const;

/** At most this many event pages per ticket site per run (each fetch is spaced 2 s apart). */
export const MAX_TICKET_PAGES = 250;

/** Ticket sites sometimes give an end a day or a month after the start; treat those as unknown. */
export const MAX_DURATION_MS = 12 * 60 * 60 * 1000;

function unique(urls: string[]): string[] {
  return [...new Set(urls)];
}

/** iticket event pages linked from a list page: https://iticket.md/event/<slug>, query and hash dropped. */
export function iticketLinks(html: string): string[] {
  return unique(
    [...html.matchAll(/href="(?:https:\/\/iticket\.md)?\/event\/([A-Za-z0-9-]+)(?:[?#][^"]*)?"/g)].map(
      (m) => `https://iticket.md/event/${m[1]}`,
    ),
  );
}

/** fest.md event pages linked from its events page: /ro/evenimente/<category>/<slug> (not category pages). */
export function festLinks(html: string): string[] {
  return unique(
    [...html.matchAll(/href="(?:https:\/\/www\.fest\.md)?\/ro\/evenimente\/([a-z0-9-]+)\/([a-z0-9-]+)(?:[?#][^"]*)?"/g)].map(
      (m) => `https://www.fest.md/ro/evenimente/${m[1]}/${m[2]}`,
    ),
  );
}

/** The id kept for an event page: iticket's slug, fest.md's "<category>/<slug>". */
export function ticketId(kind: 'iticket' | 'fest', url: string): string | null {
  const m =
    kind === 'iticket'
      ? /^https:\/\/iticket\.md\/event\/([A-Za-z0-9-]+)$/.exec(url)
      : /^https:\/\/www\.fest\.md\/ro\/evenimente\/([a-z0-9-]+\/[a-z0-9-]+)$/.exec(url);
  return m?.[1] ?? null;
}

/** fest.md's category, the path segment after /evenimente/. */
export function festCategory(url: string): string | null {
  return /\/evenimente\/([a-z0-9-]+)\//.exec(url)?.[1] ?? null;
}

function words(title: string): Set<string> {
  return new Set(
    normaliseKey(title)
      .split(' ')
      .filter((w) => w.length >= 3),
  );
}

/** Most of the shorter title's words appear in the other one. */
function similarTitles(a: string, b: string): boolean {
  const wa = words(a);
  const wb = words(b);
  const small = wa.size <= wb.size ? wa : wb;
  const large = small === wa ? wb : wa;
  if (small.size === 0) return false;
  let shared = 0;
  for (const w of small) if (large.has(w)) shared++;
  return shared / small.size >= 0.6;
}

export interface ShowRef extends LatLng {
  title: string;
  startsAt: Date;
}

/**
 * The same show listed on two sites: the same start (within 15 min) in the same building
 * (within 150 m) whatever the titles say (afisha's RU titles never match iticket's RO ones), or a
 * similar title within 30 min and 500 m (sites place a venue a few hundred metres apart).
 */
export function sameShow(a: ShowRef, b: ShowRef): boolean {
  const minutes = Math.abs(a.startsAt.getTime() - b.startsAt.getTime()) / 60_000;
  const metres = distanceKm(a, b) * 1000;
  if (minutes <= 15 && metres <= 150) return true;
  return minutes <= 30 && metres <= 500 && similarTitles(a.title, b.title);
}
