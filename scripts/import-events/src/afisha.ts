import { normaliseKey } from './text.js';
import { zonedToUtc } from './tz.js';

export interface AfishaEvent {
  name: string;
  start: Date;
  end: Date | null;
  venue: string | null;
  street: string | null;
  /** addressLocality, when the page gives one (often missing). */
  locality: string | null;
  organiser: string | null;
  url: string | null;
  cancelled: boolean;
}

/** `YYYY-MM-DDTHH:mm[:ss]` with no offset, read as Europe/Chisinau wall-clock time. */
export function chisinauLocalToUtc(local: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(local.trim());
  if (!m) throw new Error(`not a local date-time: ${local}`);
  return zonedToUtc('Europe/Chisinau', +m[1], +m[2], +m[3], +m[4], +m[5], +(m[6] ?? 0));
}

export function parseSitemap(xml: string): string[] {
  return [...xml.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/g)].map((m) => m[1].replace(/&amp;/g, '&'));
}

function segments(url: string): string[] {
  try {
    return new URL(url).pathname.split('/').filter(Boolean);
  } catch {
    return [];
  }
}

/** The numeric path segment (e.g. 100197). */
export function afishaId(url: string): string | null {
  return segments(url).find((s) => /^\d+$/.test(s)) ?? null;
}

/** The path segment just before the numeric id (e.g. concerte). */
export function afishaCategory(url: string): string | null {
  const segs = segments(url);
  const i = segs.findIndex((s) => /^\d+$/.test(s));
  return i > 0 ? segs[i - 1] : null;
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v.trim() ? v.trim() : null;
}

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

function findEvent(node: unknown): Json | null {
  if (Array.isArray(node)) {
    for (const n of node) {
      const f = findEvent(n);
      if (f) return f;
    }
    return null;
  }
  if (node && typeof node === 'object') {
    const o = node as Json;
    const t = o['@type'];
    if (t === 'Event' || (Array.isArray(t) && t.includes('Event'))) return o;
    if (o['@graph']) return findEvent(o['@graph']);
  }
  return null;
}

function parseDate(v: unknown): Date | null {
  const s = str(v);
  if (!s) return null;
  if (/(Z|[+-]\d{2}:?\d{2})$/.test(s)) {
    const d = new Date(s);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  try {
    return chisinauLocalToUtc(s);
  } catch {
    return null;
  }
}

export function parseAfishaEvent(html: string): AfishaEvent | null {
  let ev: Json | null = null;
  for (const m of html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) {
    try {
      ev = findEvent(JSON.parse(m[1]));
    } catch {
      continue;
    }
    if (ev) break;
  }
  if (!ev) return null;
  const name = str(ev.name);
  const start = parseDate(ev.startDate);
  if (!name || !start) return null;

  const loc = Array.isArray(ev.location) ? ev.location[0] : ev.location;
  const org = Array.isArray(ev.organizer) ? ev.organizer[0] : ev.organizer;
  const orgName = str(typeof org === 'string' ? org : org?.name);
  const canonical = /<link[^>]*rel="canonical"[^>]*>/i.exec(html)?.[0];

  return {
    name,
    start,
    end: parseDate(ev.endDate),
    venue: str(loc?.name),
    street: str(loc?.address?.streetAddress),
    locality: str(loc?.address?.addressLocality),
    organiser: orgName && orgName.toLowerCase() !== 'afisha.md' ? orgName : null,
    url: canonical ? (/href="([^"]+)"/i.exec(canonical)?.[1] ?? null) : null,
    cancelled: /EventCancelled|EventPostponed/.test(str(ev.eventStatus) ?? ''),
  };
}

/**
 * True unless the page names a town other than Chișinău. Listings have no point to check the
 * 25 km limit with, so this is the only area check they get; a missing locality counts as
 * Chișinău (afisha.md is a Chișinău listing site and most pages leave it out).
 */
export function inChisinauLocality(locality: string | null): boolean {
  if (!locality) return true;
  const k = normaliseKey(locality);
  return /chisinau|kishinev|кишин[её]в/.test(k);
}

/**
 * A town named in the text as "or. Comrat" / "mun. Bălți" (Romanian for town / municipality)
 * that isn't Chișinău. afisha often leaves addressLocality out, so this is the second check.
 */
export function namesOtherTown(...texts: (string | null)[]): string | null {
  for (const t of texts) {
    if (!t) continue;
    for (const m of t.matchAll(/(?:^|[\s,(])(?:or|mun|orasul|municipiul)\.?\s+([\p{L}-]{3,})/giu)) {
      if (!/chisinau|кишин/.test(normaliseKey(m[1]))) return m[1];
    }
  }
  return null;
}

/** "Hamlet 26.11.2026" → "Hamlet": afisha repeats the date in some titles. */
export function stripTrailingDate(title: string): string {
  const t = title.replace(/\s+\d{1,2}\.\d{1,2}\.(?:\d{4}|\d{2})\s*$/, '').trim();
  return t || title;
}

/** "Offline" / "Online" are afisha's placeholders, not venue names. */
export function venueName(venue: string | null): string | null {
  return venue && !/^(offline|online)$/i.test(venue.trim()) ? venue : null;
}

export function isOnline(venue: string | null, street: string | null): boolean {
  return [venue, street].some((v) => v != null && /^online$/i.test(v.trim()));
}
