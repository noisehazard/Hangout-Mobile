import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { type EventCard, type EventDetail, type EventList, type Person } from '@hangout/shared';
import { parseAreaQuery } from '../common/area-query';
import type { Claims } from '../auth/jwt-verifier';
import { type CallerTx, DbService } from '../db/db.service';
import { bboxToCircle, distanceM } from './bbox';
import { type EventRow, toEventCard, toEventDetail } from './events.mappers';

const MAX_ROWS = 100;
export const NOT_FOUND = 'This hangout is private or no longer exists';

type AttendeeRow = { profile_id: string; handle: string | null; avatar_url: string | null };

/** Host avatars for a set of cards, in one query (profiles are readable by signed-in users). */
async function avatarsFor(tx: CallerTx, hostIds: string[]): Promise<Map<string, string | null>> {
  const ids = [...new Set(hostIds)];
  if (ids.length === 0) return new Map();
  const r = await tx.execute(
    sql`select id, avatar_url from public.profiles where id in (${sql.join(
      ids.map((i) => sql`${i}::uuid`),
      sql`, `,
    )})`,
  );
  return new Map((r.rows as { id: string; avatar_url: string | null }[]).map((p) => [p.id, p.avatar_url]));
}

async function toCards(tx: CallerTx, rows: EventRow[]): Promise<EventCard[]> {
  const avatars = await avatarsFor(
    tx,
    rows.map((r) => r.host_id),
  );
  return rows.map((r) => toEventCard(r, avatars.get(r.host_id) ?? null));
}

@Injectable()
export class EventsService {
  constructor(@Inject(DbService) private readonly db: DbService) {}

  async discover(claims: Claims, query: Record<string, unknown>): Promise<EventList> {
    const { box: b, clamped, from, to, vibe } = parseAreaQuery(query);
    const c = bboxToCircle(b);
    const fromMs = from ? Date.parse(from) : null;
    const toMs = to ? Date.parse(to) : null;
    const centre = { lat: c.lat, lng: c.lng };

    return this.db.asCaller(claims, async (tx) => {
      const res = await tx.execute(
        sql`select * from public.nearby_events(${c.lat}::double precision, ${c.lng}::double precision, ${c.radiusM}::int)`,
      );
      const now = Date.now();
      const kept = (res.rows as EventRow[])
        .map((r) => ({
          r,
          lat: Number(r.latitude),
          lng: Number(r.longitude),
          start: new Date(r.starts_at).getTime(),
          end: new Date(r.ends_at).getTime(),
        }))
        .filter(
          (x) =>
            x.lat >= b.minLat &&
            x.lat <= b.maxLat &&
            x.lng >= b.minLng &&
            x.lng <= b.maxLng &&
            (fromMs === null || x.end > fromMs) &&
            (toMs === null || x.start < toMs) &&
            (vibe === undefined || x.r.theme === vibe),
        )
        .map((x) => ({ ...x, live: x.start <= now && x.end > now, dist: distanceM(centre, x) }))
        .sort((a, z) => Number(z.live) - Number(a.live) || a.start - z.start || a.dist - z.dist);
      const page = kept.slice(0, MAX_ROWS).map((x) => x.r);
      return { events: await toCards(tx, page), truncated: c.clamped || clamped || kept.length > MAX_ROWS };
    });
  }

  async detail(claims: Claims, id: string, token: string | undefined): Promise<EventDetail> {
    return this.db.asCaller(claims, async (tx) => {
      const res = token
        ? await tx.execute(sql`select * from public.get_event_by_link(${id}::uuid, ${token}::uuid)`)
        : await tx.execute(sql`select * from public.get_event(${id}::uuid)`);
      const row = res.rows[0] as EventRow | undefined;
      if (!row) throw new NotFoundException(NOT_FOUND);
      const isHost = claims.sub !== null && row.host_id === claims.sub;
      const avatars = await avatarsFor(tx, [row.host_id]);
      const att = await tx.execute(sql`select * from public.list_attendees(${id}::uuid)`);
      const attendees: Person[] = (att.rows as AttendeeRow[]).map((a) => ({
        id: a.profile_id,
        handle: a.handle,
        avatarUrl: a.avatar_url,
      }));
      let linkToken: string | null = null;
      if (isHost) {
        const t = await tx.execute(sql`select public.my_event_link_token(${id}::uuid) as t`);
        linkToken = (t.rows[0] as { t: string | null } | undefined)?.t ?? null;
      }
      return toEventDetail(row, avatars.get(row.host_id) ?? null, attendees, claims.sub, linkToken);
    });
  }

  async mine(claims: Claims): Promise<EventList> {
    return this.db.asCaller(claims, async (tx) => {
      const res = await tx.execute(sql`select * from public.my_events()`);
      return { events: await toCards(tx, res.rows as EventRow[]), truncated: false };
    });
  }
}
