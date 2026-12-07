import { describe, expect, it } from 'vitest';
import type { ImportSource } from '../src/db.js';
import type { LatLng } from '../src/geo.js';
import { runImport, type RunDeps } from '../src/run.js';
import { festLinks, iticketLinks, ITICKET_LIST_PATHS, sameShow } from '../src/tickets.js';
import { AFISHA, FakeDb, mapFetcher } from './fakes.js';

const ITICKET: ImportSource = {
  id: 'iticket',
  kind: 'iticket',
  url: 'https://iticket.md/events',
  organiser: null,
  trusted: true,
  default_theme: 'Music',
};
const FEST: ImportSource = {
  id: 'fest',
  kind: 'fest',
  url: 'https://www.fest.md/ro/evenimente/',
  organiser: null,
  trusted: true,
  default_theme: 'Chill',
};

const OPERA = { lat: 47.027876, lng: 28.830256 };
const NOW = new Date('2026-12-07T10:00:00Z');

function page(o: {
  type?: string;
  name: string;
  start: string;
  end?: string;
  venue?: string;
  street?: string;
  locality?: string;
  geo?: LatLng | null;
  status?: string;
  url?: string;
  description?: string;
  image?: string;
}) {
  const ev = {
    '@context': 'https://schema.org',
    '@type': o.type ?? 'Event',
    name: o.name,
    description: o.description,
    image: o.image,
    startDate: o.start,
    endDate: o.end,
    eventStatus: o.status ?? 'https://schema.org/EventScheduled',
    url: o.url,
    location: {
      '@type': 'Place',
      name: o.venue ?? 'Teatrul Național de Operă și Balet "Maria Bieșu"',
      address: { '@type': 'PostalAddress', addressCountry: 'MD', addressLocality: o.locality, streetAddress: o.street },
      ...(o.geo === null
        ? {}
        : { geo: { '@type': 'GeoCoordinates', latitude: String((o.geo ?? OPERA).lat), longitude: String((o.geo ?? OPERA).lng) } }),
    },
  };
  return `<html><head><script type="application/ld+json">${JSON.stringify(ev)}</script></head></html>`;
}

const listHtml = (links: string[]) => `<html><body>${links.map((l) => `<a href="${l}">x</a>`).join('')}</body></html>`;

/** Every iticket list page empty except the ones given. */
function iticketRoutes(lists: Record<string, string[]>): Record<string, string> {
  const r: Record<string, string> = {};
  for (const p of ITICKET_LIST_PATHS) r[`https://iticket.md/events/${p}`] = listHtml(lists[p] ?? []);
  return r;
}

function deps(db: FakeDb, routes: Record<string, string | Error | null>, venues?: RunDeps['venues']) {
  const logs: string[] = [];
  const d: RunDeps = {
    db,
    fetcher: mapFetcher(routes),
    venues: venues ?? { locate: async () => null },
    now: NOW,
    dryRun: false,
    log: (l) => logs.push(l),
  };
  return { d, logs };
}

describe('list pages', () => {
  it('iticket: absolute and relative event links, each once, without query or hash', () => {
    const html = listHtml([
      'https://iticket.md/event/adrian-ursu',
      '/event/24222',
      'https://iticket.md/event/adrian-ursu?utm=x',
      'https://iticket.md/events/concert',
      'https://iticket.md/page/faq',
    ]);
    expect(iticketLinks(html)).toEqual(['https://iticket.md/event/adrian-ursu', 'https://iticket.md/event/24222']);
  });

  it('fest.md: event pages are /ro/evenimente/<category>/<slug>; category pages are not events', () => {
    const html = listHtml([
      '/ro/evenimente/concerte/delia-live',
      'https://www.fest.md/ro/evenimente/spectacole/hamlet',
      '/ro/evenimente/concerte/',
      '/ro/evenimente/concerte/delia-live',
      '/ru/evenimente/concerte/delia-live',
    ]);
    expect(festLinks(html)).toEqual([
      'https://www.fest.md/ro/evenimente/concerte/delia-live',
      'https://www.fest.md/ro/evenimente/spectacole/hamlet',
    ]);
  });
});

