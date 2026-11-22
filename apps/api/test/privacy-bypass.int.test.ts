import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { UserError } from '../src/db/pg-errors';
import { expectFuzzed, getEvent, pgCode, query, TRUE_POINT } from './helpers/privacy';
import {
  befriend,
  closeSeed,
  createEvent,
  createUser,
  deleteSeededUsers,
  invite,
  join,
  setBanned,
  type SeededUser,
} from './helpers/seed';

afterAll(async () => {
  await deleteSeededUsers();
  await closeSeed();
});

const at = TRUE_POINT;

/*
 * The RPCs pinned in privacy.int.test.ts enforce the rules, but the tables they write to are also writable directly by
 * `authenticated` (PostgREST exposes them to every signed-in phone, including anonymous ones,
 * and any API code running a write through `asCaller` would too). Each test here writes to a
 * table the way a hostile client could and asserts the rule still holds.
 *
 * When written (2026-11-20) ALL FOUR FAILED: the database allows each bypass. They are real leaks, not
 * test bugs. Fix them in a migration; do not weaken or skip these tests.
 */
describe('direct table writes cannot bypass the privacy rules (local Supabase)', () => {
  it('a user cannot make themselves admin, verified or unbanned', async () => {
    const guest = await createUser({ verified: false });
    const banned = await createUser({ verified: true, banned: true });

    await query(guest, sql`update public.profiles set is_admin = true, verified = true where id = auth.uid()`).catch(
      () => undefined,
    );
    await query(banned, sql`update public.profiles set banned = false where id = auth.uid()`).catch(() => undefined);

    const flags = async (u: SeededUser) =>
      (await query(u, sql`select public.is_admin() as admin, public.is_verified() as verified, public.is_banned() as banned`))[0];
    expect(await flags(guest)).toEqual({ admin: false, verified: false, banned: false });
    expect(await flags(banned)).toEqual({ admin: false, verified: true, banned: true });
  });

  it('an unverified user cannot join by inserting into event_attendees, nor get the exact point that way', async () => {
    const host = await createUser({ verified: true });
    const guest = await createUser({ verified: false });
    const event = await createEvent(host, { visibility: 'public', precision: 'approximate', ...at });

    await query(guest, sql`insert into public.event_attendees (event_id, profile_id) values (${event.id}::uuid, auth.uid())`).catch(
      () => undefined,
    );

    expectFuzzed((await getEvent(guest, event.id))[0]);
    const attendees = await query(host, sql`select profile_id from public.list_attendees(p_event_id => ${event.id}::uuid)`);
    expect(attendees.map((r) => r.profile_id)).not.toContain(guest.id);
  });

  it('a stranger cannot invite themselves to an invite-only event', async () => {
    const host = await createUser({ verified: true });
    const stranger = await createUser({ verified: true });
    const event = await createEvent(host, { visibility: 'private', precision: 'approximate', ...at });

    await query(
      stranger,
      sql`insert into public.event_invites (event_id, inviter_id, invitee_id) values (${event.id}::uuid, auth.uid(), auth.uid())`,
    ).catch(() => undefined);

    expect(await getEvent(stranger, event.id)).toEqual([]);
    await expect(join(stranger, event.id)).rejects.toBeInstanceOf(UserError);
  });

  it('the addressee of a friend request cannot rewrite it into a friendship with someone else', async () => {
    const host = await createUser({ verified: true });
    const attacker = await createUser({ verified: true });
    const accomplice = await createUser({ verified: true });
    const friendsOnly = await createEvent(host, { visibility: 'friends', precision: 'approximate', ...at });
    const approx = await createEvent(host, { visibility: 'public', precision: 'approximate', ...at });

    // A legitimate pending request accomplice -> attacker...
    await query(accomplice, sql`select public.send_friend_request(p_handle => ${attacker.handle})`);
    // ...that the attacker, as addressee, rewrites to come from the host, and accepts.
    await query(
      attacker,
      sql`update public.friendships set requester_id = ${host.id}::uuid, status = 'accepted' where addressee_id = auth.uid()`,
    ).catch(() => undefined);

    expect(await getEvent(attacker, friendsOnly.id)).toEqual([]);
    expectFuzzed((await getEvent(attacker, approx.id))[0]);
  });
});

/*
 * Found while fixing the four above (migration 0026): more writes that skipped the RPCs' rules.
 */
