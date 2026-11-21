import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { UserError } from '../src/db/pg-errors';
import { expectFuzzedPoint, pgCode, query, TRUE_POINT } from './helpers/privacy';
import {
  block,
  closeSeed,
  createEvent,
  createUser,
  deleteSeededUsers,
  disableLink,
  enableLink,
  join,
  insertPublicEvents,
  joinByLink,
  setBanned,
  type SeededUser,
} from './helpers/seed';

afterAll(async () => {
  await deleteSeededUsers();
  await closeSeed();
});

/*
 * The logged-out readers (0027). A website visitor with no account may learn that a hangout
 * exists, roughly where, and when, but nothing about the people in it: no ids, handles,
 * avatars, place names, share tokens or exact points.
 */

/** A logged-out caller: the anon role and no identity, exactly what the API runs @Public routes as. */
const anon: SeededUser = {
  id: '',
  handle: '',
  token: '',
  claims: { sub: null, role: 'anon', isAnonymous: false, raw: {} },
};

const at = TRUE_POINT;
const HOUR = 3600_000;
const BROWSE_COLUMNS = [
  'attendee_count',
  'business',
  'ends_at',
  'id',
  'latitude',
  'longitude',
  'photo_url',
  'starts_at',
  'theme',
  'title',
];

/** A box of roughly ±2 km around `p`. */
const box = (p: { lat: number; lng: number }, d = 0.02) => ({
  minLat: p.lat - d,
  minLng: p.lng - d,
  maxLat: p.lat + d,
  maxLng: p.lng + d,
});

const browse = (
  caller: SeededUser,
  opts: { p?: { lat: number; lng: number }; from?: Date; to?: Date; vibe?: string } = {},
) => {
  const b = box(opts.p ?? at);
  return query(
    caller,
    sql`select * from public.browse_events(
          p_min_lat => ${b.minLat}::float8, p_min_lng => ${b.minLng}::float8,
          p_max_lat => ${b.maxLat}::float8, p_max_lng => ${b.maxLng}::float8,
          p_from => ${opts.from?.toISOString() ?? null}::timestamptz,
          p_to => ${opts.to?.toISOString() ?? null}::timestamptz,
          p_vibe => ${opts.vibe ?? null}::text)`,
  );
};
const browseIds = async (...args: Parameters<typeof browse>) => (await browse(...args)).map((r) => r.id);

const getPublic = (caller: SeededUser, eventId: string, token: string | null = null) =>
  query(caller, sql`select * from public.get_event_public(p_event_id => ${eventId}::uuid, p_token => ${token}::uuid)`);

describe('browse_events: what a logged-out visitor sees on the map (local Supabase)', () => {
  it('browse_events returns only the allow-listed columns', async () => {
    const host = await createUser({ verified: true });
    const event = await createEvent(host, {
      visibility: 'public',
      precision: 'approximate',
      ...at,
      locationName: 'Secret flat 12',
      photoUrl: 'https://example.test/p.jpg',
    });
    const row = (await browse(anon)).find((r) => r.id === event.id);
    expect(row).toBeDefined();
    expect(Object.keys(row!).sort()).toEqual(BROWSE_COLUMNS);
    expect(row!.business).toBeNull();
    expect(JSON.stringify(row)).not.toContain('Secret flat 12');
    expect(JSON.stringify(row)).not.toContain(host.id);
  });

  it('browse_events always fuzzes, even exact events', async () => {
    const host = await createUser({ verified: true });
    const event = await createEvent(host, { visibility: 'public', precision: 'exact', ...at });
    const row = (await browse(anon)).find((r) => r.id === event.id);
    expect(row).toBeDefined();
    expect(row!.approximate).toBeUndefined();
    expectFuzzedPoint(row!);
  });

  it('browse_events excludes friends, private, ended and banned-host events', async () => {
    const host = await createUser({ verified: true });
    const bannedHost = await createUser({ verified: true });
    const control = await createEvent(host, { visibility: 'public', precision: 'approximate', ...at });
    const friends = await createEvent(host, { visibility: 'friends', precision: 'approximate', ...at });
    const priv = await createEvent(host, { visibility: 'private', precision: 'approximate', ...at });
    const ended = await createEvent(host, {
      visibility: 'public',
      precision: 'approximate',
      ...at,
      startsAt: new Date(Date.now() - 2 * HOUR),
      endsAt: new Date(Date.now() - 60_000),
    });
    const banned = await createEvent(bannedHost, { visibility: 'public', precision: 'approximate', ...at });
    await setBanned(bannedHost, true);

    const mine = new Set([control.id, friends.id, priv.id, ended.id, banned.id]);
    const ids = (await browseIds(anon)).filter((id) => mine.has(id as string));
    expect(ids).toEqual([control.id]);
  });

  it('browse_events applies time window and vibe', async () => {
    const host = await createUser({ verified: true });
    const now = await createEvent(host, { visibility: 'public', precision: 'approximate', ...at, theme: 'Coffee' });
    const tomorrowStart = new Date(Date.now() + 24 * HOUR);
    const tomorrow = await createEvent(host, {
      visibility: 'public',
      precision: 'approximate',
      ...at,
      theme: 'Drinks',
      startsAt: tomorrowStart,
      endsAt: new Date(tomorrowStart.getTime() + 2 * HOUR),
    });
    const mine = new Set([now.id, tomorrow.id]);
    const only = async (...args: Parameters<typeof browse>) =>
      (await browseIds(...args)).filter((id) => mine.has(id as string));

    expect(await only(anon, { vibe: 'Coffee' })).toEqual([now.id]);
    expect(
      await only(anon, {
        from: new Date(tomorrowStart.getTime() - HOUR),
        to: new Date(tomorrowStart.getTime() + 6 * HOUR),
      }),
    ).toEqual([tomorrow.id]);
    // No filters: ongoing hangouts come before upcoming ones.
    expect(await only(anon)).toEqual([now.id, tomorrow.id]);
  });

  it('browse_events caps at 100', async () => {
    const host = await createUser({ verified: true });
    // Its own spot, so the other suites' hangouts near TRUE_POINT don't count towards the cap.
    const far = { lat: at.lat + 1, lng: at.lng + 1 };
    await insertPublicEvents(host, 101, far);
    expect((await browse(anon, { p: far })).length).toBe(100);
  });

  it('browse_events rejects an inverted box', async () => {
    // DbService turns a P0001 into a UserError carrying the message verbatim (pgCode can't see it).
    const inverted = (minLat: number, minLng: number, maxLat: number, maxLng: number) =>
      query(
        anon,
        sql`select * from public.browse_events(p_min_lat => ${minLat}::float8, p_min_lng => ${minLng}::float8,
                                                p_max_lat => ${maxLat}::float8, p_max_lng => ${maxLng}::float8)`,
      );
    await expect(inverted(48, 28, 47, 29)).rejects.toEqual(new UserError('Invalid area'));
    await expect(inverted(47, 29, 48, 28)).rejects.toEqual(new UserError('Invalid area'));
  });
});

