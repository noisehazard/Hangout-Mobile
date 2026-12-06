import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { type PublicProfile, ReportInputSchema } from '@hangout/shared';
import { pgErrorCode } from '../db/pg-errors';
import type { Claims } from '../auth/jwt-verifier';
import { type StorageUrls, storageUrls } from '../common/storage-url';
import { ENV, type Env } from '../config/env';
import { DbService } from '../db/db.service';
import { type ProfileRow, toPublicProfile, toUserHangout, type UserHangoutRow } from './users.mappers';

export const PROFILE_NOT_FOUND = "This profile isn't available.";

@Injectable()
export class UsersService {
  private readonly urls: StorageUrls;

  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(ENV) env: Env,
  ) {
    this.urls = storageUrls(env.SUPABASE_URL);
  }

  /** No row means the person does not exist or blocked the caller: both are a 404. */
  async profile(claims: Claims, id: string): Promise<PublicProfile> {
    const found = await this.db.asCaller(claims, async (tx) => {
      const r = await tx.execute(sql`select * from public.get_public_profile(${id}::uuid)`);
      const row = r.rows[0] as ProfileRow | undefined;
      if (!row || row.relationship === 'i_blocked') return { row, hangouts: [] as UserHangoutRow[] };
      const h = await tx.execute(sql`select * from public.list_user_hangouts(${id}::uuid)`);
      return { row, hangouts: h.rows as UserHangoutRow[] };
    });
    if (!found.row) throw new NotFoundException(PROFILE_NOT_FOUND);
    return toPublicProfile(found.row, this.urls, found.hangouts.map(toUserHangout));
  }

  async setBlocked(claims: Claims, id: string, on: boolean): Promise<void> {
    try {
      await this.db.asCaller(claims, (tx) =>
        on
          ? tx.execute(sql`select public.block_user(p_target => ${id}::uuid)`)
          : tx.execute(sql`select public.unblock_user(p_target => ${id}::uuid)`),
      );
    } catch (e) {
      // foreign_key_violation: there is no such profile to block
      if (pgErrorCode(e) === '23503') throw new NotFoundException(PROFILE_NOT_FOUND);
      throw e;
    }
  }

  async report(claims: Claims, body: unknown): Promise<void> {
    const r = ReportInputSchema.safeParse(body);
    if (!r.success) throw new BadRequestException(r.error.issues[0]?.message ?? 'Invalid request body');
    await this.db.asCaller(claims, (tx) =>
      tx.execute(
        sql`select public.submit_report(p_target_type => ${r.data.targetType}, p_target_id => ${r.data.targetId}::uuid, p_reason => ${r.data.reason})`,
      ),
    );
  }
}
