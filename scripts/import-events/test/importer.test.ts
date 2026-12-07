import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  afishaCategory,
  afishaId,
  chisinauLocalToUtc,
  inChisinauLocality,
  isOnline,
  namesOtherTown,
  parseAfishaEvent,
  parseSitemap,
  stripTrailingDate,
  venueName,
} from '../src/afisha.js';
import { CHISINAU, distanceKm, withinChisinau } from '../src/geo.js';
import { parseIcs } from '../src/ics.js';
import { isAllowed } from '../src/robots.js';
import { cleanTitle, decodeEntities, excerpt, EXCERPT_CHARS, normaliseKey } from '../src/text.js';
import { vibeFor } from '../src/vibe.js';

const fx = (n: string) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), 'utf8');

describe('parseIcs', () => {
  const events = parseIcs(fx('luma-frc.ics'));
  it('parses three events and the Chisinau one', () => {
    expect(events).toHaveLength(3);
    const c = events.find((e) => e.summary === 'Founders Running Club :: Chisinau')!;
    expect(c.start.toISOString()).toBe('2026-11-28T07:30:00.000Z');
    expect(c.end?.toISOString()).toBe('2026-11-28T09:00:00.000Z');
    expect(c.lat).toBeCloseTo(47.0166784, 6);
    expect(c.lng).toBeCloseTo(28.8195614, 6);
    expect(c.url).toBe('https://luma.com/frcchisinau');
    expect(c.location).toBe('Green Theater, Strada Timiş, Chișinău, Moldova');
    expect(c.cancelled).toBe(false);
  });
  it('rejoins folded lines', () => {
    expect(events[0].url).toBe('https://luma.com/9b8gflk8');
  });
  it('keeps only the Chisinau event within 25 km', () => {
    const kept = events.filter((e) => e.lat != null && e.lng != null && withinChisinau(e.lat, e.lng));
    expect(kept.map((e) => e.summary)).toEqual(['Founders Running Club :: Chisinau']);
  });
  it('handles TZID, VALUE=DATE, escapes, URL and CANCELLED', () => {
    const ics = [
      'BEGIN:VEVENT',
      'UID:a',
      'SUMMARY:Hi\\, there\\; \\\\ ok',
      'DTSTART;TZID=Europe/Chisinau:20260705T093000',
      'URL:https://example.com/x',
      'STATUS:CANCELLED',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:b',
      'SUMMARY:All day',
      'DTSTART;VALUE=DATE:20261210',
      'END:VEVENT',
    ].join('\r\n');
    const [a, b] = parseIcs(ics);
    expect(a.start.toISOString()).toBe('2026-07-05T06:30:00.000Z');
    expect(a.summary).toBe('Hi, there; \\ ok');
    expect(a.url).toBe('https://example.com/x');
    expect(a.cancelled).toBe(true);
    expect(a.lat).toBeNull();
    expect(a.end).toBeNull();
    expect(b.start.toISOString()).toBe('2026-12-09T22:00:00.000Z');
  });
});

