import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import type { Env } from '../src/config/env';
import { localEnvJwks } from './helpers/local-env';
import { TRUE_POINT } from './helpers/privacy';
import { closeSeed, createEvent, createUser, deleteSeededUsers, enableLink, setBanned } from './helpers/seed';

const env = localEnvJwks();

async function makeApp(e: Env): Promise<NestExpressApplication> {
  const mod = await Test.createTestingModule({ imports: [AppModule.register(e)] }).compile();
  const a = mod.createNestApplication<NestExpressApplication>({ bodyParser: false });
  configureApp(a, e);
  await a.init();
  return a;
}

let app: NestExpressApplication;
beforeAll(async () => {
  app = await makeApp(env);
});
afterAll(async () => {
  await app?.close();
  await deleteSeededUsers();
  await closeSeed();
});

const call = (method: 'get' | 'post' | 'patch' | 'delete', path: string, token?: string) => {
  const r = request(app.getHttpServer())[method](path);
  return token ? r.set('Authorization', `Bearer ${token}`) : r;
};

const input = (over: Record<string, unknown> = {}) => ({
  title: 'Write test hangout',
  description: 'desc',
  vibe: 'Coffee',
  latitude: TRUE_POINT.lat,
  longitude: TRUE_POINT.lng,
  locationName: 'Somewhere',
  startsAt: new Date(Date.now() + 3600_000).toISOString(),
  endsAt: new Date(Date.now() + 3 * 3600_000).toISOString(),
  photoUrl: null,
  precision: 'exact',
  visibility: 'public',
  ...over,
});
const photoBase = `${env.SUPABASE_URL.replace(/\/+$/, '')}/storage/v1/object/public/event-photos/`;
const at = TRUE_POINT;
const attendeeIds = (body: { attendees: { id: string }[] }) => body.attendees.map((a) => a.id);