describe('other writes that must go through the RPCs (local Supabase)', () => {
  const directEventInsert = (u: SeededUser) =>
    query(
      u,
      sql`insert into public.events (host_id, title, location, ends_at)
          values (auth.uid(), 'direct', ST_SetSRID(ST_MakePoint(${at.lng}, ${at.lat}), 4326)::geography, now() + interval '1 hour')`,
    );

  it('an unverified or banned user cannot create a hangout by inserting into events', async () => {
    const guest = await createUser({ verified: false });
    const banned = await createUser({ verified: true, banned: true });
    expect(await pgCode(directEventInsert(guest))).toBe('42501');
    expect(await pgCode(directEventInsert(banned))).toBe('42501');
  });

  it('a host cannot edit their hangout directly, only through update_event', async () => {
    const host = await createUser({ verified: true });
    const event = await createEvent(host, { visibility: 'public', precision: 'approximate', ...at });
    expect(await pgCode(query(host, sql`update public.events set title = 'x' where id = ${event.id}::uuid`))).toBe('42501');
  });

  it('update_event only changes the caller’s own hangout', async () => {
    const host = await createUser({ verified: true });
    const other = await createUser({ verified: true });
    const event = await createEvent(host, { visibility: 'public', precision: 'approximate', ...at });
    await query(
      other,
      sql`select public.update_event(${event.id}::uuid, 'hijacked', '', null, ${at.lat}::float8, ${at.lng}::float8, true,
            now(), now() + interval '1 hour', null, null, 'approx', 'public')`,
    );
    const [row] = await getEvent(host, event.id);
    expect(row.title).not.toBe('hijacked');
  });

  it('a friend who cannot see an invite-only hangout cannot invite you into it', async () => {
    const host = await createUser({ verified: true });
    const accomplice = await createUser({ verified: true });
    const attacker = await createUser({ verified: true });
    const event = await createEvent(host, { visibility: 'private', precision: 'approximate', ...at });
    await befriend(accomplice, attacker);

    await expect(
      query(accomplice, sql`select public.invite_friend(${event.id}::uuid, ${attacker.id}::uuid)`),
    ).rejects.toBeInstanceOf(UserError);
    expect(await getEvent(attacker, event.id)).toEqual([]);
  });

  it('invited guests cannot invite their own friends to a private hangout (0028: host only)', async () => {
    const host = await createUser({ verified: true });
    const guest = await createUser({ verified: true });
    const friend = await createUser({ verified: true });
    const event = await createEvent(host, { visibility: 'private', precision: 'approximate', ...at });
    await befriend(host, guest);
    await befriend(guest, friend);
    await invite(host, guest, event.id);
    await expect(invite(guest, friend, event.id)).rejects.toThrow('Only the host can invite people to a private hangout');
    expect(await getEvent(friend, event.id)).toEqual([]);
  });

  it('a banned attendee cannot post messages', async () => {
    const host = await createUser({ verified: true });
    const event = await createEvent(host, { visibility: 'public', precision: 'approximate', ...at });
    const user = await createUser({ verified: true });
    await join(user, event.id);
    await setBanned(user, true);
    expect(
      await pgCode(query(user, sql`insert into public.messages (event_id, profile_id, body) values (${event.id}::uuid, auth.uid(), 'hi')`)),
    ).toBe('42501');
  });

  it('a direct handle change still has to match the handle rules', async () => {
    const user = await createUser({ verified: false });
    await expect(query(user, sql`update public.profiles set handle = 'no spaces!' where id = auth.uid()`)).rejects.toBeInstanceOf(
      UserError,
    );
    await query(user, sql`update public.profiles set handle = ${`ok_${user.handle.slice(-6)}`} where id = auth.uid()`);
    await query(user, sql`update public.profiles set avatar_url = 'https://example.test/a.png' where id = auth.uid()`);
  });

  it('no client can TRUNCATE a table (it would ignore RLS)', async () => {
    const user = await createUser({ verified: true });
    for (const table of ['events', 'profiles', 'event_attendees', 'messages', 'friendships']) {
      expect(await pgCode(query(user, sql.raw(`truncate public.${table}`)))).toBe('42501');
    }
  });

  it('no client role holds TRUNCATE, TRIGGER or REFERENCES on any app table', async () => {
    const user = await createUser({ verified: true });
    // PostGIS's own objects are owned by supabase_admin and can't be changed from a migration
    // (see the spatial_ref_sys note in 0026 and LAUNCH-CHECKLIST.md).
    const rows = await query(
      user,
      sql`select c.relname as table, r.role, p.priv
            from pg_class c
            cross join unnest(array['anon', 'authenticated']) as r(role)
            cross join unnest(array['TRUNCATE', 'TRIGGER', 'REFERENCES']) as p(priv)
           where c.relnamespace = 'public'::regnamespace
             and c.relkind in ('r', 'p', 'v', 'm', 'f')
             and c.relname not in ('spatial_ref_sys', 'geography_columns', 'geometry_columns')
             and has_table_privilege(r.role, c.oid, p.priv)`,
    );
    expect(rows).toEqual([]);
    const checked = await query(
      user,
      sql`select count(*)::int as n from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'`,
    );
    expect(checked[0].n).toBeGreaterThan(5);
    expect(await pgCode(query(user, sql`create trigger t before insert on public.messages for each row execute function suppress_redundant_updates_trigger()`))).toBe(
      '42501',
    );
  });

  it('reports, app opens and blocks can only be written through their RPCs', async () => {
    const user = await createUser({ verified: true });
    const other = await createUser({ verified: true });
    expect(
      await pgCode(query(user, sql`insert into public.reports (reporter_id, target_type, target_id, reason, resolved)
                                    values (auth.uid(), 'user', ${other.id}::uuid, 'x', true)`)),
    ).toBe('42501');
    expect(await pgCode(query(user, sql`insert into public.app_opens (profile_id, events_in_radius) values (auth.uid(), -5)`))).toBe(
      '42501',
    );
    expect(await pgCode(query(user, sql`insert into public.blocks (blocker_id, blocked_id) values (auth.uid(), ${other.id}::uuid)`))).toBe(
      '42501',
    );
  });

  it('a banned user cannot send or accept friend requests', async () => {
    const banned = await createUser({ verified: true, banned: true });
    const other = await createUser({ verified: true });
    await expect(query(banned, sql`select public.send_friend_request(${other.handle})`)).rejects.toBeInstanceOf(UserError);

    const victim = await createUser({ verified: true });
    await query(other, sql`select public.send_friend_request(${victim.handle})`);
    await setBanned(victim, true);
    const [req] = await query(victim, sql`select id from public.friendships where addressee_id = auth.uid()`);
    await expect(query(victim, sql`select public.respond_friend_request(${req.id as string}::uuid, true)`)).rejects.toBeInstanceOf(
      UserError,
    );
  });

  it('nobody can write the notification outbox', async () => {
    const user = await createUser({ verified: true });
    expect(await pgCode(query(user, sql`delete from public.notification_outbox`))).toBe('42501');
  });
});