describe('runImport: iticket', () => {
  it("publishes with the site's own coordinates, drops a bogus long end, and finishes with the ids seen", async () => {
    const db = new FakeDb([ITICKET]);
    const url = 'https://iticket.md/event/adrian-ursu';
    const { d } = deps(db, {
      ...iticketRoutes({ concert: [url], 'city/chisinau': [url] }),
      [url]: page({
        type: 'MusicEvent',
        name: 'Adrian Ursu - O seară de poveste',
        start: '2026-12-11T18:00:00+02:00',
        end: '2026-12-12T18:00:00+02:00',
        venue: 'Teatrul Național Mihai Eminescu',
        locality: 'Chișinău',
        geo: { lat: 47.021464, lng: 28.835892 },
        url,
      }),
    });
    const summary = await runImport(d);
    expect(db.imports).toEqual([
      {
        sourceId: 'iticket',
        externalId: 'adrian-ursu',
        title: 'Adrian Ursu - O seară de poveste',
        organiser: null,
        url,
        theme: 'Music',
        lat: 47.021464,
        lng: 28.835892,
        locationName: 'Teatrul Național Mihai Eminescu',
        startsAt: new Date('2026-12-11T16:00:00Z'),
        endsAt: null,
        summary: null,
        imageUrl: null,
      },
    ]);
    expect(db.finished).toEqual([{ sourceId: 'iticket', seen: ['adrian-ursu'], feedSize: 1 }]);
    expect(summary.perSource.iticket.created).toBe(1);
  });

  it('keeps a real end within 12 hours', async () => {
    const db = new FakeDb([ITICKET]);
    const url = 'https://iticket.md/event/x';
    const { d } = deps(db, {
      ...iticketRoutes({ concert: [url] }),
      [url]: page({ name: 'X', start: '2026-12-11T18:00:00+02:00', end: '2026-12-11T21:00:00+02:00' }),
    });
    await runImport(d);
    expect(db.imports[0].endsAt).toEqual(new Date('2026-12-11T19:00:00Z'));
  });

  it('rules out another town, a cancelled show, and one outside the 14-day window', async () => {
    const db = new FakeDb([ITICKET]);
    const u = (s: string) => `https://iticket.md/event/${s}`;
    const { d } = deps(db, {
      ...iticketRoutes({ concert: [u('balti'), u('cancelled'), u('later'), u('ok')] }),
      [u('balti')]: page({ name: 'Bălți', start: '2026-12-11T18:00:00+02:00', locality: 'Bălți', geo: { lat: 47.76, lng: 27.93 } }),
      [u('cancelled')]: page({ name: 'C', start: '2026-12-11T18:00:00+02:00', status: 'https://schema.org/EventCancelled' }),
      [u('later')]: page({ name: 'L', start: '2027-01-30T18:00:00+02:00' }),
      [u('ok')]: page({ name: 'OK', start: '2026-12-12T18:00:00+02:00' }),
    });
    await runImport(d);
    expect(db.imports.map((i) => i.externalId)).toEqual(['ok']);
    expect(db.finished[0]).toEqual({ sourceId: 'iticket', seen: ['ok'], feedSize: 4 });
  });

  it("falls back to the venue book when the site's point is outside Chișinău, and skips it when neither has one", async () => {
    const db = new FakeDb([ITICKET]);
    const u = (s: string) => `https://iticket.md/event/${s}`;
    const book = { lat: 47.0241, lng: 28.8247 };
    const venues = { locate: async (venue: string | null) => (venue === 'Palatul Republicii' ? book : null) };
    const { d, logs } = deps(
      db,
      {
        ...iticketRoutes({ concert: [u('a'), u('b')] }),
        [u('a')]: page({ name: 'A', start: '2026-12-12T18:00:00+02:00', venue: 'Palatul Republicii', geo: { lat: 0, lng: 0 } }),
        [u('b')]: page({ name: 'B', start: '2026-12-12T18:00:00+02:00', venue: 'Somewhere new', geo: null }),
      },
      venues,
    );
    const summary = await runImport(d);
    expect(db.imports.map((i) => [i.externalId, i.lat, i.lng])).toEqual([['a', book.lat, book.lng]]);
    expect(summary.perSource.iticket.unplaced).toBe(1);
    expect(logs.some((l) => l.includes('needs coordinates') && l.includes('Somewhere new'))).toBe(true);
  });

  it("uses the venue book's point (Daniel's or OpenStreetMap's) when the site's point is more than 1 km off", async () => {
    const db = new FakeDb([ITICKET]);
    const url = 'https://iticket.md/event/a';
    const book = { lat: 47.0241, lng: 28.8247 };
    const { d, logs } = deps(
      db,
      {
        ...iticketRoutes({ concert: [url] }),
        [url]: page({ name: 'A', start: '2026-12-12T18:00:00+02:00', venue: 'Palatul Republicii', geo: { lat: 47.06, lng: 28.87 } }),
      },
      { locate: async () => book },
    );
    await runImport(d);
    expect([db.imports[0].lat, db.imports[0].lng]).toEqual([book.lat, book.lng]);
    expect(logs.some((l) => l.includes('km from'))).toBe(true);
  });
});

