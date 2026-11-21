import { describe, expect, it } from 'vitest';
import { bboxToCircle, MAX_RADIUS_M } from './bbox';

describe('bboxToCircle', () => {
  it('turns a small Chisinau box into a circle under the cap', () => {
    const c = bboxToCircle({ minLat: 46.99, minLng: 28.84, maxLat: 47.03, maxLng: 28.89 });
    expect(c.lat).toBeCloseTo(47.01, 6);
    expect(c.lng).toBeCloseTo(28.865, 6);
    expect(c.radiusM).toBeGreaterThan(2000);
    expect(c.radiusM).toBeLessThan(50_000);
    expect(Number.isInteger(c.radiusM)).toBe(true);
    expect(c.clamped).toBe(false);
  });

  it('caps a very wide box at 50 km and says so', () => {
    const c = bboxToCircle({ minLat: 30, minLng: -10, maxLat: 60, maxLng: 40 });
    expect(c.radiusM).toBe(MAX_RADIUS_M);
    expect(c.radiusM).toBe(50_000);
    expect(c.clamped).toBe(true);
  });
});
