import { readFileSync } from 'node:fs';
import { join as joinPath } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { UserError } from '../src/db/pg-errors';
import { getEvent, listAttendees, nearbyIds, query, TRUE_POINT } from './helpers/privacy';
import {
  addCloseFriend,
  asSuperuserRolledBack,
  befriend,
  block,
  closeSeed,
  createEvent,
  createUser,
  deleteSeededUsers,
  insertInviteRow,
  invite,
  inviteNotificationCount,
  join,
  removeCloseFriend,
  respondInvite,
  type SeededUser,
  unfriend,
} from './helpers/seed';

/*
 * 0028: a host's close friends can find and join their `private` hangouts. The list is private
 * to its owner, dies with the friendship or a block, and only the host invites to a private one.
 */

afterAll(async () => {
  await deleteSeededUsers();
  await closeSeed();
});

const NO_JOIN = new UserError("You can't join this hangout");
const HOST_ONLY = new UserError('Only the host can invite people to a private hangout');

/** Host H; close friend C (befriended and starred); plain friend F; stranger S; invitee I (pending). */
async function fixture() {
  const [H, C, F, S, I] = await Promise.all(
    Array.from({ length: 5 }, () => createUser({ verified: true })),
  );
  await befriend(H, C);
  await befriend(H, F);
  await befriend(H, I);
  await addCloseFriend(H, C);
  const { id: E } = await createEvent(H, { visibility: 'private', precision: 'exact', ...TRUE_POINT });
  await invite(H, I, E);
  return { H, C, F, S, I, E };
}

const sees = async (u: SeededUser, eventId: string) => (await nearbyIds(u)).includes(eventId);
const directSelect = (u: SeededUser, eventId: string) =>
  query(u, sql`select id from public.events where id = ${eventId}::uuid`);
const closeFriendIds = async (u: SeededUser) =>
  (await query(u, sql`select friend_id from public.list_close_friend_ids()`)).map((r) => r.friend_id);
const inviteFriend = (u: SeededUser, eventId: string, friend: SeededUser) =>
  query(u, sql`select public.invite_friend(p_event_id => ${eventId}::uuid, p_friend_id => ${friend.id}::uuid)`);

/** Nothing about the event reaches `u`: map, detail, direct read; joining raises. */
async function expectShutOut(u: SeededUser, eventId: string) {
  expect(await sees(u, eventId)).toBe(false);
  expect(await getEvent(u, eventId)).toEqual([]);
  expect(await directSelect(u, eventId)).toEqual([]);
  await expect(join(u, eventId)).rejects.toEqual(NO_JOIN);
}

