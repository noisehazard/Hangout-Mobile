import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { exitCodeFor, runImport, type RunDeps } from '../src/run.js';
import { VenueBook } from '../src/venues.js';
import { AFISHA, FakeDb, LUMA, mapFetcher } from './fakes.js';

const fx = (n: string) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), 'utf8');

const OPERA = { lat: 47.0245, lng: 28.8322 };
const venues = { locate: async () => OPERA };

function deps(db: FakeDb, routes: Record<string, string | Error | null>, extra: Partial<RunDeps> = {}) {
  const logs: string[] = [];
  const fetcher = mapFetcher(routes);
  const d: RunDeps = {
    db,
    fetcher,
    venues,
    now: new Date('2026-11-23T10:00:00Z'),
    dryRun: false,
    log: (l) => logs.push(l),
    ...extra,
  };
  return { d, logs, fetcher };
}

function sitemap(urls: string[]): string {
  return `<?xml version="1.0"?><urlset>${urls.map((u) => `<url><loc>${u}</loc></url>`).join('')}</urlset>`;
}

const afishaUrl = (id: string, cat = 'concerte') => `https://afisha.md/events/${cat}/${id}/show-${id}`;

function afishaPage(o: { name: string; start: string; venue?: string; street?: string; status?: string; locality?: string }) {
  const ev = {
    '@context': 'https://schema.org',
    '@type': 'Event',
    name: o.name,
    startDate: o.start,
    eventStatus: o.status ?? 'https://schema.org/EventScheduled',
    location: { '@type': 'Place', name: o.venue ?? 'Sala cu Orgă', address: { streetAddress: o.street ?? 'str. Mitropolit Varlaam 81', addressLocality: o.locality } },
    organizer: { '@type': 'Organization', name: 'Afisha.md' },
  };
  return `<html><head><script type="application/ld+json">${JSON.stringify(ev)}</script></head></html>`;
}

describe('runImport: Luma', () => {
  it('imports only the Chișinău event and finishes with the ids still in the window', async () => {
    const db = new FakeDb([LUMA]);
    const { d } = deps(db, { [LUMA.url]: fx('luma-frc.ics') });
    const summary = await runImport(d);

    expect(db.imports).toEqual([
      {
        sourceId: 'luma-frc',
        externalId: 'evt-OPwAuYhXfg9Ei9v@events.lu.ma',
        title: 'Founders Running Club :: Chisinau',
        organiser: 'Founders Running Club',
        url: 'https://luma.com/frcchisinau',
        theme: 'Sports',
        lat: 47.016678399999996,
        lng: 28.8195614,
        locationName: 'Green Theater',
        startsAt: new Date('2026-11-28T07:30:00Z'),
        endsAt: new Date('2026-11-28T09:00:00Z'),
        summary: null,
        imageUrl: null,
      },
    ]);
    // SF 2023 has ended and Kyiv is outside 25 km: both left out of seen.
    expect(db.finished).toEqual([{ sourceId: 'luma-frc', seen: ['evt-OPwAuYhXfg9Ei9v@events.lu.ma'], feedSize: 3 }]);
    expect(summary.perSource['luma-frc']).toMatchObject({ seen: 1, created: 1, failed: false });
  });

  it('a feed whose only upcoming event was cancelled still finishes, with that UID out of seen, so its hangout goes', async () => {
    const ics = fx('luma-frc.ics').replace(
      'SUMMARY:Founders Running Club :: Chisinau',
      'SUMMARY:Founders Running Club :: Chisinau\r\nSTATUS:CANCELLED',
    );
    const db = new FakeDb([LUMA]);
    await runImport(deps(db, { [LUMA.url]: ics }).d);
    expect(db.imports).toEqual([]);
    // seen is empty but the feed listed 3 ids, so the DB removes the published hangout.
    expect(db.finished).toEqual([{ sourceId: 'luma-frc', seen: [], feedSize: 3 }]);
  });

  it('a database error on one event is logged and counted as skipped, the source carries on', async () => {
    const db = new FakeDb([LUMA]);
    db.status = () => {
      throw new Error('Invalid imported event');
    };
    const { d, logs } = deps(db, { [LUMA.url]: fx('luma-frc.ics') });
    const summary = await runImport(d);
    expect(summary.perSource['luma-frc']).toMatchObject({ skipped: 1, failed: false });
    expect(db.finished).toHaveLength(1);
    expect(logs.some((l) => l.includes('Invalid imported event'))).toBe(true);
  });
});