describe("the phone app's own writes still work after 0026 (local Supabase)", () => {
  it('every direct write and write RPC the app uses succeeds for a normal user', async () => {
    const host = await createUser({ verified: true });
    const guest = await createUser({ verified: true });
    const event = await createEvent(host, { visibility: 'public', precision: 'approximate', ...at });

    // events: host edits, shares, unshares, repeats
    await query(
      host,
      sql`select public.update_event(${event.id}::uuid, 'renamed', '', null, ${at.lat}::float8, ${at.lng}::float8, true,
            now(), now() + interval '2 hours', null, null, 'approx', 'public')`,
    );
    expect((await getEvent(host, event.id))[0].title).toBe('renamed');
    const [{ token }] = await query(host, sql`select public.enable_event_link(${event.id}::uuid) as token`);
    await query(guest, sql`select public.join_event_by_link(${event.id}::uuid, ${token as string}::uuid)`);
    await query(host, sql`select public.disable_event_link(${event.id}::uuid)`);
    const [{ copy }] = await query(host, sql`select public.duplicate_event(${event.id}::uuid, now() + interval '1 day') as copy`);

    // attendance + chat (messages are a direct insert in the app)
    await query(guest, sql`insert into public.messages (event_id, profile_id, body) values (${event.id}::uuid, auth.uid(), 'hi')`);
    await query(guest, sql`select public.leave_event(${event.id}::uuid)`);
    await join(guest, event.id);

    // friends, invites, blocks, reports
    await befriend(guest, host);
    await invite(host, guest, copy as string);
    const [inv] = await query(guest, sql`select id from public.event_invites where invitee_id = auth.uid()`);
    await query(guest, sql`select public.respond_invite(${inv.id as string}::uuid, true)`);
    await query(guest, sql`select public.remove_friend(${host.id}::uuid)`);
    await query(guest, sql`select public.submit_report('event', ${event.id}::uuid, 'test')`);
    await query(guest, sql`select public.block_user(${host.id}::uuid)`);
    await query(guest, sql`select public.unblock_user(${host.id}::uuid)`);

    // declining works too
    const stranger = await createUser({ verified: true });
    await query(stranger, sql`select public.send_friend_request(${guest.handle})`);
    const [fr] = await query(guest, sql`select id from public.friendships where addressee_id = auth.uid() and status = 'pending'`);
    await query(guest, sql`select public.respond_friend_request(${fr.id as string}::uuid, false)`);
    await befriend(host, guest);
    const other = await createEvent(host, { visibility: 'private', precision: 'approximate', ...at });
    await invite(host, guest, other.id);
    const [inv2] = await query(guest, sql`select id from public.event_invites where event_id = ${other.id}::uuid`);
    await query(guest, sql`select public.respond_invite(${inv2.id as string}::uuid, false)`);

    // telemetry, push, profile (handle and avatar are direct updates in the app)
    await query(guest, sql`insert into public.client_errors (profile_id, tag, message) values (auth.uid(), 'test', 'test-0026')`);
    await query(guest, sql`update public.profiles set handle = ${`d_${guest.handle.slice(-8)}`} where id = auth.uid()`);
    await query(guest, sql`update public.profiles set avatar_url = 'https://example.test/a.png' where id = auth.uid()`);
    await query(guest, sql`select public.record_app_open(3)`);
    await query(guest, sql`select public.register_push_token('ExponentPushToken[test-0026]', 'android')`);
    await query(guest, sql`delete from public.push_tokens where token = 'ExponentPushToken[test-0026]'`);
    await query(guest, sql`select public.set_handle(${`h_${guest.handle.slice(-8)}`})`);

    // host deletes their hangout directly
    await query(host, sql`delete from public.events where id = ${copy as string}::uuid`);
    expect(await getEvent(host, copy as string)).toEqual([]);
  });
});
