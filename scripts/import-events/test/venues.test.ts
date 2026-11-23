import { describe, expect, it } from 'vitest';
import { VenueBook, venueKey } from '../src/venues.js';
import { FakeDb } from './fakes.js';

// Coordinates here are test values only; the real list is filled in by the owner.
describe('venueKey', () => {
  it('keys by venue, labels "<venue>, <street>"', () => {
    expect(venueKey('Sala cu Orgă', 'str. Mitropolit Varlaam 81')).toEqual({
      key: 'sala cu orga',
      label: 'Sala cu Orgă, str. Mitropolit Varlaam 81',
    });
  });
  it('falls back to the street when there is no venue', () => {
    expect(venueKey(null, 'bd. Ştefan cel Mare 152')).toEqual({ key: 'bd stefan cel mare 152', label: 'bd. Ştefan cel Mare 152' });
  });
  it('ignores a placeholder street like Offline (any case)', () => {
    expect(venueKey('Jazz Club', 'Offline')).toEqual({ key: 'jazz club', label: 'Jazz Club' });
    expect(venueKey('Jazz Club', ' OFFLINE ')).toEqual({ key: 'jazz club', label: 'Jazz Club' });
  });
  it('does not repeat a street that is the same as the venue', () => {
    expect(venueKey('Botanica, bul. Dacia, 41', 'Botanica, bul. Dacia,  41')).toEqual({
      key: 'botanica bul dacia 41',
      label: 'Botanica, bul. Dacia, 41',
    });
  });
  it('is null when neither field names a place', () => {
    expect(venueKey(null, 'Offline')).toBeNull();
    expect(venueKey('  ', null)).toBeNull();
    expect(venueKey(null, null)).toBeNull();
  });
});

describe('VenueBook', () => {
  it('a known venue with coordinates is placed', async () => {
    const db = new FakeDb();
    db.venues.set('sala cu orga', { label: 'Sala cu Orgă', lat: 47.0, lng: 28.8 });
    expect(await new VenueBook(db).locate('Sala cu Orgă', 'str. Mitropolit Varlaam 81')).toEqual({ lat: 47.0, lng: 28.8 });
    expect(db.lookups).toEqual([
      { key: 'sala cu orga', label: 'Sala cu Orgă, str. Mitropolit Varlaam 81', record: true },
    ]);
  });

  it('an unknown venue is recorded and not placed', async () => {
    const db = new FakeDb();
    expect(await new VenueBook(db).locate('New Hall', null)).toBeNull();
    expect(db.venues.get('new hall')).toEqual({ label: 'New Hall', lat: null, lng: null });
  });

  it('a dry run looks up without recording', async () => {
    const db = new FakeDb();
    expect(await new VenueBook(db, { dryRun: true }).locate('New Hall', null)).toBeNull();
    expect(db.lookups).toEqual([{ key: 'new hall', label: 'New Hall', record: false }]);
    expect(db.venues.size).toBe(0);
  });

  it('an Offline street is keyed by the venue', async () => {
    const db = new FakeDb();
    await new VenueBook(db).locate('Jazz Club', 'Offline');
    expect(db.lookups[0]).toEqual({ key: 'jazz club', label: 'Jazz Club', record: true });
  });

  it('no usable venue or street: no lookup at all', async () => {
    const db = new FakeDb();
    expect(await new VenueBook(db).locate(null, 'Offline')).toBeNull();
    expect(db.lookups).toEqual([]);
  });

  it('a point outside 25 km is not used', async () => {
    const db = new FakeDb();
    db.venues.set('far', { label: 'Far', lat: 47.5, lng: 28.8 });
    expect(await new VenueBook(db).locate('Far', null)).toBeNull();
  });
});
