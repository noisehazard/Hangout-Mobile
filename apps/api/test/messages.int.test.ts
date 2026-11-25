import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { localEnvJwks } from './helpers/local-env';
import { TRUE_POINT } from './helpers/privacy';
import { block, closeSeed, createEvent, createUser, deleteSeededUsers, join, seedDb, setBanned } from './helpers/seed';
import { sql } from 'drizzle-orm';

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

const call = (method: 'get' | 'post', path: string, token?: string) => {
  const r = request(app.getHttpServer())[method](path);
  return token ? r.set('Authorization', `Bearer ${token}`) : r;
};

async function setup() {
  const host = await createUser({ verified: true });
  const { id: eventId } = await createEvent(host, { visibility: 'public', precision: 'exact', ...TRUE_POINT });
  return { host, eventId };
}

describe('hangout chat', () => {
  it('requires sign-in', async () => {
    const { eventId } = await setup();
    expect((await call('get', `/v1/events/${eventId}/messages`)).status).toBe(401);
  });

  it('an attendee posts and then reads their message', async () => {
    const { eventId } = await setup();
    const u = await createUser({ verified: true });
    await join(u, eventId);
    const posted = await call('post', `/v1/events/${eventId}/messages`, u.token).send({ body: '  hello  ' });
    expect(posted.status).toBe(201);
    expect(posted.body.body).toBe('hello');
    expect(posted.body.author).toEqual({ id: u.id, handle: u.handle, avatarUrl: null });
    const list = await call('get', `/v1/events/${eventId}/messages`, u.token);
    expect(list.status).toBe(200);
    expect(list.body.messages.map((m: { id: string }) => m.id)).toEqual([posted.body.id]);
  });

  it('a non-attendee can read (200) but posting is 403', async () => {
    const { eventId } = await setup();
    const u = await createUser({ verified: true });
    expect((await call('get', `/v1/events/${eventId}/messages`, u.token)).status).toBe(200);
    const res = await call('post', `/v1/events/${eventId}/messages`, u.token).send({ body: 'hi' });
    expect(res.status).toBe(403);
    expect(res.body.error).toEqual({ code: 'forbidden', message: 'Join this hangout to chat' });
  });

  it('a banned attendee cannot post', async () => {
    const { eventId } = await setup();
    const u = await createUser({ verified: true });
    await join(u, eventId);
    await setBanned(u, true);
    const res = await call('post', `/v1/events/${eventId}/messages`, u.token).send({ body: 'hi' });
    expect(res.status).toBe(403);
  });

  it('an attendee the host blocked cannot post or read', async () => {
    const { host, eventId } = await setup();
    const u = await createUser({ verified: true });
    await join(u, eventId);
    expect((await call('post', `/v1/events/${eventId}/messages`, u.token).send({ body: 'before' })).status).toBe(201);
    await block(host, u);
    const res = await call('post', `/v1/events/${eventId}/messages`, u.token).send({ body: 'after' });
    expect(res.status).toBe(403);
    const list = await call('get', `/v1/events/${eventId}/messages`, u.token);
    expect(list.status === 404 || (list.status === 200 && list.body.messages.length === 0)).toBe(true);
  });

  it("nobody can post in a banned host's hangout", async () => {
    const { host, eventId } = await setup();
    const u = await createUser({ verified: true });
    await join(u, eventId);
    await setBanned(host, true);
    expect((await call('post', `/v1/events/${eventId}/messages`, u.token).send({ body: 'hi' })).status).toBe(403);
  });

  it('hides messages by an author the reader is blocked with', async () => {
    const { eventId } = await setup();
    const a = await createUser({ verified: true });
    const b = await createUser({ verified: true });
    await join(a, eventId);
    await join(b, eventId);
    await call('post', `/v1/events/${eventId}/messages`, a.token).send({ body: 'from a' });
    await block(b, a);
    const list = await call('get', `/v1/events/${eventId}/messages`, b.token);
    expect(list.body.messages).toEqual([]);
  });

  it('rejects bad bodies and bad ids', async () => {
    const { eventId } = await setup();
    const u = await createUser({ verified: true });
    await join(u, eventId);
    const long = await call('post', `/v1/events/${eventId}/messages`, u.token).send({ body: 'x'.repeat(1001) });
    expect(long.status).toBe(400);
    expect(long.body.error.code).toBe('bad_request');
    expect((await call('post', `/v1/events/${eventId}/messages`, u.token).send({ body: '   ' })).status).toBe(400);
    expect((await call('get', `/v1/events/${eventId}/messages?before=yesterday`, u.token)).status).toBe(400);
    expect((await call('get', '/v1/events/nope/messages', u.token)).status).toBe(404);
  });

  it('pages: newest 50 ascending, `before` is inclusive of the cursor', async () => {
    const { eventId } = await setup();
    const u = await createUser({ verified: true });
    await join(u, eventId);
    await seedDb().asCaller(u.claims, (tx) =>
      tx.execute(sql`
        insert into public.messages (event_id, profile_id, body, created_at)
        select ${eventId}::uuid, auth.uid(), 'm' || g, now() - (60 - g) * interval '1 minute'
        from generate_series(1, 55) g`),
    );
    const first = await call('get', `/v1/events/${eventId}/messages`, u.token);
    const bodies = first.body.messages.map((m: { body: string }) => m.body);
    expect(bodies).toHaveLength(50);
    expect(bodies[0]).toBe('m6');
    expect(bodies[49]).toBe('m55');
    const before = first.body.messages[0].createdAt as string;
    const older = await call('get', `/v1/events/${eventId}/messages?before=${encodeURIComponent(before)}`, u.token);
    expect(older.status).toBe(200);
    expect(older.body.messages.map((m: { body: string }) => m.body)).toEqual(['m1', 'm2', 'm3', 'm4', 'm5', 'm6']);
  });

  it('inclusive cursor: a same-millisecond message across the page boundary is not skipped', async () => {
    const { eventId } = await setup();
    const u = await createUser({ verified: true });
    await join(u, eventId);
    await seedDb().asCaller(u.claims, async (tx) => {
      await tx.execute(sql`
        insert into public.messages (event_id, profile_id, body, created_at) values
          (${eventId}::uuid, auth.uid(), 'A', timestamptz '2026-01-01 00:00:00.000100+00'),
          (${eventId}::uuid, auth.uid(), 'B', timestamptz '2026-01-01 00:00:00.000900+00')`);
      await tx.execute(sql`
        insert into public.messages (event_id, profile_id, body, created_at)
        select ${eventId}::uuid, auth.uid(), 'n' || g, timestamptz '2026-01-01 00:01:00+00' + g * interval '1 second'
        from generate_series(1, 49) g`);
    });
    const first = await call('get', `/v1/events/${eventId}/messages`, u.token);
    expect(first.body.messages).toHaveLength(50);
    expect(first.body.messages[0].body).toBe('B');
    const before = first.body.messages[0].createdAt as string;
    const older = await call('get', `/v1/events/${eventId}/messages?before=${encodeURIComponent(before)}`, u.token);
    expect(older.body.messages.map((m: { body: string }) => m.body)).toEqual(['A', 'B']);
  });
});
