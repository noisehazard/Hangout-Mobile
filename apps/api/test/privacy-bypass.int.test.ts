import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { UserError } from '../src/db/pg-errors';
import { expectFuzzed, getEvent, query, TRUE_POINT } from './helpers/privacy';
import {
  closeSeed,
  createEvent,
  createUser,
  deleteSeededUsers,
  join,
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
