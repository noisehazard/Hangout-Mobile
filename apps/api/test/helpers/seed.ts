import { randomBytes } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { SignJWT } from 'jose';
import { Pool } from 'pg';
import { type Claims, JwtVerifier } from '../../src/auth/jwt-verifier';
import { createPool } from '../../src/db/db.module';
import { DbService } from '../../src/db/db.service';
import {
  assertLocalDatabase,
  LOCAL_JWT_SECRET,
  LOCAL_SUPABASE_URL,
  LOCAL_SUPERUSER_URL,
  localEnv,
} from './local-env';

/*
 * LOCAL-ONLY test data. Users are made through the local Auth server (so their tokens are real
 * Supabase-issued JWTs), everything else as the user through `DbService.asCaller` and the app's
 * own RPCs. The superuser connection only sets profile flags (admin, banned, handle) and cleans up.
 */

export type SeededUser = { id: string; handle: string; token: string; claims: Claims };

const LOCAL_AUTH_HOSTS = new Set(['127.0.0.1', 'localhost']);

function assertLocalAuth(url: string): void {
  const u = new URL(url);
  if (u.protocol !== 'http:' || !LOCAL_AUTH_HOSTS.has(u.hostname)) {
    throw new Error(`Refusing to seed: non-local Auth URL "${url}"`);
  }
}

let db: DbService | undefined;
let superuser: Pool | undefined;
const created = new Set<string>();

/** The DbService the seed helpers use (the API's own login, local only). */
export function seedDb(): DbService {
  if (!db) {
    const env = localEnv();
    assertLocalDatabase(env.DATABASE_URL);
    db = new DbService(createPool(env.DATABASE_URL));
  }
  return db;
}

function su(): Pool {
  if (!superuser) {
    assertLocalDatabase(LOCAL_SUPERUSER_URL);
    superuser = new Pool({ connectionString: LOCAL_SUPERUSER_URL, max: 2 });
  }
  return superuser;
}

/**
 * The local stack's anon / service-role API keys are HS256 JWTs signed with the CLI's
 * well-known local secret; minting them here keeps them out of the repo as literals.
 * They only work against the local stack.
 */
export function localApiKey(role: 'anon' | 'service_role'): Promise<string> {
  return new SignJWT({ iss: 'supabase-demo', role })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(new TextEncoder().encode(LOCAL_JWT_SECRET));
}

