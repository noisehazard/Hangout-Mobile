import { describe, expect, it } from 'vitest';

import { absoluteWhen, flyerParts, pinTimeLabel, whenLabel, whenRange } from './event-time';

const at = (d: number, h: number, m = 0) => new Date(2026, 10, d, h, m); // November 2026; the 21st is a Saturday
const iso = (d: Date) => d.toISOString();
const now = at(21, 15).getTime();

describe('whenLabel', () => {
  it('says happening now while it runs', () => {
    expect(whenLabel(iso(at(21, 14)), iso(at(21, 17)), now)).toBe('Happening now');
  });
  it('uses Today before 17:00 and Tonight after', () => {
    expect(whenLabel(iso(at(21, 16, 30)), iso(at(21, 18)), now)).toBe('Today 16:30');
    expect(whenLabel(iso(at(21, 19)), iso(at(21, 22)), now)).toBe('Tonight 19:00');
  });
  it('uses Tomorrow, then the weekday, then the date', () => {
    expect(whenLabel(iso(at(22, 8)), iso(at(22, 9)), now)).toBe('Tomorrow 08:00');
    expect(whenLabel(iso(at(25, 20)), iso(at(25, 22)), now)).toBe('Wed 20:00');
    expect(whenLabel(iso(at(30, 20)), iso(at(30, 22)), now)).toBe('Mon 30 Nov 20:00');
  });
});

describe('pinTimeLabel', () => {
  it('is short', () => {
    expect(pinTimeLabel(iso(at(21, 14)), iso(at(21, 17)), now)).toBe('Now');
    expect(pinTimeLabel(iso(at(21, 19)), iso(at(21, 22)), now)).toBe('19:00');
    expect(pinTimeLabel(iso(at(22, 8)), iso(at(22, 9)), now)).toBe('Tmrw');
    expect(pinTimeLabel(iso(at(25, 20)), iso(at(25, 22)), now)).toBe('Wed');
  });
});

describe('whenRange', () => {
  it('adds the end time, with its day when it ends on another day', () => {
    expect(whenRange(iso(at(21, 19)), iso(at(21, 22)), now)).toBe('Tonight 19:00 – 22:00');
    expect(whenRange(iso(at(21, 22)), iso(at(22, 2)), now)).toBe('Tonight 22:00 – Sun 02:00');
  });
  it('says until when while it runs', () => {
    expect(whenRange(iso(at(21, 14)), iso(at(21, 17)), now)).toBe('Happening now · until 17:00');
  });
});

describe('absoluteWhen', () => {
  it('formats a fixed date and time in the given zone (no relative words, safe for link previews)', () => {
    expect(absoluteWhen('2026-11-28T17:00:00.000Z', 'Europe/Chisinau')).toBe('Sat 28 Nov, 19:00');
    expect(absoluteWhen('2026-11-28T17:00:00.000Z', 'UTC')).toBe('Sat 28 Nov, 17:00');
  });
});

describe('flyerParts', () => {
  it('splits a start into a short weekday and a 24-hour time in the given zone', () => {
    expect(flyerParts('2026-12-12T17:30:00Z')).toEqual({ day: 'Sat', time: '19:30' });
    expect(flyerParts('2026-12-12T17:30:00Z', 'UTC')).toEqual({ day: 'Sat', time: '17:30' });
  });
});
