import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import {
  type Friend,
  type FriendRequest,
  InviteFriendInputSchema,
  type Invite,
  SendFriendRequestInputSchema,
} from '@hangout/shared';
import type { Claims } from '../auth/jwt-verifier';
import { type StorageUrls, storageUrls } from '../common/storage-url';
import { ENV, type Env } from '../config/env';
import { DbService } from '../db/db.service';
import {
  type FriendRow,
  type InviteRow,
  type RequestRow,
  toFriends,
  toInvite,
  toRequest,
} from './friends.mappers';

@Injectable()
export class FriendsService {
  private readonly urls: StorageUrls;

  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(ENV) env: Env,
  ) {
    this.urls = storageUrls(env.SUPABASE_URL);
  }

  async list(claims: Claims): Promise<{ friends: Friend[] }> {
    const { rows, close } = await this.db.asCaller(claims, async (tx) => {
      const f = await tx.execute(sql`select * from public.list_friends()`);
      const c = await tx.execute(sql`select friend_id from public.list_close_friend_ids()`);
      return { rows: f.rows as FriendRow[], close: c.rows as { friend_id: string }[] };
    });
    return { friends: toFriends(rows, new Set(close.map((c) => c.friend_id)), this.urls) };
  }

  async requests(claims: Claims): Promise<{ requests: FriendRequest[] }> {
    const rows = await this.db.asCaller(claims, async (tx) => {
      const r = await tx.execute(sql`select * from public.list_friend_requests()`);
      return r.rows as RequestRow[];
    });
    return { requests: rows.map((r) => toRequest(r, this.urls)) };
  }

  async sendRequest(claims: Claims, body: unknown): Promise<void> {
    const r = SendFriendRequestInputSchema.safeParse(body);
    if (!r.success) throw new BadRequestException(r.error.issues[0]?.message ?? 'Invalid request body');
    await this.db.asCaller(claims, (tx) => tx.execute(sql`select public.send_friend_request(p_handle => ${r.data.handle})`));
  }

  async respondRequest(claims: Claims, id: string, accept: boolean): Promise<void> {
    await this.db.asCaller(claims, (tx) =>
      tx.execute(sql`select public.respond_friend_request(p_request_id => ${id}::uuid, p_accept => ${accept})`),
    );
  }

  async remove(claims: Claims, friendId: string): Promise<void> {
    await this.db.asCaller(claims, (tx) => tx.execute(sql`select public.remove_friend(p_friend_id => ${friendId}::uuid)`));
  }

  async setClose(claims: Claims, friendId: string, on: boolean): Promise<void> {
    await this.db.asCaller(claims, (tx) =>
      on
        ? tx.execute(sql`select public.add_close_friend(p_friend_id => ${friendId}::uuid)`)
        : tx.execute(sql`select public.remove_close_friend(p_friend_id => ${friendId}::uuid)`),
    );
  }

  async invites(claims: Claims): Promise<{ invites: Invite[] }> {
    const rows = await this.db.asCaller(claims, async (tx) => {
      const r = await tx.execute(sql`select * from public.list_my_invites()`);
      return r.rows as InviteRow[];
    });
    return { invites: rows.map(toInvite) };
  }

  async respondInvite(claims: Claims, id: string, accept: boolean): Promise<void> {
    await this.db.asCaller(claims, (tx) =>
      tx.execute(sql`select public.respond_invite(p_invite_id => ${id}::uuid, p_accept => ${accept})`),
    );
  }

  async inviteFriend(claims: Claims, eventId: string, body: unknown): Promise<void> {
    const r = InviteFriendInputSchema.safeParse(body);
    if (!r.success) throw new BadRequestException(r.error.issues[0]?.message ?? 'Invalid request body');
    await this.db.asCaller(claims, (tx) =>
      tx.execute(sql`select public.invite_friend(p_event_id => ${eventId}::uuid, p_friend_id => ${r.data.friendId}::uuid)`),
    );
  }
}