async function auth(path: string, init: { key: 'anon' | 'service_role'; body: unknown }): Promise<Record<string, unknown>> {
  const url = `${LOCAL_SUPABASE_URL}/auth/v1${path}`;
  assertLocalAuth(url);
  const key = await localApiKey(init.key);
  const res = await fetch(url, {
    method: 'POST',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(init.body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Local Auth ${path} failed (${res.status}): ${text}`);
  return JSON.parse(text) as Record<string, unknown>;
}

/**
 * New profiles get a random `Guest-NNNN` handle, which is unique, so a sign-up can collide
 * with an earlier one. Retry a few times rather than make the suite flaky.
 */
async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
  let last: unknown;
  for (let i = 0; i < 5; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
    }
  }
  throw last;
}

/*
 * The local Auth server signs user sessions with its asymmetric (ES256) key, published at the
 * local JWKS endpoint, so seeded tokens are verified the same way: no secret, JWKS only.
 */
assertLocalAuth(LOCAL_SUPABASE_URL);
const verifier = new JwtVerifier({ supabaseUrl: LOCAL_SUPABASE_URL });
const randomTag = () => randomBytes(5).toString('hex');

export async function createUser(opts: {
  verified: boolean;
  handle?: string;
  admin?: boolean;
  banned?: boolean;
}): Promise<SeededUser> {
  let token: string;
  if (opts.verified) {
    const email = `api-test-${randomTag()}@example.test`;
    const password = `pw-${randomBytes(12).toString('hex')}`;
    await withRetry(() =>
      auth('/admin/users', { key: 'service_role', body: { email, password, email_confirm: true } }),
    );
    // Signing in updates auth.users, which fires the 0005 trigger that marks the profile verified.
    const session = await auth('/token?grant_type=password', { key: 'anon', body: { email, password } });
    token = session.access_token as string;
  } else {
    const session = await withRetry(() => auth('/signup', { key: 'anon', body: {} }));
    token = session.access_token as string;
  }

  const claims = await verifier.verify(token);
  if (!claims.sub) throw new Error('Local Auth issued a token without a subject');
  const id = claims.sub;
  created.add(id);

  const handle = opts.handle ?? `t_${randomTag()}`;
  const updated = await su().query<{ verified: boolean }>(
    `update public.profiles set handle = $2, is_admin = $3, banned = $4 where id = $1 returning verified`,
    [id, handle, opts.admin ?? false, opts.banned ?? false],
  );
  if (updated.rowCount !== 1) throw new Error(`No profile was created for seeded user ${id}`);
  if (updated.rows[0].verified !== opts.verified) {
    throw new Error(`Seeded user ${id} has verified=${updated.rows[0].verified}, expected ${opts.verified}`);
  }
  return { id, handle, token, claims };
}

export async function createEvent(
  host: SeededUser,
  opts: {
    visibility: 'public' | 'friends' | 'private';
    precision: 'exact' | 'approximate';
    lat: number;
    lng: number;
    theme?: string | null;
    photoUrl?: string | null;
    startsAt?: Date;
    endsAt?: Date;
    locationName?: string | null;
  },
): Promise<{ id: string }> {
  const startsAt = (opts.startsAt ?? new Date(Date.now() - 60_000)).toISOString();
  const endsAt = (opts.endsAt ?? new Date(Date.now() + 3 * 3600_000)).toISOString();
  const precision = opts.precision === 'approximate' ? 'approx' : 'exact';
  const id = await seedDb().asCaller(host.claims, async (tx) => {
    const r = await tx.execute(sql`
      select public.create_event(
        p_title => ${`Test hangout ${randomTag()}`},
        p_description => '',
        p_theme => ${opts.theme ?? null},
        p_lat => ${opts.lat}::double precision,
        p_lng => ${opts.lng}::double precision,
        p_open_to_strangers => true,
        p_starts_at => ${startsAt}::timestamptz,
        p_ends_at => ${endsAt}::timestamptz,
        p_location_name => ${opts.locationName ?? null},
        p_photo_url => ${opts.photoUrl ?? null},
        p_location_precision => ${precision},
        p_visibility => ${opts.visibility}
      ) as id`);
    return (r.rows[0] as { id: string }).id;
  });
  return { id };
}

/**
 * Inserts `count` public hangouts for `host` straight into the table as the superuser (skipping
 * create_event's rate limit), for tests that need many rows quickly.
 */
export async function insertPublicEvents(
  host: SeededUser,
  count: number,
  at: { lat: number; lng: number },
): Promise<void> {
  await su().query(
    `insert into public.events (host_id, title, location, starts_at, ends_at, visibility)
     select $1, 'Bulk hangout ' || g, ST_SetSRID(ST_MakePoint($3, $2), 4326)::geography,
            now() - interval '1 minute', now() + interval '3 hours', 'public'
     from generate_series(1, $4::int) g`,
    [host.id, at.lat, at.lng, count],
  );
}

/** The host turns on the event's share link; returns the new token. */
export async function enableLink(host: SeededUser, eventId: string): Promise<string> {
  return seedDb().asCaller(host.claims, async (tx) => {
    const r = await tx.execute(sql`select public.enable_event_link(p_event_id => ${eventId}::uuid) as token`);
    return (r.rows[0] as { token: string }).token;
  });
}

/** The host turns the event's share link off. */
export async function disableLink(host: SeededUser, eventId: string): Promise<void> {
  await seedDb().asCaller(host.claims, (tx) => tx.execute(sql`select public.disable_event_link(p_event_id => ${eventId}::uuid)`));
}

/** `a` sends a friend request by handle, `b` accepts it. */
export async function befriend(a: SeededUser, b: SeededUser): Promise<void> {
  await seedDb().asCaller(a.claims, (tx) => tx.execute(sql`select public.send_friend_request(p_handle => ${b.handle})`));
  await seedDb().asCaller(b.claims, async (tx) => {
    const r = await tx.execute(
      sql`select id from public.friendships where requester_id = ${a.id}::uuid and addressee_id = auth.uid() and status = 'pending'`,
    );
    const requestId = (r.rows[0] as { id: string } | undefined)?.id;
    if (!requestId) throw new Error('Friend request not found');
    await tx.execute(sql`select public.respond_friend_request(p_request_id => ${requestId}::uuid, p_accept => true)`);
  });
}

/** `a` blocks `b`. */
export async function block(a: SeededUser, b: SeededUser): Promise<void> {
  await seedDb().asCaller(a.claims, (tx) => tx.execute(sql`select public.block_user(p_target => ${b.id}::uuid)`));
}

export async function join(user: SeededUser, eventId: string): Promise<void> {
  await seedDb().asCaller(user.claims, (tx) => tx.execute(sql`select public.join_event(p_event_id => ${eventId}::uuid)`));
}

/** `user` joins a friends/private hangout through its share link. */
export async function joinByLink(user: SeededUser, eventId: string, token: string): Promise<void> {
  await seedDb().asCaller(user.claims, (tx) =>
    tx.execute(sql`select public.join_event_by_link(${eventId}::uuid, ${token}::uuid)`),
  );
}

/** `host` invites their friend `invitee` to `eventId`. */
export async function invite(host: SeededUser, invitee: SeededUser, eventId: string): Promise<void> {
  await seedDb().asCaller(host.claims, (tx) =>
    tx.execute(sql`select public.invite_friend(p_event_id => ${eventId}::uuid, p_friend_id => ${invitee.id}::uuid)`),
  );
}

/** `owner` stars their friend `friend` as a close friend. */
export async function addCloseFriend(owner: SeededUser, friend: SeededUser): Promise<void> {
  await seedDb().asCaller(owner.claims, (tx) =>
    tx.execute(sql`select public.add_close_friend(p_friend_id => ${friend.id}::uuid)`),
  );
}

/** `owner` unstars `friend`. */
export async function removeCloseFriend(owner: SeededUser, friend: SeededUser): Promise<void> {
  await seedDb().asCaller(owner.claims, (tx) =>
    tx.execute(sql`select public.remove_close_friend(p_friend_id => ${friend.id}::uuid)`),
  );
}

/** `a` removes the friendship with `b`. */
export async function unfriend(a: SeededUser, b: SeededUser): Promise<void> {
  await seedDb().asCaller(a.claims, (tx) => tx.execute(sql`select public.remove_friend(p_friend_id => ${b.id}::uuid)`));
}

/** `user` accepts or declines their pending invite to `eventId`. */
export async function respondInvite(user: SeededUser, eventId: string, accept: boolean): Promise<void> {
  await seedDb().asCaller(user.claims, async (tx) => {
    const r = await tx.execute(
      sql`select id from public.event_invites where event_id = ${eventId}::uuid and invitee_id = auth.uid() and status = 'pending'`,
    );
    const inviteId = (r.rows[0] as { id: string } | undefined)?.id;
    if (!inviteId) throw new Error('Invite not found');
    await tx.execute(sql`select public.respond_invite(p_invite_id => ${inviteId}::uuid, p_accept => ${accept})`);
  });
}

/**
 * Writes an invite row directly (as the superuser), skipping invite_friend's checks, e.g. a
 * guest-sent invite to a private hangout from before 0028 made those host-only.
 */
export async function insertInviteRow(eventId: string, inviter: SeededUser, invitee: SeededUser): Promise<void> {
  await su().query('insert into public.event_invites (event_id, inviter_id, invitee_id) values ($1, $2, $3)', [
    eventId,
    inviter.id,
    invitee.id,
  ]);
}

/** How many invite notifications for `eventId` are queued for `invitee` (read as the superuser). */
export async function inviteNotificationCount(invitee: SeededUser, eventId: string): Promise<number> {
  const r = await su().query(
    "select count(*)::int as n from public.notification_outbox where recipient_id = $1 and data->>'type' = 'event_invite' and data->>'url' = $2",
    [invitee.id, `/event/${eventId}`],
  );
  return (r.rows[0] as { n: number }).n;
}

/** Sets the ban flag directly (as the superuser), e.g. to ban someone after they joined. */
export async function setBanned(user: SeededUser, banned: boolean): Promise<void> {
  await su().query('update public.profiles set banned = $2 where id = $1', [user.id, banned]);
}

/** Sets an event's photo_url directly (as the superuser), bypassing every write-time check. */
export async function setEventPhoto(eventId: string, url: string | null): Promise<void> {
  await su().query('update public.events set photo_url = $2 where id = $1', [eventId, url]);
}

/** Sets a profile's avatar_url directly (as the superuser), bypassing every write-time check. */
export async function setAvatar(user: SeededUser, url: string | null): Promise<void> {
  await su().query('update public.profiles set avatar_url = $2 where id = $1', [user.id, url]);
}

/**
 * Runs `fn` as the superuser inside a transaction that is always rolled back, for tests that
 * need to change grants or run migration fragments without leaving anything behind.
 */
export async function asSuperuserRolledBack<T>(fn: (q: (text: string) => Promise<unknown>) => Promise<T>): Promise<T> {
  const client = await su().connect();
  try {
    await client.query('begin');
    return await fn((text) => client.query(text));
  } finally {
    await client.query('rollback');
    client.release();
  }
}

/** Deletes every user this module created (profiles, events, etc. cascade). */
export async function deleteSeededUsers(): Promise<void> {
  if (created.size === 0) return;
  await su().query('delete from auth.users where id = any($1::uuid[])', [[...created]]);
  created.clear();
}

export async function closeSeed(): Promise<void> {
  await db?.onModuleDestroy();
  await superuser?.end();
  db = undefined;
  superuser = undefined;
}
