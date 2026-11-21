import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { BBoxSchema, type PublicEventCard, type PublicEventDetail, type PublicEventList } from '@hangout/shared';
import type { Claims } from '../auth/jwt-verifier';
import { DbService } from '../db/db.service';

const MAX_ROWS = 100;

type Row = {
  id: string;
  title: string;
  theme: string | null;
  photo_url: string | null;
  latitude: number | string;
  longitude: number | string;
  starts_at: Date | string;
  ends_at: Date | string;
  attendee_count: number | string;
  business: { name: string; verified: boolean } | null;
  description?: string;
  visibility?: 'public' | 'friends' | 'private';
};

const iso = (v: Date | string) => new Date(v).toISOString();

function toCard(r: Row): PublicEventCard {
  return {
    id: r.id,
    title: r.title,
    vibe: r.theme,
    photoUrl: r.photo_url,
    latitude: Number(r.latitude),
    longitude: Number(r.longitude),
    startsAt: iso(r.starts_at),
    endsAt: iso(r.ends_at),
    goingCount: Number(r.attendee_count),
    business: r.business ?? null,
  };
}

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

@Injectable()
export class PublicEventsService {
  constructor(@Inject(DbService) private readonly db: DbService) {}

  async browse(claims: Claims, query: Record<string, unknown>): Promise<PublicEventList> {
    const q = QuerySchema.safeParse(query);
    if (!q.success) throw new BadRequestException('Invalid query');
    const { from, to, vibe, ...box } = q.data;
    const bbox = BBoxSchema.safeParse(box);
    if (!bbox.success) throw new BadRequestException(bbox.error.issues[0]?.message ?? 'Invalid area');
    const b = bbox.data;
    const rows = await this.db.asCaller(claims, async (tx) => {
      const r = await tx.execute(sql`
        select * from public.browse_events(
          ${b.minLat}::double precision, ${b.minLng}::double precision,
          ${b.maxLat}::double precision, ${b.maxLng}::double precision,
          ${from ?? null}::timestamptz, ${to ?? null}::timestamptz, ${vibe ?? null}::text)`);
      return r.rows as Row[];
    });
    return { events: rows.map(toCard), truncated: rows.length === MAX_ROWS };
  }

  async detail(claims: Claims, id: string, token: string | undefined): Promise<PublicEventDetail> {
    const row = await this.db.asCaller(claims, async (tx) => {
      const r = await tx.execute(sql`select * from public.get_event_public(${id}::uuid, ${token ?? null}::uuid)`);
      return r.rows[0] as Row | undefined;
    });
    if (!row) throw new NotFoundException('This hangout is private or no longer exists');
    return { ...toCard(row), description: row.description ?? '', visibility: row.visibility ?? 'public' };
  }
}