describe('afisha', () => {
  it('parses the event page', () => {
    const e = parseAfishaEvent(fx('afisha-event.html'))!;
    expect(e.name).toBe('Spirit of Smokie');
    expect(e.start.toISOString()).toBe('2026-12-16T17:00:00.000Z');
    expect(e.street).toBe('bd. Ştefan cel Mare şi Sfânt 152');
    expect(e.venue).toBe('Teatrul Naţional de Operă şi Balet Maria Bieşu RM');
    expect(e.organiser).toBeNull();
    expect(e.url).toBe('https://afisha.md/ro/events/afisha-recomanda/100197/spirit-of-smokie');
    expect(e.cancelled).toBe(false);
    expect(e.locality).toBeNull();
    expect(e.description).toMatch(/^Pe 16 decembrie 2026, la ora 19:00/);
    expect(e.image).toBe('https://i.simpalsmedia.com/afisha.md/cover/775x390/285ee0f9416172b031409547efe5f354.webp');
  });
  it('prefers og:image and resolves a relative image against the page', () => {
    const page = (extra: string, image: unknown) =>
      `<html><head>${extra}<link rel="canonical" href="https://www.fest.md/ro/evenimente/x/y">` +
      `<script type="application/ld+json">${JSON.stringify({
        '@type': 'Event', name: 'X', startDate: '2026-12-09T19:00', image,
      })}</script></head></html>`;
    expect(parseAfishaEvent(page('<meta property="og:image" content="https://www.fest.md/large.jpeg">', ['/thumb.jpeg']))!.image)
      .toBe('https://www.fest.md/large.jpeg');
    expect(parseAfishaEvent(page('', ['/files/thumb.jpeg']))!.image).toBe('https://www.fest.md/files/thumb.jpeg');
    expect(parseAfishaEvent(page('', 'http://insecure.example/a.jpg'))!.image).toBeNull();
    expect(parseAfishaEvent(page('', { url: 'https://cdn.example/a.jpg' }))!.image).toBe('https://cdn.example/a.jpg');
    expect(parseAfishaEvent(page('', undefined))!.image).toBeNull();
  });
  it('inChisinauLocality: missing or any spelling of Chișinău → true; another town → false', () => {
    for (const l of [null, 'Chișinău', 'Chisinau', 'mun. Chişinău', 'Кишинёв', 'Кишинев', 'Kishinev']) {
      expect(inChisinauLocality(l)).toBe(true);
    }
    for (const l of ['Bălți', 'Orhei', 'Ialoveni', 'Тирасполь']) expect(inChisinauLocality(l)).toBe(false);
  });
  it('namesOtherTown: "or. Comrat" in a title → Comrat; Chișinău or no town → null', () => {
    expect(namesOtherTown('Circus WOW. Program nou „Fermă fără reguli” or. Comrat', 'Сomrat', null)).toBe('Comrat');
    expect(namesOtherTown(null, 'Casa de Cultură', 'mun. Bălți, str. Independenței 1')).toBe('Bălți');
    expect(namesOtherTown('Concert', 'Sala cu Orgă', 'mun. Chișinău, bd. Ștefan cel Mare 81')).toBeNull();
    expect(namesOtherTown('Hamlet', 'Teatrul Satiricus', 'str. Mihai Eminescu 55')).toBeNull();
    expect(namesOtherTown('Moralitate', null, null)).toBeNull();
  });
  it('stripTrailingDate, venueName, isOnline', () => {
    expect(stripTrailingDate('Cui i-e frică de Virginia Woolf 26.11.2026')).toBe('Cui i-e frică de Virginia Woolf');
    expect(stripTrailingDate('Parfumierul 03.12.26')).toBe('Parfumierul');
    expect(stripTrailingDate('5 DECEMBRIE — BOXING NIGHT')).toBe('5 DECEMBRIE — BOXING NIGHT');
    expect(stripTrailingDate('12.12.2026')).toBe('12.12.2026');
    expect(venueName('Offline')).toBeNull();
    expect(venueName('Club Skal')).toBe('Club Skal');
    expect(isOnline('Online', null)).toBe(true);
    expect(isOnline('Club', 'Offline')).toBe(false);
  });
  it('returns null without an Event and flags cancelled', () => {
    expect(parseAfishaEvent('<html></html>')).toBeNull();
    const html =
      '<script type="application/ld+json">{"@type":"Event","name":"X","startDate":"2026-12-16T19:00:00","eventStatus":"https://schema.org/EventCancelled","organizer":{"name":"Org"}}</script>';
    const e = parseAfishaEvent(html)!;
    expect(e.cancelled).toBe(true);
    expect(e.organiser).toBe('Org');
  });
  it('converts Chisinau local time with DST', () => {
    expect(chisinauLocalToUtc('2026-07-10T19:00:00').toISOString()).toBe('2026-07-10T16:00:00.000Z');
    expect(chisinauLocalToUtc('2026-12-16T19:00').toISOString()).toBe('2026-12-16T17:00:00.000Z');
  });
  it('parses the sitemap and URLs', () => {
    expect(parseSitemap(fx('afisha-sitemap.xml'))).toHaveLength(8);
    expect(afishaId('https://afisha.md/events/concerte/100197/x')).toBe('100197');
    expect(afishaCategory('https://afisha.md/events/concerte/100197/x')).toBe('concerte');
    expect(afishaCategory('https://afisha.md/ro/events/afisha-recomanda/100197/x')).toBe('afisha-recomanda');
    expect(afishaId('https://afisha.md/events')).toBeNull();
  });
});