describe('close friends and private parties (local Supabase)', () => {
  it('private party: the close friend sees it in nearby_events and get_event, and can join', async () => {
    const { C, E } = await fixture();
    expect(await sees(C, E)).toBe(true);
    expect((await getEvent(C, E)).length).toBe(1);
    await join(C, E);
    expect((await listAttendees(C, E)).map((r) => r.profile_id)).toContain(C.id);
  });

  it('private party: plain friend and stranger see nothing in nearby_events, get_event, or a direct select on events; join_event raises', async () => {
    const { F, S, E } = await fixture();
    await expectShutOut(F, E);
    await expectShutOut(S, E);
  });

  it('pending invitee sees it in nearby_events; after declining, it is gone from nearby_events and get_event', async () => {
    const { I, E } = await fixture();
    expect(await sees(I, E)).toBe(true);
    expect((await getEvent(I, E)).length).toBe(1);
    await respondInvite(I, E, false);
    expect(await sees(I, E)).toBe(false);
    expect(await getEvent(I, E)).toEqual([]);
  });

  it('re-inviting after a decline makes it pending again: it shows in nearby_events and get_event, and the invitee is notified again', async () => {
    const { H, I, E } = await fixture();
    expect(await inviteNotificationCount(I, E)).toBe(1);
    await respondInvite(I, E, false);
    expect(await sees(I, E)).toBe(false);

    await inviteFriend(H, E, I);
    expect(await sees(I, E)).toBe(true);
    expect((await getEvent(I, E)).length).toBe(1);
    const rows = await query(I, sql`select status from public.event_invites where event_id = ${E}::uuid and invitee_id = auth.uid()`);
    expect(rows).toEqual([{ status: 'pending' }]);
    expect(await inviteNotificationCount(I, E)).toBe(2);

    // Inviting again while it is pending changes nothing and sends nothing.
    await inviteFriend(H, E, I);
    expect(await inviteNotificationCount(I, E)).toBe(2);
  });

  it('a private party opens only for an invite the host sent, not one a guest sent', async () => {
    const { H, C, E } = await fixture();
    const [guestInvitee, hostInvitee] = await Promise.all([
      createUser({ verified: true }),
      createUser({ verified: true }),
    ]);
    await befriend(C, guestInvitee);
    await befriend(H, hostInvitee);
    // invite_friend refuses guests on a private party now; this is a row from before 0028.
    await insertInviteRow(E, C, guestInvitee);
    await expectShutOut(guestInvitee, E);

    await insertInviteRow(E, H, hostInvitee);
    expect(await sees(hostInvitee, E)).toBe(true);
    expect((await getEvent(hostInvitee, E)).length).toBe(1);
  });

  it('unstarred close friend loses it; one who joined first keeps get_event, list_attendees and messages but not nearby_events', async () => {
    const { H, C, E } = await fixture();
    const C2 = await createUser({ verified: true });
    await befriend(H, C2);
    await addCloseFriend(H, C2);
    await join(C, E);
    await query(C, sql`insert into public.messages (event_id, profile_id, body) values (${E}::uuid, auth.uid(), 'hi all')`);

    await removeCloseFriend(H, C);
    await removeCloseFriend(H, C2);

    expect(await sees(C2, E)).toBe(false);
    expect(await getEvent(C2, E)).toEqual([]);

    expect(await sees(C, E)).toBe(false);
    expect((await getEvent(C, E)).length).toBe(1);
    expect((await listAttendees(C, E)).length).toBeGreaterThan(0);
    const msgs = await query(C, sql`select body from public.messages where event_id = ${E}::uuid`);
    expect(msgs.map((m) => m.body)).toEqual(['hi all']);
  });

  it('unfriend removes the close-friend row; after befriending again the party stays hidden', async () => {
    const { H, C, E } = await fixture();
    expect(await closeFriendIds(H)).toEqual([C.id]);
    await unfriend(C, H);
    expect(await closeFriendIds(H)).toEqual([]);
    expect(await query(H, sql`select 1 from public.close_friends`)).toEqual([]);

    await befriend(H, C);
    expect(await closeFriendIds(H)).toEqual([]);
    expect(await sees(C, E)).toBe(false);
    expect(await getEvent(C, E)).toEqual([]);
    await expect(join(C, E)).rejects.toEqual(NO_JOIN);
  });

  it('a block either way hides it from a starred close friend and from a pending invitee; join raises', { timeout: 60_000 }, async () => {
    // The host blocks them.
    const a = await fixture();
    await block(a.H, a.C);
    await block(a.H, a.I);
    await expectShutOut(a.C, a.E);
    await expectShutOut(a.I, a.E);
    expect(await closeFriendIds(a.H)).toEqual([]);

    // They block the host.
    const b = await fixture();
    await block(b.C, b.H);
    await block(b.I, b.H);
    await expectShutOut(b.C, b.E);
    await expectShutOut(b.I, b.E);
    expect(await closeFriendIds(b.H)).toEqual([]);
  });

  it("nobody reads another owner's close_friends rows; list_close_friend_ids returns only the caller's", async () => {
    const { H, C, F } = await fixture();
    await addCloseFriend(H, F);
    await addCloseFriend(C, H);
    expect(await query(C, sql`select * from public.close_friends where owner_id = ${H.id}::uuid`)).toEqual([]);
    expect((await query(C, sql`select owner_id, friend_id from public.close_friends`)).map((r) => r.friend_id)).toEqual([
      H.id,
    ]);
    expect(await query(F, sql`select 1 from public.close_friends`)).toEqual([]);
    expect((await closeFriendIds(H)).sort()).toEqual([C.id, F.id].sort());
    expect(await closeFriendIds(C)).toEqual([H.id]);
    expect(await closeFriendIds(F)).toEqual([]);
  });

  it('nobody writes close_friends directly', async () => {
    const { H, F } = await fixture();
    await expect(
      query(H, sql`insert into public.close_friends (owner_id, friend_id) values (auth.uid(), ${F.id}::uuid)`),
    ).rejects.toThrow();
  });

  it('add_close_friend on a non-friend raises "You can only add friends to close friends"', async () => {
    const { H, S } = await fixture();
    await expect(addCloseFriend(H, S)).rejects.toThrow('You can only add friends to close friends');
    await expect(query(H, sql`select public.add_close_friend(p_friend_id => ${S.id}::uuid)`)).rejects.toEqual(
      new UserError('You can only add friends to close friends'),
    );
  });

  it('only the host can invite to a private party', async () => {
    const { H, C, F, I, E } = await fixture();
    const pal = await createUser({ verified: true });
    await befriend(C, pal);
    await befriend(I, pal);
    await expect(inviteFriend(C, E, pal)).rejects.toEqual(HOST_ONLY);
    await expect(inviteFriend(I, E, pal)).rejects.toEqual(HOST_ONLY);
    // The host still can.
    await inviteFriend(H, E, F);
    expect(await sees(F, E)).toBe(true);

    // A friend of a friends-only host can still invite.
    const { id: friendsOnly } = await createEvent(H, { visibility: 'friends', precision: 'exact', ...TRUE_POINT });
    await inviteFriend(C, friendsOnly, pal);
    expect(
      await query(C, sql`select 1 from public.event_invites where event_id = ${friendsOnly}::uuid and invitee_id = ${pal.id}::uuid`),
    ).toHaveLength(1);
  });

  it('anon cannot execute add_close_friend, remove_close_friend, list_close_friend_ids, is_close_friend_of', async () => {
    const H = await createUser({ verified: true });
    const rows = await query(
      H,
      sql`select has_function_privilege('anon', 'public.add_close_friend(uuid)', 'execute') as add,
                 has_function_privilege('anon', 'public.remove_close_friend(uuid)', 'execute') as remove,
                 has_function_privilege('anon', 'public.list_close_friend_ids()', 'execute') as list,
                 has_function_privilege('anon', 'public.is_close_friend_of(uuid)', 'execute') as is_cf,
                 has_function_privilege('authenticated', 'public.add_close_friend(uuid)', 'execute') as auth_add,
                 has_function_privilege('authenticated', 'public.is_close_friend_of(uuid)', 'execute') as auth_is_cf`,
    );
    expect(rows[0]).toEqual({ add: false, remove: false, list: false, is_cf: false, auth_add: true, auth_is_cf: false });
  });

  it('a close friend cannot probe whose list they are on without a real private party', async () => {
    const { H, C, E } = await fixture();
    const { id: publicEvent } = await createEvent(H, { visibility: 'public', precision: 'exact', ...TRUE_POINT });
    const probe = async (eventId: string | null) =>
      (
        await query(
          C,
          eventId
            ? sql`select public.can_access_event_row(${H.id}::uuid, 'private', ${eventId}::uuid) as ok`
            : sql`select public.can_access_event_row(${H.id}::uuid, 'private', gen_random_uuid()) as ok`,
        )
      )[0].ok;
    expect(await probe(null)).toBe(false);
    expect(await probe(publicEvent)).toBe(false);
    expect(await probe(E)).toBe(true); // control: the real private party
    await expect(query(C, sql`select public.is_close_friend_of(${H.id}::uuid)`)).rejects.toThrow();
  });

  it('result columns unchanged', async () => {
    const H = await createUser({ verified: true });
    const rows = await query(
      H,
      sql`select pg_get_function_result('public.list_friends()'::regprocedure) as friends,
                 pg_get_function_result('public.nearby_events(double precision,double precision,integer)'::regprocedure) as nearby`,
    );
    expect(rows[0].friends).toBe(
      'TABLE(friend_id uuid, handle text, avatar_url text, active_event_id uuid, active_event_title text)',
    );
    expect(rows[0].nearby).toBe(
      'TABLE(id uuid, host_id uuid, host_handle text, title text, description text, theme text, photo_url text, ' +
        'latitude double precision, longitude double precision, open_to_strangers boolean, ' +
        'starts_at timestamp with time zone, ends_at timestamp with time zone, attendee_count bigint, ' +
        'location_name text, friends_going bigint, location_precision text, approximate boolean, visibility text)',
    );
  });
});

describe('0028 refuses to run before 0027 (local Supabase)', () => {
  it('the guard passes on the current schema and raises once browse_events is gone', async () => {
    const file = readFileSync(joinPath(__dirname, '../../../supabase/migrations/0028_close_friends.sql'), 'utf8');
    const guard = /-- guard:begin\r?\n([\s\S]*?)-- guard:end/.exec(file)?.[1];
    expect(guard).toBeDefined();
    await asSuperuserRolledBack(async (q) => {
      await q(guard!);
      await q(
        'drop function public.browse_events(double precision, double precision, double precision, double precision, timestamptz, timestamptz, text)',
      );
      await expect(q(guard!)).rejects.toThrow('0028 needs 0027 applied first');
    });
  });
});
