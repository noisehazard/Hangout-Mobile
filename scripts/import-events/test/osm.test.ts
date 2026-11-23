import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { PbfWriter } from 'pbf';
import { afterAll, describe, expect, it } from 'vitest';
import { buildOsmIndex, type OsmPlace, placeFromTags } from '../src/osm/index-build.js';
import { nameFit, nameWords, OsmMatcher, parseStreet } from '../src/osm/match.js';
import { readOsmPbf } from '../src/osm/pbf.js';
import { VenueBook } from '../src/venues.js';
import { FakeDb } from './fakes.js';

// Every coordinate in this file is a made-up test value.

/* ---------- a tiny .osm.pbf written by hand, to check the reader against the real format ---------- */

const dir = mkdtempSync(join(tmpdir(), 'osm-test-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function message(write: (w: PbfWriter) => void): Uint8Array {
  const w = new PbfWriter();
  write(w);
  return w.finish();
}

/** One file block: BlobHeader length, BlobHeader, Blob (zlib or raw). */
function fileBlock(type: string, data: Uint8Array, zlib = true): Buffer {
  const blob = message((w) => {
    if (zlib) {
      w.writeVarintField(2, data.length);
      w.writeBytesField(3, deflateSync(data));
    } else w.writeBytesField(1, data);
  });
  const header = message((w) => {
    w.writeStringField(1, type);
    w.writeVarintField(3, blob.length);
  });
  const len = Buffer.alloc(4);
  len.writeUInt32BE(header.length);
  return Buffer.concat([len, header, blob]);
}

const deltas = (xs: number[]) => xs.map((x, i) => (i === 0 ? x : x - xs[i - 1]));
const g = (deg: number) => Math.round(deg * 1e7); // granularity 100 nanodegrees

function primitiveBlock(strings: string[], groups: Uint8Array[]): Uint8Array {
  return message((w) => {
    w.writeMessage(1, (_: unknown, sw: PbfWriter) => strings.forEach((s) => sw.writeBytesField(1, new TextEncoder().encode(s))), null);
    for (const gr of groups) w.writeBytesField(2, gr);
  });
}

function writeTestPbf(): string {
  // strings[0] must be empty (0 ends a dense node's tags).
  const s = ['', 'name', 'Teatrul Test', 'addr:street', 'Strada Exemplu', 'addr:housenumber', '7', 'building', 'yes', 'highway', 'primary', 'Bulevardul Test'];
  const ids = [10, 11, 12, 13];
  const lats = [47.02, 47.0202, 47.03, 47.0302];
  const lons = [28.83, 28.8302, 28.84, 28.8402];
  // node 10: a named theatre; 11: no tags; 12, 13: no tags (way nodes).
  const dense = message((w) => {
    w.writePackedSVarint(1, deltas(ids));
    w.writePackedSVarint(8, deltas(lats.map(g)));
    w.writePackedSVarint(9, deltas(lons.map(g)));
    w.writePackedVarint(10, [1, 2, 0, 0, 0, 0]);
  });
  const nodesGroup = message((w) => w.writeBytesField(2, dense));
  const building = message((w) => {
    w.writeVarintField(1, 100);
    w.writePackedVarint(2, [3, 5, 7]);
    w.writePackedVarint(3, [4, 6, 8]);
    w.writePackedSVarint(8, deltas([12, 13, 12]));
  });
  const road = message((w) => {
    w.writeVarintField(1, 101);
    w.writePackedVarint(2, [1, 9]);
    w.writePackedVarint(3, [11, 10]);
    w.writePackedSVarint(8, deltas([10, 11]));
  });
  const waysGroup = message((w) => {
    w.writeBytesField(3, building);
    w.writeBytesField(3, road);
  });
  const header = message((w) => w.writeStringField(4, 'OsmSchema-V0.6'));
  const path = join(dir, 'test.osm.pbf');
  writeFileSync(
    path,
    Buffer.concat([
      fileBlock('OSMHeader', header),
      fileBlock('OSMData', primitiveBlock(s, [nodesGroup]), true),
      fileBlock('OSMData', primitiveBlock(s, [waysGroup]), false),
    ]),
  );
  return path;
}

describe('readOsmPbf and buildOsmIndex', () => {
  const path = writeTestPbf();

  it('reads dense nodes with their tags and ways with their node refs', () => {
    const nodes: { id: number; lat: number; lng: number; tags: unknown }[] = [];
    const ways: { id: number; tags: unknown; refs: number[] }[] = [];
    readOsmPbf(path, { onNode: (n) => nodes.push(n), onWay: (w) => ways.push(w) });
    expect(nodes.map((n) => n.id)).toEqual([10, 11, 12, 13]);
    expect(nodes[0].lat).toBeCloseTo(47.02, 6);
    expect(nodes[0].lng).toBeCloseTo(28.83, 6);
    expect(nodes[0].tags).toEqual({ name: 'Teatrul Test' });
    expect(nodes[1].tags).toBeNull();
    expect(ways).toEqual([
      { id: 100, tags: { 'addr:street': 'Strada Exemplu', 'addr:housenumber': '7', building: 'yes' }, refs: [12, 13, 12] },
      { id: 101, tags: { name: 'Bulevardul Test', highway: 'primary' }, refs: [10, 11] },
    ]);
  });

  it('indexes the named node and the addressed building (at its nodes’ midpoint), not the road', () => {
    const idx = buildOsmIndex(path, 'test', new Date('2026-11-23T00:00:00Z'));
    expect(idx.builtAt).toBe('2026-11-23T00:00:00.000Z');
    expect(idx.places).toEqual([
      { lat: 47.02, lng: 28.83, names: ['Teatrul Test'], street: null, housenumber: null, city: null },
      { lat: 47.0301, lng: 28.8401, names: [], street: 'Strada Exemplu', housenumber: '7', city: null },
    ]);
  });
});

describe('placeFromTags', () => {
  it('keeps addresses and named non-roads; drops roads, areas and untagged things', () => {
    expect(placeFromTags({ name: 'Skal', amenity: 'nightclub' }, 47, 28)?.names).toEqual(['Skal']);
    expect(placeFromTags({ 'addr:street': 'Strada X', 'addr:housenumber': '1' }, 47, 28)).toMatchObject({ street: 'Strada X', housenumber: '1' });
    expect(placeFromTags({ name: 'Bulevardul Dacia', highway: 'primary' }, 47, 28)).toBeNull();
    expect(placeFromTags({ name: 'Botanica', place: 'suburb' }, 47, 28)).toBeNull();
    expect(placeFromTags({ 'addr:street': 'Strada X' }, 47, 28)).toBeNull();
    expect(placeFromTags({ building: 'yes' }, 47, 28)).toBeNull();
  });
});

/* ---------- matching, with the real cases from the first run ---------- */

const place = (o: Partial<OsmPlace> & { lat: number; lng: number }): OsmPlace => ({
  names: [],
  street: null,
  housenumber: null,
  city: 'Chișinău',
  ...o,
});

describe('name and street words', () => {
  it('drops diacritics, punctuation and kind-of-place words', () => {
    expect([...nameWords('Teatrul Național „Satiricus Ion Luca Caragiale”')]).toEqual(['satiricus', 'ion', 'luca', 'caragiale']);
    expect([...nameWords('Teatrul Dramatic Rus de Stat „A. P. Cehov”')]).toEqual(['dramatic', 'rus', 'cehov']);
    expect([...nameWords('Club Skal')]).toEqual(['skal']);
  });
  it('parseStreet splits off the house number and the street type', () => {
    expect(parseStreet('str. Alexei Mateevici 109/1')).toEqual({ words: new Set(['alexei', 'mateevici']), number: '109/1' });
    expect(parseStreet('bd. Ştefan cel Mare şi Sfânt 152')).toEqual({ words: new Set(['stefan', 'cel', 'mare', 'si', 'sfant']), number: '152' });
    expect(parseStreet('str. 31 August 1989 117/1')?.words).toEqual(new Set(['31', 'august', '1989']));
    expect(parseStreet('Offline')).toBeNull();
  });
  it('nameFit tiers', () => {
    const w = nameWords;
    expect(nameFit(w('Teatrul Geneza Art'), w('Teatrul „Geneza Art”'))).toBe(3);
    expect(nameFit(w('Club Skal'), w('Skal'))).toBe(3);
    expect(nameFit(w('Teatrul Dramatic Rus „A. P. Cehov”'), w('Teatrul Dramatic Rus de Stat „Anton Cehov”'))).toBe(3);
    expect(nameFit(w('Arena Chișinău - sala mică'), w('Chișinău Arena'))).toBe(2);
    expect(nameFit(w('Artico'), w('Centrul Republican pentru Copii și Tineret „Artico”'))).toBe(1);
    expect(nameFit(w('Skal'), w('Skal Records Shop'))).toBe(0); // one short word inside a longer name
    expect(nameFit(w('Purcari Wine Bar'), w('Purcari'))).toBe(0); // one shared word
    expect(nameFit(w('Artico'), w('Articole pentru Grădinărit'))).toBe(0); // whole words only
  });
});

describe('OsmMatcher', () => {
  it('a full-name match beats a partial one ("Ion Luca Caragiale" statue vs the Satiricus theatre)', () => {
    const m = new OsmMatcher([
      place({ lat: 47.023, lng: 28.838, names: ['Teatrul Național „Satiricus Ion Luca Caragiale”'] }),
      place({ lat: 47.05, lng: 28.86, names: ['Ion Luca Caragiale'] }),
    ]);
    expect(m.byName('Teatrul National Satiricus Ion Luca Caragiale')).toMatchObject({ lat: 47.023, lng: 28.838, how: 'osm:name' });
  });

  it('two far-apart places with the same fit → no answer (and a weaker tier does not break the tie)', () => {
    const m = new OsmMatcher([
      place({ lat: 46.98, lng: 28.86, names: ['Botanica'] }),
      place({ lat: 46.99, lng: 28.87, names: ['Botanica'] }),
    ]);
    expect(m.byName('Botanica')).toBeNull();
  });

  it('candidates close together (one site) → their midpoint', () => {
    const m = new OsmMatcher([
      place({ lat: 47.0, lng: 28.8, names: ['Digital Park'] }),
      place({ lat: 47.001, lng: 28.8, names: ['Digital Park'] }),
    ]);
    expect(m.byName('Digital Park')).toMatchObject({ lat: 47.0005, lng: 28.8 });
  });

  it('address: same street words and number, in Chișinău only; Mateevici is not Șciusev', () => {
    const m = new OsmMatcher([
      place({ lat: 47.0217, lng: 28.8181, street: 'Strada Alexei Mateevici', housenumber: '109/1' }),
      place({ lat: 47.025, lng: 28.8193, street: 'Strada Alexei Șciusev', housenumber: '109/1' }),
      place({ lat: 47.066, lng: 28.613, street: 'Strada Alexei Mateevici', housenumber: '109/1', city: 'Scoreni' }),
    ]);
    expect(m.byAddress('str. Alexei Mateevici 109/1')).toMatchObject({ lat: 47.0217, lng: 28.8181, how: 'osm:address' });
    expect(m.byAddress('str. Alexei Mateevici 109')).toBeNull();
  });

  it('address: the same number on two far-apart stretches → no answer (Calea Ieșilor 8)', () => {
    const m = new OsmMatcher([
      place({ lat: 47.0363, lng: 28.8229, street: 'Strada Calea Iesilor', housenumber: '8' }),
      place({ lat: 47.0394, lng: 28.8039, street: 'Strada Calea Ieșilor', housenumber: '8' }),
    ]);
    expect(m.byAddress('str. Calea Ieșilor 8')).toBeNull();
  });

  it('address words around the street (a district, a repeat) do not stop a match', () => {
    const m = new OsmMatcher([place({ lat: 46.9828, lng: 28.865, street: 'Bulevardul Dacia', housenumber: '41' })]);
    expect(m.match('Botanica', 'Botanica, bul. Dacia, 41, Botanica, bul. Dacia, 41')).toMatchObject({ how: 'osm:address', lat: 46.9828 });
  });
});

describe('VenueBook with OpenStreetMap', () => {
  const matcher = new OsmMatcher([place({ lat: 47.0221, lng: 28.8291, names: ['Skal'] })]);

  it('an unknown venue found in OSM is placed (written to the DB) and used', async () => {
    const db = new FakeDb();
    const logs: string[] = [];
    const book = new VenueBook(db, { matcher, log: (l) => logs.push(l) });
    expect(await book.locate('Club Skal', 'str. 31 August 1989 117/1')).toEqual({ lat: 47.0221, lng: 28.8291 });
    expect(db.placed).toEqual([{ key: 'club skal', lat: 47.0221, lng: 28.8291, how: 'osm:name' }]);
    expect(logs).toEqual(['placed "Club Skal, str. 31 August 1989 117/1" at 47.0221,28.8291 (OpenStreetMap name: Skal)']);
    // Looked up once per run.
    await book.locate('Club Skal', 'str. 31 August 1989 117/1');
    expect(db.placed).toHaveLength(1);
  });

  it('a dry run uses the point but writes nothing', async () => {
    const db = new FakeDb();
    const logs: string[] = [];
    const book = new VenueBook(db, { matcher, dryRun: true, log: (l) => logs.push(l) });
    expect(await book.locate('Club Skal', null)).toEqual({ lat: 47.0221, lng: 28.8291 });
    expect(db.placed).toEqual([]);
    expect(logs[0]).toMatch(/^would place "Club Skal"/);
  });

  it("the owner's point wins; OSM is not consulted", async () => {
    const db = new FakeDb();
    db.venues.set('club skal', { label: 'Club Skal', lat: 47.03, lng: 28.83 });
    expect(await new VenueBook(db, { matcher }).locate('Club Skal', null)).toEqual({ lat: 47.03, lng: 28.83 });
    expect(db.placed).toEqual([]);
  });

  it('no match, or no matcher → not placed', async () => {
    const db = new FakeDb();
    expect(await new VenueBook(db, { matcher }).locate('Nowhere Hall', 'str. Inexistentă 1')).toBeNull();
    expect(await new VenueBook(db).locate('Club Skal', null)).toBeNull();
    expect(db.placed).toEqual([]);
  });
});