describe('hangout writes', () => {
  it('requires a signed-in user', async () => {
    expect((await call('post', '/v1/events').send(input())).status).toBe(401);
  });

  it('an unverified user cannot create (verbatim P0001 text)', async () => {
    const u = await createUser({ verified: false });
    const res = await call('post', '/v1/events', u.token).send(input());
    expect(res.status).toBe(400);
    expect(res.body.error.message).toBe('Save your account to create a hangout');
  });

  it('creates, edits and deletes an own event; deleting another host event is 404', async () => {
    const host = await createUser({ verified: true });
    const other = await createUser({ verified: true });
    const created = await call('post', '/v1/events', host.token).send(input({ photoUrl: `${photoBase}a.jpg` }));
    expect(created.status).toBe(201);
    const id = created.body.id as string;
    expect(id).toMatch(/^[0-9a-f-]{36}$/);

    const patched = await call('patch', `/v1/events/${id}`, host.token).send(input({ title: 'Renamed' }));
    expect(patched.status).toBe(204);
    const got = await call('get', `/v1/events/${id}`, host.token);
    expect(got.body.title).toBe('Renamed');

    expect((await call('delete', `/v1/events/${id}`, other.token)).status).toBe(404);
    expect((await call('delete', `/v1/events/${id}`, host.token)).status).toBe(204);
    expect((await call('delete', `/v1/events/${id}`, host.token)).status).toBe(404);
  });

  it('rejects an invalid body and a malformed id', async () => {
    const host = await createUser({ verified: true });
    expect((await call('post', '/v1/events', host.token).send({ title: '' })).status).toBe(400);
    expect((await call('patch', '/v1/events/not-a-uuid', host.token).send(input())).status).toBe(404);
    expect((await call('delete', '/v1/events/not-a-uuid', host.token)).status).toBe(404);
  });

  it('rejects an external photoUrl on create and edit', async () => {
    const host = await createUser({ verified: true });
    const bad = input({ photoUrl: 'https://evil.example/x.jpg' });
    const res = await call('post', '/v1/events', host.token).send(bad);
    expect(res.status).toBe(400);
    expect(res.body.error.message).toBe('Use a photo uploaded to Hangout');
    const ev = await createEvent(host, { visibility: 'public', precision: 'exact', ...at });
    expect((await call('patch', `/v1/events/${ev.id}`, host.token).send(bad)).status).toBe(400);
  });

  it('rejects photoUrl traversal, backslash, other host and query forms; accepts a valid one', async () => {
    const host = await createUser({ verified: true });
    const bucket = photoBase;
    const root = bucket.slice(0, bucket.indexOf('/storage/'));
    const bad = [
      `${bucket}../avatars/x.jpg`,
      `${bucket}%2e%2e/avatars/x.jpg`,
      `${bucket}%2E%2E/avatars/x.jpg`,
      `${bucket}..%2favatars/x.jpg`,
      `${bucket}..\\avatars\\x.jpg`,
      `${bucket}.\t./avatars/x.jpg`,
      `${bucket}.\r./avatars/x.jpg`,
      `${bucket}.\n./avatars/x.jpg`,
      ` ${bucket}a.jpg`,
      `${bucket}a.jpg?x=1`,
      `${bucket}a.jpg#f`,
      `${bucket}`,
      `http://evil.example/storage/v1/object/public/event-photos/a.jpg`,
      `${root}.evil.example/storage/v1/object/public/event-photos/a.jpg`,
    ];
    for (const photoUrl of bad) {
      const res = await call('post', '/v1/events', host.token).send(input({ photoUrl }));
      expect(res.status, photoUrl).toBe(400);
    }
    const ok = await call('post', '/v1/events', host.token).send(input({ photoUrl: `${bucket}u/a%20b.jpg` }));
    expect(ok.status).toBe(201);
  });

  it('PATCH by a non-host or on an unknown id is 404 and changes nothing', async () => {
    const host = await createUser({ verified: true });
    const other = await createUser({ verified: true });
    const created = await call('post', '/v1/events', host.token).send(input({ title: 'Mine' }));
    const id = created.body.id as string;
    const res = await call('patch', `/v1/events/${id}`, other.token).send(input({ title: 'Hijacked' }));
    expect(res.status).toBe(404);
    expect((await call('get', `/v1/events/${id}`, host.token)).body.title).toBe('Mine');
    const ghost = await call('patch', '/v1/events/00000000-0000-4000-8000-000000000000', host.token).send(input());
    expect(ghost.status).toBe(404);
  });

  it('duplicate and link-enable on another host event are refused', async () => {
    const host = await createUser({ verified: true });
    const other = await createUser({ verified: true });
    const ev = await createEvent(host, { visibility: 'private', precision: 'exact', ...at });
    const startsAt = new Date(Date.now() + 86400_000).toISOString();
    const dup = await call('post', `/v1/events/${ev.id}/duplicate`, other.token).send({ startsAt });
    expect(dup.status).toBeGreaterThanOrEqual(400);
    expect(dup.status).toBeLessThan(500);
    const link = await call('post', `/v1/events/${ev.id}/link`, other.token);
    expect(link.status).toBeGreaterThanOrEqual(400);
    expect(link.status).toBeLessThan(500);
  });

  it('a banned user cannot join', async () => {
    const host = await createUser({ verified: true });
    const guest = await createUser({ verified: true });
    const ev = await createEvent(host, { visibility: 'public', precision: 'exact', ...at });
    await setBanned(guest, true);
    const res = await call('post', `/v1/events/${ev.id}/join`, guest.token).send({});
    expect(res.status).toBe(400);
    expect(res.body.error.message).toBe('Your account is suspended');
  });

  it('joins a public event and leaves it', async () => {
    const host = await createUser({ verified: true });
    const guest = await createUser({ verified: true });
    const ev = await createEvent(host, { visibility: 'public', precision: 'exact', ...at });
    expect((await call('post', `/v1/events/${ev.id}/join`, guest.token).send({})).status).toBe(204);
    let d = await call('get', `/v1/events/${ev.id}`, guest.token);
    expect(attendeeIds(d.body)).toContain(guest.id);
    expect((await call('delete', `/v1/events/${ev.id}/join`, guest.token)).status).toBe(204);
    d = await call('get', `/v1/events/${ev.id}`, guest.token);
    expect(attendeeIds(d.body)).not.toContain(guest.id);
  });

  it('joins a private event with the right k; a wrong k is never 204', async () => {
    const host = await createUser({ verified: true });
    const guest = await createUser({ verified: true });
    const stranger = await createUser({ verified: true });
    const ev = await createEvent(host, { visibility: 'private', precision: 'exact', ...at });
    const token = await enableLink(host, ev.id);

    const wrong = await call('post', `/v1/events/${ev.id}/join`, stranger.token).send({
      k: '00000000-0000-4000-8000-000000000000',
    });
    expect(wrong.status).toBeGreaterThanOrEqual(400);
    expect(wrong.status).toBeLessThan(500);
    expect((await call('post', `/v1/events/${ev.id}/join`, stranger.token).send({ k: 'nope' })).status).toBe(400);

    expect((await call('post', `/v1/events/${ev.id}/join`, guest.token).send({ k: token })).status).toBe(204);
    const d = await call('get', `/v1/events/${ev.id}`, guest.token);
    expect(attendeeIds(d.body)).toContain(guest.id);
  });

  it('enables then disables the link; the old token stops working', async () => {
    const host = await createUser({ verified: true });
    const guest = await createUser({ verified: true });
    const ev = await createEvent(host, { visibility: 'private', precision: 'exact', ...at });
    const en = await call('post', `/v1/events/${ev.id}/link`, host.token);
    expect(en.status).toBe(200);
    const k = en.body.token as string;
    expect((await call('get', `/v1/events/${ev.id}?k=${k}`, guest.token)).status).toBe(200);
    expect((await call('delete', `/v1/events/${ev.id}/link`, host.token)).status).toBe(204);
    expect((await call('get', `/v1/events/${ev.id}?k=${k}`, guest.token)).status).toBe(404);
  });

  it('repeats a hangout at a new time', async () => {
    const host = await createUser({ verified: true });
    const ev = await call('post', '/v1/events', host.token).send(input({ title: 'Weekly run' }));
    const startsAt = new Date(Date.now() + 7 * 86400_000).toISOString();
    const dup = await call('post', `/v1/events/${ev.body.id}/duplicate`, host.token).send({ startsAt });
    expect(dup.status).toBe(201);
    expect(dup.body.id).not.toBe(ev.body.id);
    const d = await call('get', `/v1/events/${dup.body.id}`, host.token);
    expect(d.body.title).toBe('Weekly run');
    const bad = await call('post', `/v1/events/${ev.body.id}/duplicate`, host.token).send({ startsAt: 'tomorrow' });
    expect(bad.status).toBe(400);
  });
});