describe('runImport: afisha', () => {
  const now = new Date('2026-12-10T10:00:00Z');

  it('imports one event for the RO and RU listings of one show', async () => {
    const ro = fx('afisha-event.html');
    const ru = ro.replace('"name":"Spirit of Smokie "', '"name":"Спирит оф Смоки"');
    const db = new FakeDb([AFISHA]);
    const { d } = deps(
      db,
      {
        [AFISHA.url]: sitemap([afishaUrl('100197', 'afisha-recomanda'), afishaUrl('100198', 'afisha-recomanda')]),
        [afishaUrl('100197', 'afisha-recomanda')]: ro,
        [afishaUrl('100198', 'afisha-recomanda')]: ru,
      },
      { now },
    );
    await runImport(d);
    expect(db.imports).toHaveLength(1);
    expect(db.imports[0]).toMatchObject({
      sourceId: 'afisha',
      externalId: '100197',
      title: 'Spirit of Smokie',
      organiser: null,
      url: 'https://afisha.md/ro/events/afisha-recomanda/100197/spirit-of-smokie',
      theme: 'Chill',
      locationName: 'Teatrul Naţional de Operă şi Balet Maria Bieşu RM',
      endsAt: null,
    });
    expect(db.finished).toEqual([{ sourceId: 'afisha', seen: ['100197', '100198'], feedSize: 2 }]);
  });

  it('seen drops cancelled and out-of-window ids but keeps pages that failed to fetch', async () => {
    const db = new FakeDb([AFISHA]);
    const { d } = deps(
      db,
      {
        [AFISHA.url]: sitemap([afishaUrl('1'), afishaUrl('2'), afishaUrl('3'), afishaUrl('4'), afishaUrl('1')]),
        [afishaUrl('1')]: afishaPage({ name: 'In window', start: '2026-12-12T19:00:00' }),
        [afishaUrl('2')]: afishaPage({ name: 'Too far out', start: '2027-01-20T19:00:00' }),
        [afishaUrl('3')]: afishaPage({
          name: 'Cancelled',
          start: '2026-12-13T19:00:00',
          status: 'https://schema.org/EventCancelled',
        }),
        [afishaUrl('4')]: new Error('GET -> HTTP 503'),
      },
      { now },
    );
    const summary = await runImport(d);
    expect(db.imports.map((e) => e.externalId)).toEqual(['1']);
    expect(db.imports[0].theme).toBe('Music');
    expect(db.finished).toEqual([{ sourceId: 'afisha', seen: ['1', '4'], feedSize: 4 }]);
    expect(summary.perSource.afisha).toMatchObject({ seen: 2, created: 1, failed: false });
  });

  it('fetches at most 300 event pages; the rest stay seen', async () => {
    const ids = Array.from({ length: 305 }, (_, i) => String(1000 + i));
    const routes: Record<string, string> = { [AFISHA.url]: sitemap(ids.map((id) => afishaUrl(id))) };
    for (const id of ids) routes[afishaUrl(id)] = afishaPage({ name: `Show ${id}`, start: '2027-03-01T19:00:00' });
    const db = new FakeDb([AFISHA]);
    const { d, fetcher } = deps(db, routes, { now });
    await runImport(d);
    expect(fetcher.urls).toHaveLength(301);
    // The 300 parsed pages are out of the window; the 5 unparsed ids stay.
    expect(db.finished).toEqual([{ sourceId: 'afisha', seen: ids.slice(300), feedSize: 305 }]);
  });

  it('a known venue places the event; an unknown one is recorded, its events skipped and kept in seen', async () => {
    const db = new FakeDb([AFISHA]);
    // Test values only: the real list is filled in by the owner.
    db.venues.set('sala cu orga', { label: 'Sala cu Orgă, str. Mitropolit Varlaam 81', lat: 47.0, lng: 28.8 });
    const { d, logs } = deps(
      db,
      {
        [AFISHA.url]: sitemap([afishaUrl('1'), afishaUrl('2'), afishaUrl('3')]),
        [afishaUrl('1')]: afishaPage({ name: 'Organ night', start: '2026-12-12T19:00:00' }),
        [afishaUrl('2')]: afishaPage({ name: 'Jazz', start: '2026-12-13T19:00:00', venue: 'Jazz Club', street: 'Offline' }),
        [afishaUrl('3')]: afishaPage({ name: 'More jazz', start: '2026-12-14T19:00:00', venue: 'Jazz Club', street: 'Offline' }),
      },
      { now, venues: new VenueBook(db) },
    );
    const summary = await runImport(d);
    expect(db.imports.map((e) => [e.externalId, e.lat, e.lng, e.locationName])).toEqual([['1', 47.0, 28.8, 'Sala cu Orgă']]);
    expect(db.venues.get('jazz club')).toEqual({ label: 'Jazz Club', lat: null, lng: null });
    expect(db.lookups.every((l) => l.record)).toBe(true);
    expect(db.finished).toEqual([{ sourceId: 'afisha', seen: ['1', '2', '3'], feedSize: 3 }]);
    expect(summary.perSource.afisha).toMatchObject({ created: 1, unplaced: 2 });
    expect(logs.filter((l) => l.includes('needs coordinates'))).toEqual([
      '[afisha] needs coordinates: "Jazz Club" (key "jazz club", 2 events)',
    ]);
  });

  it('warns when it fetched pages but neither listed nor placed any', async () => {
    const db = new FakeDb([AFISHA]);
    const { d, logs } = deps(
      db,
      {
        [AFISHA.url]: sitemap([afishaUrl('1')]),
        [afishaUrl('1')]: afishaPage({ name: 'Somewhere', start: '2026-12-12T19:00:00', locality: 'Bălți' }),
      },
      { now, venues: new VenueBook(db) },
    );
    const summary = await runImport(d);
    expect(db.imports).toEqual([]);
    expect(db.listings).toEqual([]);
    expect(summary.perSource.afisha.unplaced).toBe(0);
    expect(db.finished).toEqual([{ sourceId: 'afisha', seen: [], feedSize: 1 }]);
    expect(logs).toContain('[afisha] 1: in Bălți, not listed');
    expect(logs).toContain('[afisha] warning: fetched 1 event pages but placed none');
  });

  it('lists every event in the window once, placed or not; other towns and online events are neither listed nor kept in seen; no warning when only listings came out', async () => {
    const db = new FakeDb([AFISHA]);
    // Test values only: the real list is filled in by the owner.
    db.venues.set('sala cu orga', { label: 'Sala cu Orgă, str. Mitropolit Varlaam 81', lat: 47.0, lng: 28.8 });
    const { d, logs } = deps(
      db,
      {
        [AFISHA.url]: sitemap(['1', '2', '3', '4', '5', '6', '7', '8'].map((i) => afishaUrl(i))),
        [afishaUrl('1')]: afishaPage({ name: 'Organ night', start: '2026-12-12T19:00:00', locality: 'Chișinău' }),
        [afishaUrl('2')]: afishaPage({ name: 'Jazz', start: '2026-12-13T19:00:00', venue: 'Jazz Club', street: 'Offline' }),
        [afishaUrl('3')]: afishaPage({ name: 'Джаз', start: '2026-12-13T19:00:00', venue: 'Jazz Club', street: 'Offline' }),
        [afishaUrl('4')]: afishaPage({ name: 'Far away', start: '2026-12-14T19:00:00', venue: 'Casa', locality: 'Orhei' }),
        [afishaUrl('5')]: afishaPage({ name: 'Next year', start: '2027-02-01T19:00:00', venue: 'Jazz Club' }),
        [afishaUrl('6')]: afishaPage({ name: 'Circus or. Comrat', start: '2026-12-15T13:00:00', venue: 'Сomrat' }),
        [afishaUrl('7')]: afishaPage({ name: 'Webinar', start: '2026-12-15T15:00:00', venue: 'Online', street: 'Online' }),
        [afishaUrl('8')]: afishaPage({ name: 'Workshop 16.12.2026', start: '2026-12-16T15:00:00', venue: 'Offline', street: 'Offline' }),
      },
      { now, venues: new VenueBook(db) },
    );
    const summary = await runImport(d);
    expect(db.listings.map((l) => [l.externalId, l.title, l.locationName, l.url])).toEqual([
      ['1', 'Organ night', 'Sala cu Orgă', afishaUrl('1')],
      ['2', 'Jazz', 'Jazz Club', afishaUrl('2')],
      ['8', 'Workshop', null, afishaUrl('8')],
    ]);
    expect(logs).toContain('[afisha] 6: in Comrat, not listed');
    expect(logs).toContain('[afisha] 7: online, not listed');
    expect(db.listings[1]).toMatchObject({ sourceId: 'afisha', theme: 'Music', endsAt: null });
    expect(db.imports.map((e) => e.externalId)).toEqual(['1']);
    expect(summary.perSource.afisha).toMatchObject({ listed: 3, created: 1 });
    expect(db.finished).toEqual([{ sourceId: 'afisha', seen: ['1', '2', '3', '8'], feedSize: 8 }]);
    expect(logs.some((l) => l.includes('warning'))).toBe(false);
  });

  it('an empty sitemap still calls finishRun with feed size 0 (the DB leaves everything alone)', async () => {
    const db = new FakeDb([AFISHA]);
    await runImport(deps(db, { [AFISHA.url]: sitemap([]) }).d);
    expect(db.finished).toEqual([{ sourceId: 'afisha', seen: [], feedSize: 0 }]);
  });
});

