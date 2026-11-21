import type { BBox } from '@hangout/shared';

export type LatLng = { lat: number; lng: number };

/** Chișinău, the default centre when there is no location and no place search. */
export const DEFAULT_CENTER: LatLng = { lat: 47.0105, lng: 28.8638 };

export function distanceKm(a: LatLng, b: LatLng): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** "~0.4 km" under 10 km, whole kilometres beyond. */
export function formatDistance(km: number): string {
  return km < 10 ? `~${km.toFixed(1)} km` : `~${Math.round(km)} km`;
}

/** A box about `km` from the centre each way, for when no map is on screen (the phone list view). */
export function bboxAround(c: LatLng, km = 8): BBox {
  const dLat = km / 111;
  const dLng = Math.min(180, dLat / Math.max(0.01, Math.cos((c.lat * Math.PI) / 180)));
  return {
    minLat: Math.max(-90, c.lat - dLat),
    maxLat: Math.min(90, c.lat + dLat),
    minLng: Math.max(-180, c.lng - dLng),
    maxLng: Math.min(180, c.lng + dLng),
  };
}

const wrapLng =(lng: number) => ((((lng + 180) % 360) + 360) % 360) - 180;

/**
 * Turns a Leaflet view (whose longitudes keep growing as you pan round the world) into an API bbox: latitudes
 * clamped, longitudes wrapped into [-180, 180]. A view that straddles the antimeridian or covers the whole world
 * becomes full width, which the API accepts (it caps the radius and reports `truncated`).
 */
export function normalizeBounds(b: { south: number; west: number; north: number; east: number }): BBox {
  const minLat = Math.max(-90, Math.min(90, b.south));
  const maxLat = Math.max(-90, Math.min(90, b.north));
  if (b.east - b.west >= 360) return { minLat, minLng: -180, maxLat, maxLng: 180 };
  const west = wrapLng(b.west);
  const east = wrapLng(b.east);
  if (west > east) return { minLat, minLng: -180, maxLat, maxLng: 180 };
  return { minLat, minLng: west, maxLat, maxLng: east };
}
