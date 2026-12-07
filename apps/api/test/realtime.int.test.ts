import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LOCAL_SUPABASE_URL } from './helpers/local-env';
import { TRUE_POINT } from './helpers/privacy';
import {
  closeSeed,
  createEvent,
  createUser,
  deleteSeededUsers,
  enableLink,
  join,
  joinByLink,
  localApiKey,
  type SeededUser,
  seedDb,
} from './helpers/seed';

/*
 * The web chat receives new messages over Supabase Realtime with the visitor's own JWT, so row-level
 * security decides who gets a row. This probes the real local Realtime service: an attendee gets an
 * insert, and someone who can't access a private hangout gets nothing. Skipped when Realtime isn't up,
 * except under CI, where it fails instead.
 */

const WAIT_MS = 5_000;
const QUIET_MS = 3_000;

async function realtimeUp(): Promise<boolean> {
  try {
    const key = await localApiKey('anon');
    const res = await fetch(`${LOCAL_SUPABASE_URL}/realtime/v1/api/ping`, {
      headers: { apikey: key },
      signal: AbortSignal.timeout(2_000),
    });
    return res.status < 500;
  } catch {
    return false;
  }
}

let up = false;
beforeAll(async () => {
  // A just-started stack can take a few seconds to answer.
  for (let tries = 0; tries < 15 && !(up = await realtimeUp()); tries++) await new Promise((r) => setTimeout(r, 2_000));
  if (!up && process.env.CI) {
    // In CI a missing Realtime is a broken stack, not a reason to skip the chat delivery check.
    throw new Error('Supabase Realtime is not reachable at http://127.0.0.1:54321 and CI is set; failing instead of skipping.');
  }
  if (up) await warmUp();
  if (!up) {
    console.warn(
      'SKIPPING realtime.int.test.ts: Supabase Realtime is not reachable at http://127.0.0.1:54321. ' +
        'Start the local stack without excluding realtime (see scripts/local-db.md).',
    );
  }
}, 90_000);

type Row = { id: string; event_id: string; body: string };
const clients: SupabaseClient[] = [];

/** A client signed in as `user`, subscribed to INSERTs on `messages` for `eventId`; resolves once joined. */
async function listen(user: SeededUser, eventId: string): Promise<Row[]> {
  const client = createClient(LOCAL_SUPABASE_URL, await localApiKey('anon'), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  clients.push(client);
  await client.realtime.setAuth(user.token);
  const received: Row[] = [];
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Realtime channel did not subscribe in time')), WAIT_MS);
    client
      .channel(`probe:${eventId}:${user.id}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages', filter: `event_id=eq.${eventId}` },
        (p) => received.push(p.new as Row),
      )
      .subscribe((status, err) => {
        if (status === 'SUBSCRIBED') {
          clearTimeout(timer);
          resolve();
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          clearTimeout(timer);
          reject(err ?? new Error(`Realtime channel ${status}`));
        }
      });
  });
  return received;
}

const post = (user: SeededUser, eventId: string, body: string) =>
  seedDb().asCaller(user.claims, (tx) =>
    tx.execute(sql`insert into public.messages (event_id, profile_id, body) values (${eventId}::uuid, ${user.id}::uuid, ${body})`),
  );

async function until(cond: () => boolean, ms: number): Promise<void> {
  const end = Date.now() + ms;
  while (!cond() && Date.now() < end) await new Promise((r) => setTimeout(r, 50));
}

/**
 * On a fresh stack (every CI run) Realtime reports SUBSCRIBED before its database listener is ready,
 * so the first inserts are missed. Post probes into a throwaway hangout until one arrives, so the
 * checks below measure who receives rows rather than how long Realtime takes to wake up.
 */
async function warmUp(): Promise<void> {
  const host = await createUser({ verified: true });
  const guest = await createUser({ verified: true });
  const { id: eventId } = await createEvent(host, { visibility: 'public', precision: 'exact', ...TRUE_POINT });
  await join(guest, eventId);
  const end = Date.now() + 60_000;
  let got: Row[] | null = null;
  while (!got) {
    try {
      got = await listen(guest, eventId);
    } catch (e) {
      // Just after start the socket itself can refuse connections; keep trying until the deadline.
      if (Date.now() > end) throw e;
      await new Promise((r) => setTimeout(r, 2_000));
    }
  }
  for (let i = 0; got.length === 0 && Date.now() < end; i++) {
    await post(guest, eventId, `warm-up ${i}`);
    await until(() => got.length > 0, 2_000);
  }
  if (got.length === 0) throw new Error('Realtime never delivered a message within 60 s of subscribing');
}

afterAll(async () => {
  await Promise.all(clients.map((c) => c.removeAllChannels()));
  await Promise.all(clients.map((c) => c.realtime.disconnect()));
  await deleteSeededUsers();
  await closeSeed();
});

describe('chat over Realtime', () => {
  it('an attendee receives an insert into their hangout', async (ctx) => {
    if (!up) ctx.skip();
    const host = await createUser({ verified: true });
    const guest = await createUser({ verified: true });
    const { id: eventId } = await createEvent(host, { visibility: 'public', precision: 'exact', ...TRUE_POINT });
    const poster = await createUser({ verified: true });
    await join(guest, eventId);
    await join(poster, eventId);

    const got = await listen(guest, eventId);
    await post(poster, eventId, 'hello from a friend');
    await until(() => got.length > 0, WAIT_MS);
    expect(got.map((r) => r.body)).toEqual(['hello from a friend']);
  });

  it("someone who can't access a private hangout receives nothing", async (ctx) => {
    if (!up) ctx.skip();
    const host = await createUser({ verified: true });
    const member = await createUser({ verified: true });
    const outsider = await createUser({ verified: true });
    const { id: eventId } = await createEvent(host, { visibility: 'private', precision: 'exact', ...TRUE_POINT });

    await joinByLink(member, eventId, await enableLink(host, eventId));

    const outsiderGot = await listen(outsider, eventId);
    const memberGot = await listen(member, eventId); // control: Realtime is delivering for this event
    await post(member, eventId, 'secret plans');
    await until(() => memberGot.length > 0, WAIT_MS);
    expect(memberGot).toHaveLength(1);
    await new Promise((r) => setTimeout(r, QUIET_MS));
    expect(outsiderGot).toEqual([]);
  });
});
