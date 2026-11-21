import { describe, expect, it } from 'vitest';

import { distanceKm, formatDistance, normalizeBounds } from './geo';

describe('geo', () => {
  it('measures and formats distance', () => {
    const d = distanceKm({ lat: 47.0105, lng: 28.8638 }, { lat: 47.0205, lng: 28.8638 });
    expect(d).toBeGreaterThan(1.1);
    expect(d).toBeLessThan(1.12);
    expect(formatDistance(0.43)).toBe('~0.4 km');
    expect(formatDistance(12.6)).toBe('~13 km');
  });

  it('keeps a normal view as is and clamps latitude', () => {
    expect(normalizeBounds({ south: -95, west: 28, north: 47, east: 29 })).toEqual({
      minLat: -90,
      minLng: 28,
      maxLat: 47,
      maxLng: 29,
    });
  });

  it('wraps a view panned past the antimeridian back into range', () => {
    expect(normalizeBounds({ south: 10, west: 190, north: 20, east: 200 })).toEqual({
      minLat: 10,
      minLng: -170,
      maxLat: 20,
      maxLng: -160,
    });
  });

  it('uses full width for a view that straddles the antimeridian or spans the world', () => {
    expect(normalizeBounds({ south: 10, west: 170, north: 20, east: 190 })).toMatchObject({
      minLng: -180,
      maxLng: 180,
    });
    expect(normalizeBounds({ south: -60, west: -400, north: 60, east: 400 })).toMatchObject({
      minLng: -180,
      maxLng: 180,
    });
  });
});