describe('runImport: failures and dry run', () => {
  it('a source whose list fetch fails is failed, not finished, and the other source still runs', async () => {
    const db = new FakeDb([AFISHA, LUMA]);
    const { d } = deps(db, { [AFISHA.url]: new Error('GET -> HTTP 500'), [LUMA.url]: fx('luma-frc.ics') });
    const summary = await runImport(d);
    expect(summary.perSource.afisha.failed).toBe(true);
    expect(summary.perSource['luma-frc'].failed).toBe(false);
    expect(db.finished.map((f) => f.sourceId)).toEqual(['luma-frc']);
    expect(db.imports).toHaveLength(1);
  });

  it('a list URL disallowed by robots.txt fails the source', async () => {
    const db = new FakeDb([AFISHA]);
    const summary = await runImport(deps(db, { [AFISHA.url]: null }).d);
    expect(summary.perSource.afisha.failed).toBe(true);
    expect(db.finished).toEqual([]);
  });

  it('dry run writes nothing and logs what it would import', async () => {
    const db = new FakeDb([LUMA, AFISHA]);
    // Test values only.
    db.venues.set('sala cu orga', { label: 'Sala cu Orgă', lat: 47.0, lng: 28.8 });
    const routes = {
      [LUMA.url]: fx('luma-frc.ics'),
      [AFISHA.url]: sitemap([afishaUrl('1'), afishaUrl('2')]),
      [afishaUrl('1')]: afishaPage({ name: 'Organ night', start: '2026-11-25T19:00:00' }),
      [afishaUrl('2')]: afishaPage({ name: 'Elsewhere', start: '2026-11-26T19:00:00', venue: 'New Hall' }),
    };
    const { d, logs } = deps(db, routes, { dryRun: true, venues: new VenueBook(db, { dryRun: true }) });
    await runImport(d);
    expect(db.imports).toEqual([]);
    expect(db.finished).toEqual([]);
    expect(db.lookups.map((l) => l.record)).toEqual([false, false]);
    expect(db.venues.has('new hall')).toBe(false);
    expect(logs).toContain('would import: 2026-11-28T07:30:00.000Z Founders Running Club :: Chisinau @ Green Theater');
    expect(logs).toContain('would import: 2026-11-25T17:00:00.000Z Organ night @ Sala cu Orgă');
    expect(db.listings).toEqual([]);
    expect(logs).toContain('would list: 2026-11-26T17:00:00.000Z Elsewhere @ New Hall');
  });
});

describe('exitCodeFor', () => {
  const src = (failed: boolean) => ({ seen: 0, created: 0, failed }) as never;
  it('is 1 when any source failed', () => {
    expect(exitCodeFor({ perSource: { a: src(false), b: src(true) } })).toBe(1);
  });
  it('is 0 on a quiet day with no failures', () => {
    expect(exitCodeFor({ perSource: { a: src(false) } })).toBe(0);
    expect(exitCodeFor({ perSource: {} })).toBe(0);
  });
});
