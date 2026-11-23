import { describe, expect, it } from 'vitest';
import { Geocoder, nominatimUrl } from '../src/geocode.js';
import { normaliseKey } from '../src/text.js';
import { FakeDb, fakeClock, mapFetcher } from './fakes.js';

const STREET = 'bd. Ştefan cel Mare şi Sfânt 152';
const URL_152 =
  'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=md&q=' +
  encodeURIComponent('bd. Ştefan cel Mare şi Sfânt 152, Chișinău, Moldova');

describe('Geocoder', () => {
  it('builds the Nominatim URL as specified', () => {
    expect(nominatimUrl(STREET)).toBe(URL_152);
  });

  it('a cache hit makes no request', async () => {
    const db = new FakeDb();
    db.cache.set(normaliseKey(STREET), { lat: 47.02, lng: 28.83 });
    const fetcher = mapFetcher({});
    const g = new Geocoder(db, fetcher, { log: () => {} });
    expect(await g.locate(STREET, 'Opera')).toEqual({ lat: 47.02, lng: 28.83 });
    expect(fetcher.urls).toEqual([]);
    expect(db.lookups).toEqual([normaliseKey(STREET)]);
  });

  it('a cached unresolved entry makes no request and gives null', async () => {
    const db = new FakeDb();
    db.cache.set(normaliseKey('Nowhere'), { lat: null, lng: null });
    const fetcher = mapFetcher({});
    expect(await new Geocoder(db, fetcher).locate(null, 'Nowhere')).toBeNull();
    expect(fetcher.urls).toEqual([]);
  });

  it('a miss asks Nominatim for the street and stores the result', async () => {
    const db = new FakeDb();
    const fetcher = mapFetcher({ [URL_152]: '[{"lat":"47.0245","lon":"28.8322"}]' });
    const g = new Geocoder(db, fetcher, { log: () => {} });
    expect(await g.locate(STREET, 'Opera')).toEqual({ lat: 47.0245, lng: 28.8322 });
    expect(fetcher.urls).toEqual([URL_152]);
    expect(db.stored).toEqual([{ key: normaliseKey(STREET), lat: 47.0245, lng: 28.8322 }]);
  });

  it('falls back to the venue when there is no street', async () => {
    const db = new FakeDb();
    const url = nominatimUrl('Green Theater');
    const fetcher = mapFetcher({ [url]: '[{"lat":"47.0167","lon":"28.8196"}]' });
    expect(await new Geocoder(db, fetcher).locate(null, 'Green Theater')).toEqual({ lat: 47.0167, lng: 28.8196 });
    expect(db.stored[0].key).toBe('green theater');
  });

  it('a result 40 km away is null and stored unresolved', async () => {
    const db = new FakeDb();
    // ~40 km north of the centre (0.36 degrees of latitude).
    const fetcher = mapFetcher({ [URL_152]: '[{"lat":"47.3705","lon":"28.8638"}]' });
    expect(await new Geocoder(db, fetcher, { log: () => {} }).locate(STREET, null)).toBeNull();
    expect(db.stored).toEqual([{ key: normaliseKey(STREET), lat: null, lng: null }]);
  });

  it('no result is stored unresolved; a failed request is not stored', async () => {
    const db = new FakeDb();
    const fetcher = mapFetcher({ [nominatimUrl('A')]: '[]', [nominatimUrl('B')]: new Error('HTTP 503') });
    const g = new Geocoder(db, fetcher, { log: () => {}, minIntervalMs: 0 });
    expect(await g.locate('A', null)).toBeNull();
    expect(await g.locate('B', null)).toBeNull();
    expect(db.stored).toEqual([{ key: 'a', lat: null, lng: null }]);
  });

  it('a body that is not a result list counts as a failed request: null, not stored', async () => {
    const db = new FakeDb();
    const logs: string[] = [];
    const fetcher = mapFetcher({ [URL_152]: '{"error":"Unable to geocode"}' });
    expect(await new Geocoder(db, fetcher, { log: (l) => logs.push(l) }).locate(STREET, null)).toBeNull();
    expect(db.stored).toEqual([]);
    expect(logs.some((l) => l.includes('no result list'))).toBe(true);
  });

  it('spaces Nominatim requests at least 1100 ms apart', async () => {
    const db = new FakeDb();
    const clock = fakeClock();
    const fetcher = mapFetcher({ [nominatimUrl('A')]: '[]', [nominatimUrl('B')]: '[]' });
    const g = new Geocoder(db, fetcher, { sleep: clock.sleep, now: clock.now });
    await g.locate('A', null);
    await g.locate('B', null);
    expect(clock.sleeps).toEqual([1100]);
  });

  it('dry run never stores', async () => {
    const db = new FakeDb();
    const fetcher = mapFetcher({ [URL_152]: '[{"lat":"47.0245","lon":"28.8322"}]' });
    expect(await new Geocoder(db, fetcher, { dryRun: true }).locate(STREET, null)).toEqual({
      lat: 47.0245,
      lng: 28.8322,
    });
    expect(db.stored).toEqual([]);
  });
});
