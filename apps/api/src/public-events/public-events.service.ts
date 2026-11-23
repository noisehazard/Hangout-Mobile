import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import {
  type Listing,
  type ListingList,
  type PublicEventCard,
  type PublicEventDetail,
  type PublicEventList,
} from '@hangout/shared';
import { parseAreaQuery } from '../common/area-query';
import { withSources } from '../common/event-sources';
import type { Claims } from '../auth/jwt-verifier';
import { type StorageUrls, storageUrls } from '../common/storage-url';
import { ENV, type Env } from '../config/env';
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

type ListingRow = {
  source_label: string;
  external_id: string;
  title: string;
  url: string;
  theme: string | null;
  location_name: string | null;
  starts_at: Date | string;
  ends_at: Date | string;
};

/** A plain https link with no credentials, or nothing (the listing is then left out). */
function listingUrl(url: string): string | null {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && !u.username && !u.password ? u.href : null;
  } catch {
    return null;
  }
}

function toListing(r: ListingRow): Listing | null {
  const url = listingUrl(r.url);
  if (!url) return null;
  return {
    id: `${r.source_label}:${r.external_id}`,
    source: r.source_label,
    title: r.title,
    url,
    vibe: r.theme,
    locationName: r.location_name,
    startsAt: iso(r.starts_at),
    endsAt: iso(r.ends_at),
  };
}

/** A photo URL that isn't this project's event-photos URL comes out as null. */
function toCard(r: Row, urls: StorageUrls): PublicEventCard {
  return {
    id: r.id,
    title: r.title,
    vibe: r.theme,
    photoUrl: urls.photo(r.photo_url),
    latitude: Number(r.latitude),
    longitude: Number(r.longitude),
    startsAt: iso(r.starts_at),
    endsAt: iso(r.ends_at),
    goingCount: Number(r.attendee_count),
    business: r.business ?? null,
    source: null, // filled in by withSources
  };
}

@Injectable()
export class PublicEventsService {
  private readonly urls: StorageUrls;

  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(ENV) env: Env,
  ) {
    this.urls = storageUrls(env.SUPABASE_URL);
  }

  async browse(claims: Claims, query: Record<string, unknown>): Promise<PublicEventList> {
    const { box: b, from, to, vibe } = parseAreaQuery(query);
    const { events, count } = await this.db.asCaller(claims, async (tx) => {
      const r = await tx.execute(sql`
        select * from public.browse_events(
          ${b.minLat}::double precision, ${b.minLng}::double precision,
          ${b.maxLat}::double precision, ${b.maxLng}::double precision,
          ${from ?? null}::timestamptz, ${to ?? null}::timestamptz, ${vibe ?? null}::text)`);
      const rows = r.rows as Row[];
      return { events: await withSources(tx, rows.map((x) => toCard(x, this.urls))), count: rows.length };
    });
    return { events, truncated: count === MAX_ROWS };
  }

  async detail(claims: Claims, id: string, token: string | undefined): Promise<PublicEventDetail> {
    const found = await this.db.asCaller(claims, async (tx) => {
      const r = await tx.execute(sql`select * from public.get_event_public(${id}::uuid, ${token ?? null}::uuid)`);
      const row = r.rows[0] as Row | undefined;
      if (!row) return undefined;
      const [card] = await withSources(tx, [toCard(row, this.urls)]);
      return { row, card: card! };
    });
    if (!found) throw new NotFoundException('This hangout is private or no longer exists');
    const { row, card } = found;
    return { ...card, description: row.description ?? '', visibility: row.visibility ?? 'public' };
  }

  async listings(claims: Claims): Promise<ListingList> {
    const rows = await this.db.asCaller(claims, async (tx) => {
      const r = await tx.execute(sql`select * from public.upcoming_listings()`);
      return r.rows as ListingRow[];
    });
    return { listings: rows.map(toListing).filter((l): l is Listing => l !== null) };
  }
}
