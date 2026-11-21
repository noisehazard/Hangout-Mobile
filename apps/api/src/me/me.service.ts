import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { Me } from '@hangout/shared';
import { sql } from 'drizzle-orm';
import type { Claims } from '../auth/jwt-verifier';
import { type StorageUrls, storageUrls } from '../common/storage-url';
import { ENV, type Env } from '../config/env';
import { DbService } from '../db/db.service';

type ProfileRow = {
  id: string;
  handle: string | null;
  verified: boolean;
  is_admin: boolean;
  avatar_url: string | null;
};

@Injectable()
export class MeService {
  private readonly urls: StorageUrls;

  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(ENV) env: Env,
  ) {
    this.urls = storageUrls(env.SUPABASE_URL);
  }

  /** The caller's own profile row, read as the caller. */
  async getMe(claims: Claims): Promise<Me> {
    const row = await this.db.asCaller(claims, async (tx) => {
      const r = await tx.execute(
        sql`select id, handle, verified, is_admin, avatar_url from public.profiles where id = auth.uid()`,
      );
      return r.rows[0] as ProfileRow | undefined;
    });
    if (!row) throw new NotFoundException('Profile not found');
    return {
      id: row.id,
      handle: row.handle,
      verified: row.verified,
      isAdmin: row.is_admin,
      avatarUrl: this.urls.avatar(row.avatar_url),
      isAnonymous: claims.isAnonymous,
    };
  }

  /** Deletes the caller's account; everything they own cascades from auth.users. */
  async deleteMe(claims: Claims): Promise<void> {
    await this.db.asCaller(claims, (tx) => tx.execute(sql`select public.delete_my_account()`));
  }
}
