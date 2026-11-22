import { readFileSync } from 'node:fs';
import { join as joinPath } from 'node:path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { UserError } from '../src/db/pg-errors';
import { localEnvJwks } from './helpers/local-env';
import { getEvent, listAttendees, query, TRUE_POINT } from './helpers/privacy';
import {
  asSuperuserRolledBack,
  befriend,
  block,
  closeSeed,
  createEvent,
  createUser,
  deleteSeededUsers,
  disableLink,
  enableLink,
  join,
  joinByLink,
  type SeededUser,
} from './helpers/seed';

/*
 * Ruling 13: the attendee branch 0027 added to can_access_event never reaches across a block
 * with the host, and invite_friend keeps the pre-0027 row predicate (attending is not enough).
 */

const env = localEnvJwks();
let app: NestExpressApplication;
beforeAll(async () => {
  const mod = await Test.createTestingModule({ imports: [AppModule.register(env)] }).compile();
  app = mod.createNestApplication<NestExpressApplication>({ bodyParser: false });
  configureApp(app, env);
  await app.init();
});
afterAll(async () => {
  await app?.close();
  await deleteSeededUsers();
  await closeSeed();
});

const get = (path: string, token: string) =>
  request(app.getHttpServer()).get(path).set('Authorization', `Bearer ${token}`);
const canAccess = async (u: SeededUser, eventId: string) =>
  (await query(u, sql`select public.can_access_event(p_event_id => ${eventId}::uuid) as ok`))[0].ok;
const inviteFriend = (u: SeededUser, eventId: string, friend: SeededUser) =>
  query(u, sql`select public.invite_friend(p_event_id => ${eventId}::uuid, p_friend_id => ${friend.id}::uuid)`);
const post = (u: SeededUser, eventId: string, body: string) =>
  query(u, sql`insert into public.messages (event_id, profile_id, body) values (${eventId}::uuid, auth.uid(), ${body})`);
const NO_INVITE = new UserError("You can't invite people to this hangout");

describe('a host blocks an attendee of a friends-only hangout (local Supabase)', () => {
  it('cuts every read and invite_friend', async () => {
    const host = await createUser({ verified: true });
    const victim = await createUser({ verified: true });
    const other = await createUser({ verified: true });
    const pal = await createUser({ verified: true });
    await befriend(host, victim);
    await befriend(host, other);
    await befriend(victim, pal);
    const { id: eventId } = await createEvent(host, { visibility: 'friends', precision: 'exact', ...TRUE_POINT });
    await join(victim, eventId);
    await join(other, eventId);
    await post(other, eventId, 'see you there');

    // Before the block: full access (control).
    expect(await canAccess(victim, eventId)).toBe(true);
    const before = await get(`/v1/events/${eventId}/messages`, victim.token);
    expect(before.body.messages.map((m: { body: string }) => m.body)).toEqual(['see you there']);
    expect((await listAttendees(victim, eventId)).length).toBeGreaterThan(0);

    await block(host, victim);

    expect(await canAccess(victim, eventId)).toBe(false);
    const msgs = await get(`/v1/events/${eventId}/messages`, victim.token);
    expect(msgs.status).toBe(200);
    expect(msgs.body.messages).toEqual([]);
    expect(await listAttendees(victim, eventId)).toEqual([]);
    expect((await get(`/v1/events/${eventId}`, victim.token)).status).toBe(404);
    await expect(inviteFriend(victim, eventId, pal)).rejects.toEqual(NO_INVITE);
    // The direct table reads the phone app uses.
    expect(await query(victim, sql`select 1 from public.event_attendees where event_id = ${eventId}::uuid`)).toEqual([]);
    expect(await query(victim, sql`select 1 from public.messages where event_id = ${eventId}::uuid`)).toEqual([]);
  });
});

describe('a link joiner after the host disables the link (local Supabase)', () => {
  it('can still read the hangout but cannot invite_friend', async () => {
    const host = await createUser({ verified: true });
    const joiner = await createUser({ verified: true });
    const pal = await createUser({ verified: true });
    await befriend(joiner, pal);
    const { id: eventId } = await createEvent(host, { visibility: 'private', precision: 'exact', ...TRUE_POINT });
    const token = await enableLink(host, eventId);
    await joinByLink(joiner, eventId, token);
    await disableLink(host, eventId);

    expect(await canAccess(joiner, eventId)).toBe(true);
    expect((await getEvent(joiner, eventId)).length).toBe(1);
    expect((await get(`/v1/events/${eventId}`, joiner.token)).status).toBe(200);
    await expect(inviteFriend(joiner, eventId, pal)).rejects.toEqual(NO_INVITE);
  });
});

describe('0027 refuses to run before 0026 (local Supabase)', () => {
  const file = readFileSync(joinPath(__dirname, '../../../supabase/migrations/0027_public_browse.sql'), 'utf8');
  const guard = /-- guard:begin\r?\n([\s\S]*?)-- guard:end/.exec(file)?.[1];

  it('the guard passes on the current schema and raises once authenticated can insert attendees', async () => {
    expect(guard).toBeDefined();
    await asSuperuserRolledBack(async (q) => {
      await q(guard!);
      await q('grant insert on public.event_attendees to authenticated');
      await expect(q(guard!)).rejects.toThrow('0027 needs 0026 applied first');
    });
  });
});
