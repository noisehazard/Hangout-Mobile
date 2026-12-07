import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { UserError } from '../src/db/pg-errors';
import {
  expectExact,
  expectFuzzed,
  getEvent,
  listAttendees,
  nearbyIds,
  nearbyRow,
  pgCode,
  pointOf,
  publicProfile,
  query,
  TRUE_POINT,
} from './helpers/privacy';
import {
  befriend,
  block,
  closeSeed,
  createEvent,
  createUser,
  deleteSeededUsers,
  invite,
  join,
  seedDb,
} from './helpers/seed';

/*
 * The privacy baseline. Hangout's privacy rules live in Postgres; the API runs every query as
 * the caller through `DbService.asCaller`. These tests pin that the rules still hold on that
 * path. If one fails because the database really leaks, fix the database — never the test.
 */

afterAll(async () => {
  await deleteSeededUsers();
  await closeSeed();
});

const at = TRUE_POINT;

describe('privacy baseline through asCaller (local Supabase)', () => {
  it('approximate event: stranger never gets the exact point', async () => {
    const host = await createUser({ verified: true });
    const stranger = await createUser({ verified: true });
    const event = await createEvent(host, { visibility: 'public', precision: 'approximate', ...at });

    const fromNearby = await nearbyRow(stranger, event.id);
    expect(fromNearby, 'a public event should be listed for a stranger').toBeDefined();
    expectFuzzed(fromNearby!);

    const fromGet = await getEvent(stranger, event.id);
    expect(fromGet).toHaveLength(1);
    expectFuzzed(fromGet[0]);

    // The fuzz is stable: the same event always lands on the same fake point.
    expect(pointOf(fromGet[0])).toEqual(pointOf(fromNearby!));

    // The host always sees the real spot.
    expectExact((await getEvent(host, event.id))[0]);
  });

  it('approximate event: attendee and accepted friend get the exact point', async () => {
    const host = await createUser({ verified: true });
    const attendee = await createUser({ verified: true });
    const friend = await createUser({ verified: true });
    const pending = await createUser({ verified: true });
    const event = await createEvent(host, { visibility: 'public', precision: 'approximate', ...at });

    // Before joining the attendee is a stranger.
    expectFuzzed((await getEvent(attendee, event.id))[0]);
    await join(attendee, event.id);
    expectExact((await getEvent(attendee, event.id))[0]);
    expectExact((await nearbyRow(attendee, event.id))!);

    await befriend(host, friend);
    expectExact((await getEvent(friend, event.id))[0]);
    expectExact((await nearbyRow(friend, event.id))!);

    // A friend request that was never accepted does not unlock the exact point.
    await query(pending, sql`select public.send_friend_request(p_handle => ${host.handle})`);
    expectFuzzed((await getEvent(pending, event.id))[0]);
    expectFuzzed((await nearbyRow(pending, event.id))!);
  });

  it('friends-only event is invisible to a non-friend and visible to a friend', async () => {
    const host = await createUser({ verified: true });
    const friend = await createUser({ verified: true });
    const nonFriend = await createUser({ verified: true });
    await befriend(host, friend);
    const event = await createEvent(host, { visibility: 'friends', precision: 'exact', ...at });

    expect(await nearbyIds(nonFriend)).not.toContain(event.id);
    expect(await getEvent(nonFriend, event.id)).toEqual([]);
    await expect(join(nonFriend, event.id)).rejects.toBeInstanceOf(UserError);
    expect(await listAttendees(nonFriend, event.id)).toEqual([]);

    expect(await nearbyIds(friend)).toContain(event.id);
    expect(await getEvent(friend, event.id)).toHaveLength(1);
    await join(friend, event.id);
    expect((await listAttendees(friend, event.id)).map((r) => r.profile_id)).toEqual([friend.id]);

    // Even once the friend is attending, the non-friend still sees nothing.
    expect(await listAttendees(nonFriend, event.id)).toEqual([]);
  });

  it('invite-only event is invisible to everyone but host and invitee', async () => {
    const host = await createUser({ verified: true });
    const invitee = await createUser({ verified: true });
    const uninvitedFriend = await createUser({ verified: true });
    const stranger = await createUser({ verified: true });
    await befriend(host, invitee);
    await befriend(host, uninvitedFriend);
    const event = await createEvent(host, { visibility: 'private', precision: 'exact', ...at });
    await invite(host, invitee, event.id);

    for (const outsider of [uninvitedFriend, stranger]) {
      expect(await nearbyIds(outsider)).not.toContain(event.id);
      expect(await getEvent(outsider, event.id)).toEqual([]);
      await expect(join(outsider, event.id)).rejects.toBeInstanceOf(UserError);
    }

    expect(await nearbyIds(host)).toContain(event.id);
    expect(await getEvent(host, event.id)).toHaveLength(1);

    expect(await getEvent(invitee, event.id)).toHaveLength(1);
    await join(invitee, event.id);
    expect((await listAttendees(invitee, event.id)).map((r) => r.profile_id)).toEqual([invitee.id]);

    for (const outsider of [uninvitedFriend, stranger]) {
      expect(await listAttendees(outsider, event.id)).toEqual([]);
    }
  });

  it("blocked users do not see each other's events or profile", async () => {
    const blocker = await createUser({ verified: true });
    const blocked = await createUser({ verified: true });
    const thirdParty = await createUser({ verified: true });
    const blockerEvent = await createEvent(blocker, { visibility: 'public', precision: 'exact', ...at });
    const blockedEvent = await createEvent(blocked, { visibility: 'public', precision: 'exact', ...at });
    const sharedEvent = await createEvent(thirdParty, { visibility: 'public', precision: 'exact', ...at });
    await join(blocker, sharedEvent.id);
    await join(blocked, sharedEvent.id);

    // Control: before the block each sees the other's event and profile.
    expect(await nearbyIds(blocked)).toContain(blockerEvent.id);
    expect(await publicProfile(blocked, blocker.id)).toHaveLength(1);

    await block(blocker, blocked);

    // Events, both directions.
    expect(await nearbyIds(blocked)).not.toContain(blockerEvent.id);
    expect(await getEvent(blocked, blockerEvent.id)).toEqual([]);
    expect(await nearbyIds(blocker)).not.toContain(blockedEvent.id);
    expect(await getEvent(blocker, blockedEvent.id)).toEqual([]);

    // Attendee lists of a third party's event, both directions.
    expect((await listAttendees(blocked, sharedEvent.id)).map((r) => r.profile_id)).not.toContain(blocker.id);
    expect((await listAttendees(blocker, sharedEvent.id)).map((r) => r.profile_id)).not.toContain(blocked.id);

    // Profile: the blocked user cannot see the blocker at all.
    expect(await publicProfile(blocked, blocker.id)).toEqual([]);
    // CURRENT BEHAVIOUR: the blocker still gets the blocked user's public profile, marked
    // `i_blocked`, so the app can show an Unblock button. Nothing beyond the public fields.
    const seenByBlocker = await publicProfile(blocker, blocked.id);
    expect(seenByBlocker).toHaveLength(1);
    expect(seenByBlocker[0].relationship).toBe('i_blocked');
    expect(Object.keys(seenByBlocker[0]).sort()).toEqual(
      [
        'avatar_url',
        'bio',
        'created_at',
        'handle',
        'id',
        'mutual_friends',
        'relationship',
        'request_id',
        'verified',
      ].sort(),
    );
    expect(seenByBlocker[0].bio).toBeNull();
  });

  it('unverified user cannot join', async () => {
    const host = await createUser({ verified: true });
    const guest = await createUser({ verified: false });
    const event = await createEvent(host, { visibility: 'public', precision: 'approximate', ...at });

    await expect(join(guest, event.id)).rejects.toBeInstanceOf(UserError);
    await expect(join(guest, event.id)).rejects.toThrow('Save your account to join');
    expect(await listAttendees(host, event.id)).toEqual([]);
    // Nor create one.
    await expect(
      createEvent(guest, { visibility: 'public', precision: 'exact', ...at }),
    ).rejects.toBeInstanceOf(UserError);
    // And an unverified caller cannot list who is going.
    expect(await listAttendees(guest, event.id)).toEqual([]);
  });

  it('banned user cannot create', async () => {
    const banned = await createUser({ verified: true, banned: true });
    const host = await createUser({ verified: true });
    const event = await createEvent(host, { visibility: 'public', precision: 'exact', ...at });

    await expect(
      createEvent(banned, { visibility: 'public', precision: 'exact', ...at }),
    ).rejects.toThrow(/^Your account is suspended$/);
    await expect(
      createEvent(banned, { visibility: 'public', precision: 'exact', ...at }),
    ).rejects.toBeInstanceOf(UserError);
    await expect(join(banned, event.id)).rejects.toThrow(/^Your account is suspended$/);
  });

  it('non-admin cannot call admin_list_reports', async () => {
    const user = await createUser({ verified: true });
    const adminUser = await createUser({ verified: true, admin: true });

    await expect(query(user, sql`select * from public.admin_list_reports()`)).rejects.toBeInstanceOf(UserError);
    await expect(query(user, sql`select * from public.admin_list_reports()`)).rejects.toThrow(/^Not authorized$/);
    await expect(
      query(user, sql`select public.admin_ban_user(p_user_id => ${adminUser.id}::uuid)`),
    ).rejects.toThrow(/^Not authorized$/);

    // Control: an admin can.
    expect(Array.isArray(await query(adminUser, sql`select * from public.admin_list_reports()`))).toBe(true);
  });

  it('events table is not directly selectable for sensitive columns', async () => {
    const host = await createUser({ verified: true });
    const reader = await createUser({ verified: true });
    const event = await createEvent(host, { visibility: 'public', precision: 'approximate', ...at });
    const db = seedDb();

    // 42501 = insufficient_privilege: 0024 revoked SELECT on these columns.
    for (const caller of [reader, host]) {
      for (const q of [
        sql`select location from public.events where id = ${event.id}::uuid`,
        sql`select ST_Y(location::geometry) as lat, ST_X(location::geometry) as lng from public.events where id = ${event.id}::uuid`,
        sql`select link_token from public.events where id = ${event.id}::uuid`,
        sql`select fuzz_seed from public.events where id = ${event.id}::uuid`,
        sql`select * from public.events where id = ${event.id}::uuid`,
      ]) {
        expect(await pgCode(db.asCaller(caller.claims, (tx) => tx.execute(q)))).toBe('42501');
      }
    }

    // anon cannot select from events at all.
    const anonClaims = { sub: null, role: 'anon' as const, isAnonymous: false, raw: { role: 'anon' } };
    expect(
      await pgCode(db.asCaller(anonClaims, (tx) => tx.execute(sql`select id from public.events limit 1`))),
    ).toBe('42501');

    // Control: the non-sensitive columns stay readable.
    const ok = await query(reader, sql`select id, title, location_precision from public.events where id = ${event.id}::uuid`);
    expect(ok).toEqual([{ id: event.id, title: expect.any(String), location_precision: 'approx' }]);
  });

  it("profiles exposure is no worse than today (CURRENT: any authenticated caller can read another user's is_admin)", async () => {
    // This documents today's behaviour, not a goal. If someone narrows profiles' SELECT policy,
    // this fails loudly on purpose: update the spec and this test together.
    const reader = await createUser({ verified: true });
    const adminUser = await createUser({ verified: true, admin: true });

    const rows = await query(
      reader,
      sql`select id, is_admin, banned, verified from public.profiles where id = ${adminUser.id}::uuid`,
    );
    expect(rows).toEqual([{ id: adminUser.id, is_admin: true, banned: false, verified: true }]);

    // It is no worse: profiles cannot be changed by someone else (since 0026 the column is not writable at all).
    expect(await pgCode(query(reader, sql`update public.profiles set is_admin = false where id = ${adminUser.id}::uuid`))).toBe(
      '42501',
    );
    const still = await query(adminUser, sql`select is_admin from public.profiles where id = auth.uid()`);
    expect(still).toEqual([{ is_admin: true }]);
  });
});
