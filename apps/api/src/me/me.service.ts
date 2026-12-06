import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { type BlockedUser, type Me, UpdateMeInputSchema } from '@hangout/shared';
import { sql } from 'drizzle-orm';
import type { Claims } from '../auth/jwt-verifier';
import { ownAvatarHref, type StorageUrls, storageUrls } from '../common/storage-url';
import { ENV, type Env } from '../config/env';
import { DbService } from '../db/db.service';
import { type BlockedRow, toBlocked } from '../users/users.mappers';

export const BAD_AVATAR = "That isn't a valid avatar";

type ProfileRow = {
  id: string;
  handle: string | null;
  verified: boolean;
  is_admin: boolean;
  avatar_url: string | null;
  bio: string | null;
};

@Injectable()
export class MeService {
  private readonly urls: StorageUrls;

  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(ENV) private readonly env: Env,
  ) {
    this.urls = storageUrls(env.SUPABASE_URL);
  }

  /** The caller's own profile row, read as the caller. */
  async getMe(claims: Claims): Promise<Me> {
    const row = await this.db.asCaller(claims, async (tx) => {
      const r = await tx.execute(
        sql`select id, handle, verified, is_admin, avatar_url, bio from public.profiles where id = auth.uid()`,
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
      bio: row.bio,
    };
  }

  /** Changes the handle, avatar and/or bio in one transaction, then returns the refreshed `Me`. */
  async updateMe(claims: Claims, body: unknown): Promise<Me> {
    // Check the raw avatar value first: the schema only knows "string or null".
    const rawAvatar = (body as { avatarUrl?: unknown } | null)?.avatarUrl;
    if (rawAvatar !== undefined && rawAvatar !== null) {
      if (typeof rawAvatar !== 'string' || !claims.sub || !ownAvatarHref(rawAvatar, this.env.SUPABASE_URL, claims.sub)) {
        throw new BadRequestException(BAD_AVATAR);
      }
    }
    const r = UpdateMeInputSchema.safeParse(body);
    if (!r.success) throw new BadRequestException(r.error.issues[0]?.message ?? 'Invalid request body');
    const { handle, avatarUrl, bio } = r.data;
    await this.db.asCaller(claims, async (tx) => {
      if (handle !== undefined) await tx.execute(sql`select public.set_handle(p_handle => ${handle})`);
      if (avatarUrl !== undefined) {
        await tx.execute(sql`update public.profiles set avatar_url = ${avatarUrl} where id = auth.uid()`);
      }
      // A trigger trims it and stores a blank bio as null.
      if (bio !== undefined) await tx.execute(sql`update public.profiles set bio = ${bio} where id = auth.uid()`);
    });
    return this.getMe(claims);
  }

  async blocked(claims: Claims): Promise<{ blocked: BlockedUser[] }> {
    const rows = await this.db.asCaller(claims, async (tx) => {
      const r = await tx.execute(sql`select * from public.list_blocked()`);
      return r.rows as BlockedRow[];
    });
    return { blocked: rows.map((r) => toBlocked(r, this.urls)) };
  }

  /** Deletes the caller's account; everything they own cascades from auth.users. */
  async deleteMe(claims: Claims): Promise<void> {
    await this.db.asCaller(claims, (tx) => tx.execute(sql`select public.delete_my_account()`));
  }
}