describe('vibeFor', () => {
  const af = { kind: 'afisha' as const, default_theme: 'Chill' };
  it('maps categories', () => {
    expect(vibeFor(af, 'concerte')).toBe('Music');
    expect(vibeFor(af, 'party')).toBe('Music');
    expect(vibeFor(af, 'sport-events')).toBe('Sports');
    expect(vibeFor(af, 'for-kids')).toBe('Chill');
    expect(vibeFor(af, 'afisha-recomanda')).toBe('Chill');
    expect(vibeFor(af, null)).toBe('Chill');
  });
  it('uses the Luma default theme', () => {
    expect(vibeFor({ kind: 'luma_ics', default_theme: 'Sports' }, null)).toBe('Sports');
    expect(() => vibeFor({ kind: 'luma_ics', default_theme: 'Nope' }, null)).toThrow();
  });
});

describe('geo', () => {
  it('distance and radius', () => {
    expect(distanceKm(CHISINAU, CHISINAU)).toBe(0);
    expect(withinChisinau(47.0166784, 28.8195614)).toBe(true);
    expect(withinChisinau(50.459055, 30.525997)).toBe(false);
    expect(withinChisinau(47.2305, 28.8638)).toBe(true);
    expect(withinChisinau(47.2505, 28.8638)).toBe(false);
  });
});

describe('isAllowed', () => {
  const robots =
    'User-agent: Googlebot\nDisallow: /\n\nUser-agent: *\nDisallow: /ro/search\nDisallow: /events\nAllow: /events\nAllow: /ro/search/ok\n';
  it('applies longest match, Allow wins ties, ignores other agents', () => {
    expect(isAllowed(robots, '/ro/search?q=x')).toBe(false);
    expect(isAllowed(robots, '/ro/search/ok')).toBe(true);
    expect(isAllowed(robots, '/events/concerte/1/x')).toBe(true);
    expect(isAllowed(robots, '/other')).toBe(true);
    expect(isAllowed('User-agent: *\nDisallow: /', '/x')).toBe(false);
    expect(isAllowed('User-agent: *\nDisallow:', '/x')).toBe(true);
  });
});

describe('text', () => {
  it('excerpt: entities and tags gone, cut at a word with an ellipsis, links dropped', () => {
    expect(excerpt(' O seară &icirc;n care bunătatea<br/>se transformă &amp; <b>crește</b> ')).toBe(
      'O seară în care bunătatea se transformă & crește',
    );
    const long = 'cuvânt '.repeat(60);
    const e = excerpt(long)!;
    expect(Array.from(e).length).toBeLessThanOrEqual(EXCERPT_CHARS + 1);
    expect(e.endsWith('cuvânt…')).toBe(true);
    expect(excerpt('Detalii: https://example.com/x și atât')).toBe('Detalii: și atât');
    expect(excerpt('https://luma.com/abc')).toBeNull();
    expect(excerpt('   ')).toBeNull();
    expect(excerpt(null)).toBeNull();
    expect(decodeEntities('&#259;&#x219;&scedil;&unknown;')).toBe('ășş&unknown;');
  });
  it('cleanTitle', () => {
    const t = cleanTitle('a'.repeat(85));
    expect(Array.from(t)).toHaveLength(80);
    expect(t.endsWith('…')).toBe(true);
    expect(cleanTitle('  a   b\n c ')).toBe('a b c');
    expect(cleanTitle('b'.repeat(80))).toBe('b'.repeat(80));
  });
  it('normaliseKey', () => {
    expect(normaliseKey('Teatrul Naţional  de Operă')).toBe(normaliseKey('teatrul national de opera'));
    expect(normaliseKey('Ştefan, cel Mare!')).toBe('stefan cel mare');
    expect(normaliseKey('Ș ș Ț ț')).toBe('s s t t');
  });
});