describe('get_event_public: a hangout page opened while logged out (local Supabase)', () => {
  it('get_event_public returns a public event without a token and never leaks people', async () => {
    const host = await createUser({ verified: true });
    const event = await createEvent(host, {
      visibility: 'public',
      precision: 'exact',
      ...at,
      locationName: 'Secret flat 12',
    });
    const rows = await getPublic(anon, event.id);
    expect(rows.length).toBe(1);
    const [row] = rows;
    expect(Object.keys(row).sort()).toEqual([...BROWSE_COLUMNS, 'description', 'visibility'].sort());
    expect(row.visibility).toBe('public');
    expect(row.business).toBeNull();
    expect(JSON.stringify(row)).not.toContain('Secret flat 12');
    expect(JSON.stringify(row)).not.toContain(host.id);
    expectFuzzedPoint(row);
  });

  it('get_event_public returns friends/private only with the current token', async () => {
    const host = await createUser({ verified: true });
    for (const visibility of ['friends', 'private'] as const) {
      const event = await createEvent(host, { visibility, precision: 'exact', ...at });
      expect(await getPublic(anon, event.id)).toEqual([]);

      const token = await enableLink(host, event.id);
      expect(await getPublic(anon, event.id, '00000000-0000-4000-8000-000000000000')).toEqual([]);
      const withToken = await getPublic(anon, event.id, token);
      expect(withToken.length).toBe(1);
      expect(withToken[0].visibility).toBe(visibility);
      expectFuzzedPoint(withToken[0]);
      expect(JSON.stringify(withToken[0])).not.toContain(token);

      await disableLink(host, event.id);
      expect(await getPublic(anon, event.id, token)).toEqual([]);

      const fresh = await enableLink(host, event.id);
      expect(await getPublic(anon, event.id, token)).toEqual([]);
      expect((await getPublic(anon, event.id, fresh)).length).toBe(1);
    }
  });

  it('get_event_public hides ended and banned-host events', async () => {
    const host = await createUser({ verified: true });
    const ended = await createEvent(host, {
      visibility: 'public',
      precision: 'approximate',
      ...at,
      startsAt: new Date(Date.now() - 2 * HOUR),
      endsAt: new Date(Date.now() - 60_000),
    });
    const live = await createEvent(host, { visibility: 'public', precision: 'approximate', ...at });
    expect(await getPublic(anon, ended.id)).toEqual([]);
    expect((await getPublic(anon, live.id)).length).toBe(1);
    await setBanned(host, true);
    expect(await getPublic(anon, live.id)).toEqual([]);
  });

  it('get_event_public hides events from a blocked signed-in caller', async () => {
    const host = await createUser({ verified: true });
    const viewer = await createUser({ verified: true });
    const event = await createEvent(host, { visibility: 'public', precision: 'approximate', ...at });
    expect((await getPublic(viewer, event.id)).length).toBe(1);
    await block(host, viewer);
    expect(await getPublic(viewer, event.id)).toEqual([]);
    expect(await browseIds(viewer)).not.toContain(event.id);
  });
});