describe('runImport: fest.md', () => {
  it('reads the events page, takes the vibe from the category, and drops a month-long bogus end', async () => {
    const db = new FakeDb([FEST]);
    const url = 'https://www.fest.md/ro/evenimente/party/retro-night';
    const { d } = deps(db, {
      [FEST.url]: listHtml(['/ro/evenimente/party/retro-night']),
      [url]: page({ name: 'Retro Night', start: '2026-12-12T22:00:00+02:00', end: '2027-01-12T22:00:00+02:00' }),
    });
    await runImport(d);
    expect(db.imports).toEqual([
      expect.objectContaining({ externalId: 'party/retro-night', url, theme: 'Music', endsAt: null, lat: OPERA.lat }),
    ]);
  });
});

describe('fest.md placeholders', () => {
  it('skips a start that is just the moment the page was loaded (exhibitions, open courses), keeping real ones', async () => {
    const db = new FakeDb([FEST]);
    const u = (s: string) => `https://www.fest.md/ro/evenimente/expozitii/${s}`;
    const { d, logs } = deps(db, {
      [FEST.url]: listHtml(['/ro/evenimente/expozitii/casa-mare', '/ro/evenimente/expozitii/vernisaj']),
      // NOW is 10:00:00Z; the run fetched this page 4 min 16 s in.
      [u('casa-mare')]: page({ name: 'Casa Mare', start: '2026-12-07T12:04:16+02:00' }),
      [u('vernisaj')]: page({ name: 'Vernisaj', start: '2026-12-08T18:00:00+02:00' }),
    });
    await runImport(d);
    expect(db.imports.map((i) => i.externalId)).toEqual(['expozitii/vernisaj']);
    expect(db.finished[0].seen).toEqual(['expozitii/vernisaj']);
    expect(logs.some((l) => l.includes('casa-mare') && l.includes('no real date'))).toBe(true);
  });
});

