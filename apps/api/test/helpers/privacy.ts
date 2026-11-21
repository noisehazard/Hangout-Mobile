import { type SQL, sql } from 'drizzle-orm';
import { expect } from 'vitest';
import { type SeededUser, seedDb } from './seed';

/** Query helpers and location assertions shared by the privacy suites. */

export type Row = Record<string, unknown>;

/** The true point every test event is created at (central Chișinău). */
export const TRUE_POINT = { lat: 47.0105, lng: 28.8638 } as const;

export async function query(user: SeededUser, q: SQL): Promise<Row[]> {
  return seedDb().asCaller(user.claims, async (tx) => (await tx.execute(q)).rows as Row[]);
}

export const nearby = (user: SeededUser) =>
  query(
    user,
    sql`select * from public.nearby_events(user_lat => ${TRUE_POINT.lat}, user_lng => ${TRUE_POINT.lng}, radius_m => 5000)`,
  );
export const nearbyIds = async (user: SeededUser) => (await nearby(user)).map((r) => r.id);
export const nearbyRow = async (user: SeededUser, eventId: string) => (await nearby(user)).find((r) => r.id === eventId);
export const getEvent = (user: SeededUser, eventId: string) =>
  query(user, sql`select * from public.get_event(p_event_id => ${eventId}::uuid)`);
export const listAttendees = (user: SeededUser, eventId: string) =>
  query(user, sql`select * from public.list_attendees(p_event_id => ${eventId}::uuid)`);
export const publicProfile = (user: SeededUser, profileId: string) =>
  query(user, sql`select * from public.get_public_profile(p_id => ${profileId}::uuid)`);

/** Great-circle distance in metres. */
export function distanceM(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

export function pointOf(row: Row): { lat: number; lng: number } {
  expect(typeof row.latitude).toBe('number');
  expect(typeof row.longitude).toBe('number');
  return { lat: row.latitude as number, lng: row.longitude as number };
}

/** The row must not carry the true point in any field, and its coordinates must be fuzzed. */
export function expectFuzzed(row: Row): void {
  const d = distanceM(pointOf(row), TRUE_POINT);
  expect(d).toBeGreaterThan(1);
  // Still roughly in the right place (the fuzz is about ±330 m per axis).
  expect(d).toBeLessThan(600);
  expect(row.approximate).toBe(true);
  for (const [key, value] of Object.entries(row)) {
    const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
    if (Number.isNaN(n)) continue;
    expect(Math.abs(n - TRUE_POINT.lat), `field ${key} carries the exact latitude`).toBeGreaterThan(1e-6);
    expect(Math.abs(n - TRUE_POINT.lng), `field ${key} carries the exact longitude`).toBeGreaterThan(1e-6);
  }
}

/**
 * Like expectFuzzed, for rows that have no `approximate` flag because they are always fuzzed
 * (the logged-out readers): the point is moved, but not far, and no field carries the true one.
 */
export function expectFuzzedPoint(row: Row, truth: { lat: number; lng: number } = TRUE_POINT): void {
  const d = distanceM(pointOf(row), truth);
  expect(d).toBeGreaterThan(1);
  expect(d).toBeLessThan(600);
  for (const [key, value] of Object.entries(row)) {
    const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
    if (Number.isNaN(n)) continue;
    expect(Math.abs(n - truth.lat), `field ${key} carries the exact latitude`).toBeGreaterThan(1e-6);
    expect(Math.abs(n - truth.lng), `field ${key} carries the exact longitude`).toBeGreaterThan(1e-6);
  }
}

export function expectExact(row: Row): void {
  expect(distanceM(pointOf(row), TRUE_POINT)).toBeLessThan(0.01);
  expect(row.approximate).toBe(false);
}

/** First Postgres SQLSTATE in the error's cause chain, or a marker if the call succeeded. */
export async function pgCode(run: Promise<unknown>): Promise<unknown> {
  try {
    await run;
  } catch (e) {
    for (let cur: unknown = e; cur; cur = (cur as { cause?: unknown }).cause) {
      const code = (cur as { code?: unknown }).code;
      if (typeof code === 'string') return code;
    }
    return 'no pg code';
  }
  return 'resolved';
}
