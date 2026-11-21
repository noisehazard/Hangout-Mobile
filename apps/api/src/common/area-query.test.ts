import { describe, expect, it } from 'vitest';
import { parseAreaQuery } from './area-query';

const q = (o: Record<string, string>) => ({ minLat: '1', maxLat: '2', minLng: '3', maxLng: '4', ...o });

describe('parseAreaQuery', () => {
  it('parses a normal box without clamping', () => {
    const r = parseAreaQuery({ ...q({}), vibe: 'Coffee', from: '2026-01-01T00:00:00Z' });
    expect(r.box).toEqual({ minLat: 1, maxLat: 2, minLng: 3, maxLng: 4 });
    expect(r.clamped).toBe(false);
    expect(r.vibe).toBe('Coffee');
    expect(r.from).toBe('2026-01-01T00:00:00Z');
  });

  it('widens longitudes outside +-180 (antimeridian views) to the full width and clamps', () => {
    for (const lng of [{ minLng: '170', maxLng: '190' }, { minLng: '-200', maxLng: '-170' }]) {
      const r = parseAreaQuery(q(lng));
      expect(r.box).toMatchObject({ minLng: -180, maxLng: 180 });
      expect(r.clamped).toBe(true);
    }
  });

  it('widens a span of 360 or more, and clamps latitude', () => {
    expect(parseAreaQuery(q({ minLng: '-180', maxLng: '180' })).clamped).toBe(true);
    const r = parseAreaQuery(q({ minLat: '-95', maxLat: '99' }));
    expect(r.box).toMatchObject({ minLat: -90, maxLat: 90 });
  });

  it('still rejects an inverted box inside +-180, bad numbers and bad dates', () => {
    expect(() => parseAreaQuery(q({ minLat: '5' }))).toThrow('Invalid area');
    expect(() => parseAreaQuery(q({ minLng: '30', maxLng: '4' }))).toThrow('Invalid area');
    expect(() => parseAreaQuery(q({ minLat: 'abc' }))).toThrow('Invalid query');
    expect(() => parseAreaQuery(q({ from: 'yesterday' }))).toThrow('Invalid query');
    expect(() => parseAreaQuery({})).toThrow('Invalid query');
  });
});