describe('logged-out callers only get the public readers (local Supabase)', () => {
  it('anon cannot execute the signed-in readers', async () => {
    const someEvent = '00000000-0000-4000-8000-000000000000';
    expect(
      await pgCode(
        query(anon, sql`select * from public.nearby_events(user_lat => ${at.lat}::float8, user_lng => ${at.lng}::float8)`),
      ),
    ).toBe('42501');
    expect(await pgCode(query(anon, sql`select * from public.get_event(p_event_id => ${someEvent}::uuid)`))).toBe('42501');
    expect(
      await pgCode(query(anon, sql`select * from public.get_event_by_link(p_event_id => ${someEvent}::uuid, p_token => ${someEvent}::uuid)`)),
    ).toBe('42501');
    expect(await pgCode(query(anon, sql`select * from public.my_events()`))).toBe('42501');
    expect(await pgCode(query(anon, sql`select * from public.list_attendees(p_event_id => ${someEvent}::uuid)`))).toBe('42501');
    // Handles and avatars are people data too.
    expect(await pgCode(query(anon, sql`select * from public.get_public_profile(p_id => ${someEvent}::uuid)`))).toBe('42501');
    expect(await pgCode(query(anon, sql`select * from public.friend_activity()`))).toBe('42501');
    expect(await pgCode(query(anon, sql`select public.is_blocked_with(p_other => ${someEvent}::uuid)`))).toBe('42501');
    expect(await pgCode(query(anon, sql`select public.can_access_event(p_event_id => ${someEvent}::uuid)`))).toBe('42501');
  });

  it('anon cannot execute the signed-in invoker RPCs either', async () => {
    const someId = '00000000-0000-4000-8000-000000000000';
    const refused = [
      sql`select public.leave_event(p_event_id => ${someId}::uuid)`,
      sql`select * from public.list_blocked()`,
      sql`select * from public.list_friend_requests()`,
      sql`select * from public.list_friends()`,
      sql`select * from public.list_my_invites()`,
      sql`select public.remove_friend(p_friend_id => ${someId}::uuid)`,
      sql`select public.set_handle(p_handle => 'nobody_here')`,
      sql`select public.unblock_user(p_target => ${someId}::uuid)`,
    ];
    for (const q of refused) expect(await pgCode(query(anon, q))).toBe('42501');
    // Still open to signed-in users.
    const user = await createUser({ verified: true });
    expect(await pgCode(query(user, sql`select * from public.list_friends()`))).toBe('resolved');
  });

  it('error_digest is for service_role only', async () => {
    const since = sql`select * from public.error_digest(p_since => now() - interval '1 day')`;
    expect(await pgCode(query(anon, since))).toBe('42501');
    const user = await createUser({ verified: true });
    expect(await pgCode(query(user, since))).toBe('42501');
    const admin = await createUser({ verified: true, admin: true });
    expect(await pgCode(query(admin, since))).toBe('42501');
  });
});

describe('my_event_link_token (local Supabase)', () => {
  const tokenOf = async (u: SeededUser, id: string) =>
    (await query(u, sql`select public.my_event_link_token(p_event_id => ${id}::uuid) as t`))[0].t;

  it('gives the token to the host only; anon is refused', async () => {
    const host = await createUser({ verified: true });
    const other = await createUser({ verified: true });
    const event = await createEvent(host, { visibility: 'friends', precision: 'approximate', ...at });
    const token = await enableLink(host, event.id);
    expect(await tokenOf(host, event.id)).toBe(token);
    expect(await tokenOf(other, event.id)).toBeNull();
    expect(await pgCode(query(anon, sql`select public.my_event_link_token(p_event_id => ${event.id}::uuid)`))).toBe('42501');
  });
});

describe('can_access_event keeps attendees in (local Supabase)', () => {
  const messages = (u: SeededUser, id: string) =>
    query(u, sql`select body from public.messages where event_id = ${id}::uuid`);

  it('lets a link joiner read the chat, but not across a block', async () => {
    const host = await createUser({ verified: true });
    const joiner = await createUser({ verified: true });
    const other = await createUser({ verified: true });
    const event = await createEvent(host, { visibility: 'private', precision: 'exact', ...at });
    const token = await enableLink(host, event.id);
    expect(await messages(joiner, event.id)).toEqual([]);
    await joinByLink(joiner, event.id, token);
    await joinByLink(other, event.id, token);
    await join(host, event.id);
    await query(host, sql`insert into public.messages (event_id, profile_id, body) values (${event.id}::uuid, auth.uid(), 'hello')`);
    await query(other, sql`insert into public.messages (event_id, profile_id, body) values (${event.id}::uuid, auth.uid(), 'from other')`);

    expect((await messages(joiner, event.id)).map((m) => m.body).sort()).toEqual(['from other', 'hello']);
    await block(joiner, other);
    expect((await messages(joiner, event.id)).map((m) => m.body)).toEqual(['hello']);
    // Never joined: still nothing.
    const outsider = await createUser({ verified: true });
    expect(await messages(outsider, event.id)).toEqual([]);
  });
});
