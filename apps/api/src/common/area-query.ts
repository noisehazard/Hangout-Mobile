import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';
import { BBoxSchema, type BBox } from '@hangout/shared';

const num = z.string().trim().min(1).pipe(z.coerce.number());
const QuerySchema = z.object({
  minLat: num,
  minLng: num,
  maxLat: num,
  maxLng: num,
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
  vibe: z.string().max(40).optional(),
});

export type AreaQuery = {
  box: BBox;
  /** True when the requested area was widened (antimeridian or world-wide views). */
  clamped: boolean;
  from?: string;
  to?: string;
  vibe?: string;
};

const clampLat = (v: number) => Math.min(90, Math.max(-90, v));

/**
 * Parses the shared `minLat..maxLng, from, to, vibe` map query. Leaflet can report longitudes
 * beyond +-180 when a view crosses the antimeridian; those (and spans of 360+) become the full
 * world width and set `clamped`, never an error. An inverted box inside +-180 is a 400.
 */
export function parseAreaQuery(query: Record<string, unknown>): AreaQuery {
  const q = QuerySchema.safeParse(query);
  if (!q.success) throw new BadRequestException('Invalid query');
  const { from, to, vibe, ...raw } = q.data;
  const outside = [raw.minLng, raw.maxLng].some((l) => l < -180 || l > 180);
  const wide = raw.maxLng - raw.minLng >= 360;
  const clamped = outside || wide;
  const bbox = BBoxSchema.safeParse({
    minLat: clampLat(raw.minLat),
    maxLat: clampLat(raw.maxLat),
    minLng: clamped ? -180 : raw.minLng,
    maxLng: clamped ? 180 : raw.maxLng,
  });
  if (!bbox.success) throw new BadRequestException(bbox.error.issues[0]?.message ?? 'Invalid area');
  return { box: bbox.data, clamped, from, to, vibe };
}
