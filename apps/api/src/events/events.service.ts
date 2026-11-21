import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  type EventCard,
  type EventDetail,
  type EventInput,
  EventInputSchema,
  type EventList,
  type Person,
} from '@hangout/shared';
import { parseAreaQuery } from '../common/area-query';
import type { Claims } from '../auth/jwt-verifier';
import { ENV, type Env } from '../config/env';
import { type CallerTx, DbService } from '../db/db.service';
import { bboxToCircle, distanceM } from './bbox';
import { type EventRow, toEventCard, toEventDetail } from './events.mappers';

const MAX_ROWS = 100;
const BAD_PHOTO = 'Use a photo uploaded to Hangout';
const JoinBodySchema = z.object({ k: z.uuid().optional() }).default({});
const DuplicateBodySchema = z.object({ startsAt: z.iso.datetime({ offset: true }) });

/** Spaces and control characters (the URL parser silently strips tabs and newlines). */
function hasControlOrSpace(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c <= 0x20 || c === 0x7f) return true;
  }
  return false;
}

function parseBody<T>(schema: z.ZodType<T>, body: unknown): T {
  const r = schema.safeParse(body);
  if (!r.success) throw new BadRequestException(r.error.issues[0]?.message ?? 'Invalid request body');
  return r.data;
}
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
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** Parses an event body and checks `photoUrl` points at this project's event-photos bucket. */
  private parseInput(body: unknown): EventInput {
    // The schema's URL parsing trims and strips tabs/newlines, so look at the raw value first.
    const rawPhoto = (body as { photoUrl?: unknown } | null)?.photoUrl;
    if (typeof rawPhoto === 'string' && hasControlOrSpace(rawPhoto)) throw new BadRequestException(BAD_PHOTO);
    const input = parseBody(EventInputSchema, body);
    if (input.photoUrl !== null) {
      const href = this.photoHref(input.photoUrl);
      if (!href) throw new BadRequestException(BAD_PHOTO);
      return { ...input, photoUrl: href };
    }
    return input;
  }

  /**
   * The photo's normalized URL if it is a plain file under this project's event-photos bucket,
   * else null. Checked on the raw string, because `new URL()` would silently resolve `..`.
   */
  private photoHref(raw: string): string | null {
    if (hasControlOrSpace(raw)) return null;
    let origin: string;
    let url: URL;
    try {
      origin = new URL(this.env.SUPABASE_URL).origin;
      url = new URL(raw);
    } catch {
      return null;
    }
    if (url.origin !== origin || !raw.startsWith(`${origin}/`)) return null;
    const path = raw.slice(origin.length);
    if (/[\\?#]|%2f|%5c/i.test(path)) return null;
    let segments: string[];
    try {
      segments = path.split('/').map((p) => decodeURIComponent(p));
    } catch {
      return null;
    }
    if (segments.some((p) => p === '.' || p === '..' || p.includes('/') || p.includes('\\'))) return null;
    const prefix = '/storage/v1/object/public/event-photos/';
    const decoded = segments.join('/');
    if (!decoded.startsWith(prefix) || decoded.length === prefix.length) return null;
    // The stored value must be exactly what was validated.
    return url.href === raw ? url.href : null;
  }

  async create(claims: Claims, body: unknown): Promise<string> {
    const e = this.parseInput(body);
    return this.db.asCaller(claims, async (tx) => {
      const r = await tx.execute(sql`
        select public.create_event(
          p_title => ${e.title},
          p_description => ${e.description},
          p_theme => ${e.vibe},
          p_lat => ${e.latitude}::double precision,
          p_lng => ${e.longitude}::double precision,
          p_open_to_strangers => true,
          p_starts_at => ${e.startsAt}::timestamptz,
          p_ends_at => ${e.endsAt}::timestamptz,
          p_location_name => ${e.locationName},
          p_photo_url => ${e.photoUrl},
          p_location_precision => ${e.precision},
          p_visibility => ${e.visibility}
        ) as id`);
      return (r.rows[0] as { id: string }).id;
    });
  }

  async update(claims: Claims, id: string, body: unknown): Promise<void> {
    const e = this.parseInput(body);
    await this.db.asCaller(claims, async (tx) => {
      // update_event silently affects zero rows for a non-host, so check ownership first.
      const own = await tx.execute(
        sql`select 1 from public.events where id = ${id}::uuid and host_id = auth.uid()`,
      );
      if (own.rows.length === 0) throw new NotFoundException(NOT_FOUND);
      await tx.execute(sql`
        select public.update_event(
          p_event_id => ${id}::uuid,
          p_title => ${e.title},
          p_description => ${e.description},
          p_theme => ${e.vibe},
          p_lat => ${e.latitude}::double precision,
          p_lng => ${e.longitude}::double precision,
          p_open_to_strangers => true,
          p_starts_at => ${e.startsAt}::timestamptz,
          p_ends_at => ${e.endsAt}::timestamptz,
          p_location_name => ${e.locationName},
          p_photo_url => ${e.photoUrl},
          p_location_precision => ${e.precision},
          p_visibility => ${e.visibility}
        )`);
    });
  }

  async remove(claims: Claims, id: string): Promise<void> {
    await this.db.asCaller(claims, async (tx) => {
      const r = await tx.execute(
        sql`delete from public.events where id = ${id}::uuid and host_id = auth.uid() returning id`,
      );
      if (r.rows.length === 0) throw new NotFoundException(NOT_FOUND);
    });
  }

  async join(claims: Claims, id: string, body: unknown): Promise<void> {
    const { k } = parseBody(JoinBodySchema, body);
    await this.db.asCaller(claims, (tx) =>
      k
        ? tx.execute(sql`select public.join_event_by_link(${id}::uuid, ${k}::uuid)`)
        : tx.execute(sql`select public.join_event(${id}::uuid)`),
    );
  }

  async leave(claims: Claims, id: string): Promise<void> {
    await this.db.asCaller(claims, (tx) => tx.execute(sql`select public.leave_event(${id}::uuid)`));
  }

  async duplicate(claims: Claims, id: string, body: unknown): Promise<string> {
    const { startsAt } = parseBody(DuplicateBodySchema, body);
    return this.db.asCaller(claims, async (tx) => {
      const r = await tx.execute(sql`select public.duplicate_event(${id}::uuid, ${startsAt}::timestamptz) as id`);
      return (r.rows[0] as { id: string }).id;
    });
  }

  async enableLink(claims: Claims, id: string): Promise<string> {
    return this.db.asCaller(claims, async (tx) => {
      const r = await tx.execute(sql`select public.enable_event_link(${id}::uuid) as token`);
      return (r.rows[0] as { token: string }).token;
    });
  }

  async disableLink(claims: Claims, id: string): Promise<void> {
    await this.db.asCaller(claims, (tx) => tx.execute(sql`select public.disable_event_link(${id}::uuid)`));
  }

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
