import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { type PublicEventCard, type PublicEventDetail, type PublicEventList } from '@hangout/shared';
import { parseAreaQuery } from '../common/area-query';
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

@Injectable()
export class PublicEventsService {
  constructor(@Inject(DbService) private readonly db: DbService) {}

  async browse(claims: Claims, query: Record<string, unknown>): Promise<PublicEventList> {
    const { box: b, from, to, vibe } = parseAreaQuery(query);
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