describe('the same show on several sites', () => {
  it('becomes one hangout: the earlier source keeps it, and the later copy leaves seen so an old one is removed', async () => {
    const afishaEvent = 'https://afisha.md/events/concerte/100/candlelight';
    // Listed alphabetically, as the database does; the importer still prefers afisha, then iticket.
    const db = new FakeDb([{ ...AFISHA, trusted: true }, FEST, ITICKET]);
    const iticketUrl = 'https://iticket.md/event/candlelight';
    const festUrl = 'https://www.fest.md/ro/evenimente/concerte/candlelight';
    const opera = { locate: async () => OPERA };
    const { d, logs } = deps(
      db,
      {
        [AFISHA.url]: `<urlset><url><loc>${afishaEvent}</loc></url></urlset>`,
        [afishaEvent]: page({ name: 'Candlelight Music Night – Christmas Edition 2026', start: '2026-12-12T18:00:00+02:00' }),
        ...iticketRoutes({ concert: [iticketUrl] }),
        [iticketUrl]: page({
          type: 'MusicEvent',
          name: 'Candlelight Music Night – Christmas Edition 2026',
          start: '2026-12-12T18:00:00+02:00',
          geo: { lat: 47.027828, lng: 28.830247 },
        }),
        [FEST.url]: listHtml(['/ro/evenimente/concerte/candlelight']),
        [festUrl]: page({ name: 'Candlelight Music Night: Christmas Edition', start: '2026-12-12T18:00:00+02:00' }),
      },
      opera,
    );
    await runImport(d);
    expect(db.imports.map((i) => i.sourceId)).toEqual(['afisha']);
    expect(db.finished).toEqual([
      { sourceId: 'afisha', seen: ['100'], feedSize: 1 },
      { sourceId: 'iticket', seen: [], feedSize: 1 },
      { sourceId: 'fest', seen: [], feedSize: 1 },
    ]);
    expect(logs.filter((l) => l.includes('same show as afisha'))).toHaveLength(2);
  });

  it("passes the page's description excerpt and image, and the kept copy borrows the picture it lacks", async () => {
    const afishaEvent = 'https://afisha.md/events/concerte/100/candlelight';
    const iticketUrl = 'https://iticket.md/event/candlelight';
    const db = new FakeDb([{ ...AFISHA, trusted: true }, ITICKET]);
    const { d } = deps(
      db,
      {
        [AFISHA.url]: `<urlset><url><loc>${afishaEvent}</loc></url></urlset>`,
        [afishaEvent]: page({
          name: 'Candlelight',
          start: '2026-12-12T18:00:00+02:00',
          description: 'Un concert &icirc;n lumina lum&acirc;n&#259;rilor.',
        }),
        ...iticketRoutes({ concert: [iticketUrl] }),
        [iticketUrl]: page({
          name: 'Candlelight',
          start: '2026-12-12T18:00:00+02:00',
          description: 'Alt text',
          image: 'https://files.iticket.md/events/1/a.jpg',
        }),
      },
      { locate: async () => OPERA },
    );
    await runImport(d);
    expect(db.imports).toHaveLength(1);
    expect(db.imports[0]).toMatchObject({
      sourceId: 'afisha',
      summary: 'Un concert în lumina lumânărilor.',
      imageUrl: 'https://files.iticket.md/events/1/a.jpg',
    });
  });
});

describe('sameShow', () => {
  const at = (iso: string) => new Date(iso);
  const base = { title: 'Spirit of Smokie', startsAt: at('2026-12-16T17:00:00Z'), lat: OPERA.lat, lng: OPERA.lng };

  it('matches the same start at the same building whatever the title (RO/RU listings)', () => {
    expect(sameShow(base, { ...base, title: 'Дух Smokie', lat: OPERA.lat + 0.0005 })).toBe(true);
  });
  it('matches a similar title a little later and a few hundred metres off', () => {
    expect(sameShow(base, { ...base, startsAt: at('2026-12-16T17:30:00Z'), lat: OPERA.lat + 0.003 })).toBe(true);
  });
  it('does not match a different show nearby an hour later, or the same title across town', () => {
    expect(sameShow(base, { ...base, title: 'Hamlet', startsAt: at('2026-12-16T18:00:00Z') })).toBe(false);
    expect(sameShow(base, { ...base, lat: OPERA.lat + 0.05 })).toBe(false);
  });
});
