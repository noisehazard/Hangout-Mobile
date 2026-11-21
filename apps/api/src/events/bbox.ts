import type { BBox } from '@hangout/shared';

export const MAX_RADIUS_M = 50_000;
const EARTH_RADIUS_M = 6_371_000;
const rad = (d: number) => (d * Math.PI) / 180;

/** Great-circle distance in metres. */
export function distanceM(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** The circle around a box's midpoint that reaches its farthest corner, capped at 50 km. */
export function bboxToCircle(b: BBox): { lat: number; lng: number; radiusM: number; clamped: boolean } {
  const centre = { lat: (b.minLat + b.maxLat) / 2, lng: (b.minLng + b.maxLng) / 2 };
  const corners = [
    { lat: b.minLat, lng: b.minLng },
    { lat: b.minLat, lng: b.maxLng },
    { lat: b.maxLat, lng: b.minLng },
    { lat: b.maxLat, lng: b.maxLng },
  ];
  const farthest = Math.ceil(Math.max(...corners.map((c) => distanceM(centre, c))));
  const clamped = farthest > MAX_RADIUS_M;
  return { ...centre, radiusM: clamped ? MAX_RADIUS_M : farthest, clamped };
}
