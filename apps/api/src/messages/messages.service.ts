import { BadRequestException, ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { type Message, MessageInputSchema } from '@hangout/shared';
import type { Claims } from '../auth/jwt-verifier';
import { type StorageUrls, storageUrls } from '../common/storage-url';
import { ENV, type Env } from '../config/env';
import { DbService } from '../db/db.service';
import { pgErrorCode } from '../db/pg-errors';

const PAGE = 50;
const BeforeSchema = z.iso.datetime({ offset: true });

type Row = { id: string; body: string; created_at: Date | string; profile_id: string; handle: string | null; avatar_url: string | null };

/** An avatar URL that isn't this project's avatars URL comes out as null. */
function toMessage(r: Row, urls: StorageUrls): Message {
  return {
    id: r.id,
    body: r.body,
    createdAt: new Date(r.created_at).toISOString(),
    author: { id: r.profile_id, handle: r.handle, avatarUrl: urls.avatar(r.avatar_url) },
  };
}

@Injectable()
export class MessagesService {
  private readonly urls: StorageUrls;

  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(ENV) env: Env,
  ) {
    this.urls = storageUrls(env.SUPABASE_URL);
  }

  /**
   * Newest 50 at or before `before` (default now), oldest first. Row-level security hides what the caller may not see.
   * Inclusive cursor: `createdAt` is millisecond-truncated but stored in microseconds, so the page repeats the cursor
   * message and any others in the same millisecond; clients de-duplicate by id.
   */
  async list(claims: Claims, eventId: string, before: unknown): Promise<{ messages: Message[] }> {
    let cutoff: string | null = null;
    if (before !== undefined) {
      const r = BeforeSchema.safeParse(before);
      if (!r.success) throw new BadRequestException('before must be an ISO date-time with an offset');
      cutoff = r.data;
    }
    const rows = await this.db.asCaller(claims, async (tx) => {
      const r = await tx.execute(sql`
        select m.id, m.body, m.created_at, m.profile_id, p.handle, p.avatar_url
        from public.messages m
        join public.profiles p on p.id = m.profile_id
        where m.event_id = ${eventId}::uuid
          and date_trunc('milliseconds', m.created_at) <= coalesce(${cutoff}::timestamptz, now())
        order by m.created_at desc, m.id desc
        limit ${PAGE}`);
      return r.rows as Row[];
    });
    return { messages: rows.reverse().map((m) => toMessage(m, this.urls)) };
  }

  async send(claims: Claims, eventId: string, body: unknown): Promise<Message> {
    const r = MessageInputSchema.safeParse(body);
    if (!r.success) throw new BadRequestException(r.error.issues[0]?.message ?? 'Invalid request body');
    return this.db.asCaller(claims, async (tx) => {
      let row: Row;
      try {
        const res = await tx.execute(sql`
          with ins as (
            insert into public.messages (event_id, profile_id, body)
            values (${eventId}::uuid, auth.uid(), ${r.data.body})
            returning id, body, created_at, profile_id
          )
          select ins.id, ins.body, ins.created_at, ins.profile_id, p.handle, p.avatar_url
          from ins join public.profiles p on p.id = ins.profile_id`);
        row = res.rows[0] as Row;
      } catch (e) {
        // Only the row-level-security refusal on this insert becomes a 403; the rethrow rolls back.
        if (pgErrorCode(e) === '42501') throw new ForbiddenException('Join this hangout to chat');
        throw e;
      }
      return toMessage(row, this.urls);
    });
  }
}
