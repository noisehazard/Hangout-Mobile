import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { localEnvJwks } from './helpers/local-env';
import { TRUE_POINT } from './helpers/privacy';
import {
  addCloseFriend,
  befriend,
  closeSeed,
  createEvent,
  createUser,
  deleteSeededUsers,
  invite,
} from './helpers/seed';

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

type Method = 'get' | 'post' | 'put' | 'delete';
const call = (method: Method, path: string, token?: string) => {
  const r = request(app.getHttpServer())[method](path);
  return token ? r.set('Authorization', `Bearer ${token}`) : r;
};
const ZERO = '00000000-0000-4000-8000-000000000000';
const at = TRUE_POINT;
const ev = (host: Awaited<ReturnType<typeof createUser>>, visibility: 'public' | 'friends' | 'private') =>
  createEvent(host, { visibility, precision: 'exact', lat: at.lat, lng: at.lng });

describe('friends API', () => {
  it('every friends route returns 401 without a token', async () => {
    const routes: [Method, string][] = [
      ['get', '/v1/friends'],
      ['get', '/v1/friends/requests'],
      ['post', '/v1/friends/requests'],
      ['post', `/v1/friends/requests/${ZERO}/accept`],
      ['post', `/v1/friends/requests/${ZERO}/decline`],
      ['delete', `/v1/friends/${ZERO}`],
      ['put', `/v1/friends/${ZERO}/close`],
      ['delete', `/v1/friends/${ZERO}/close`],
      ['get', '/v1/invites'],
      ['post', `/v1/invites/${ZERO}/accept`],
      ['post', `/v1/invites/${ZERO}/decline`],
      ['post', `/v1/events/${ZERO}/invites`],
    ];
    for (const [m, p] of routes) expect([m, p, (await call(m, p)).status]).toEqual([m, p, 401]);
  });

  it('non-UUID ids are 404 Not found', async () => {
    const u = await createUser({ verified: true });
    const res = await call('put', '/v1/friends/nope/close', u.token);
    expect(res.status).toBe(404);
    expect(res.body.error.message).toBe('Not found');
  });

  it('send by handle, accept, then both see each other with closeFriend false', async () => {
    const a = await createUser({ verified: true });
    const b = await createUser({ verified: true });
    const sent = await call('post', '/v1/friends/requests', a.token).send({ handle: `@${b.handle}` });
    expect(sent.status).toBe(204);
    const reqs = await call('get', '/v1/friends/requests', b.token);
    expect(reqs.status).toBe(200);
    expect(reqs.body.requests).toHaveLength(1);
    expect(reqs.body.requests[0].from.id).toBe(a.id);
    const acc = await call('post', `/v1/friends/requests/${reqs.body.requests[0].id}/accept`, b.token);
    expect(acc.status).toBe(204);
    const ga = await call('get', '/v1/friends', a.token);
    const gb = await call('get', '/v1/friends', b.token);
    expect(ga.body.friends).toEqual([expect.objectContaining({ id: b.id, closeFriend: false, activeHangout: null })]);
    expect(gb.body.friends).toEqual([expect.objectContaining({ id: a.id, closeFriend: false })]);
  });

  it('decline removes a request; DELETE /v1/friends/:id unfriends', async () => {
    const a = await createUser({ verified: true });
    const b = await createUser({ verified: true });
    const c = await createUser({ verified: true });
    await call('post', '/v1/friends/requests', a.token).send({ handle: c.handle });
    const reqs = await call('get', '/v1/friends/requests', c.token);
    expect((await call('post', `/v1/friends/requests/${reqs.body.requests[0].id}/decline`, c.token)).status).toBe(204);
    expect((await call('get', '/v1/friends/requests', c.token)).body.requests).toEqual([]);
    await befriend(a, b);
    expect((await call('delete', `/v1/friends/${b.id}`, a.token)).status).toBe(204);
    expect((await call('get', '/v1/friends', b.token)).body.friends).toEqual([]);
  });

  it('send to an unknown handle is a 400 with the verbatim P0001 text', async () => {
    const a = await createUser({ verified: true });
    const res = await call('post', '/v1/friends/requests', a.token).send({ handle: 'no_such_handle_zz' });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toBe('No one found with that handle');
  });

  it('an empty handle is a 400 with the schema message', async () => {
    const a = await createUser({ verified: true });
    const res = await call('post', '/v1/friends/requests', a.token).send({ handle: '  ' });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toBe('Enter a handle');
  });

  it('PUT close then GET shows true; DELETE close shows false; never leaks to the friend', async () => {
    const a = await createUser({ verified: true });
    const b = await createUser({ verified: true });
    await befriend(a, b);
    expect((await call('put', `/v1/friends/${b.id}/close`, a.token)).status).toBe(204);
    expect((await call('get', '/v1/friends', a.token)).body.friends[0].closeFriend).toBe(true);
    const own = await call('get', '/v1/friends', b.token);
    expect(own.body.friends[0].closeFriend).toBe(false);
    expect(JSON.stringify(own.body)).not.toContain('"closeFriend":true');
    expect((await call('delete', `/v1/friends/${b.id}/close`, a.token)).status).toBe(204);
    expect((await call('get', '/v1/friends', a.token)).body.friends[0].closeFriend).toBe(false);
  });

  it('PUT close on a non-friend is a 400', async () => {
    const a = await createUser({ verified: true });
    const b = await createUser({ verified: true });
    const res = await call('put', `/v1/friends/${b.id}/close`, a.token);
    expect(res.status).toBe(400);
    expect(res.body.error.message).toBe('You can only add friends to close friends');
  });

  it('invite flow: host invites, invitee lists, accepts, is an attendee', async () => {
    const host = await createUser({ verified: true });
    const guest = await createUser({ verified: true });
    await befriend(host, guest);
    const e = await ev(host, 'friends');
    const res = await call('post', `/v1/events/${e.id}/invites`, host.token).send({ friendId: guest.id });
    expect(res.status).toBe(204);
    const list = await call('get', '/v1/invites', guest.token);
    expect(list.body.invites).toHaveLength(1);
    expect(list.body.invites[0]).toMatchObject({ hangout: { id: e.id }, fromHandle: host.handle });
    expect((await call('post', `/v1/invites/${list.body.invites[0].id}/accept`, guest.token)).status).toBe(204);
    const detail = await call('get', `/v1/events/${e.id}`, guest.token);
    expect(detail.body.attendees.map((x: { id: string }) => x.id)).toContain(guest.id);
    expect((await call('get', '/v1/invites', guest.token)).body.invites).toEqual([]);
  });

  it('bad invite bodies are 400 and bad event ids 404', async () => {
    const host = await createUser({ verified: true });
    expect((await call('post', `/v1/events/${ZERO}/invites`, host.token).send({ friendId: 'x' })).status).toBe(400);
    expect((await call('post', '/v1/events/nope/invites', host.token).send({ friendId: ZERO })).status).toBe(404);
  });

  it('only the host invites to a private hangout; a friend may invite to a friends-only one', async () => {
    const host = await createUser({ verified: true });
    const close = await createUser({ verified: true });
    const other = await createUser({ verified: true });
    await befriend(host, close);
    await addCloseFriend(host, close);
    await befriend(close, other);
    const priv = await ev(host, 'private');
    const res = await call('post', `/v1/events/${priv.id}/invites`, close.token).send({ friendId: other.id });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toBe('Only the host can invite people to a private hangout');

    const friendsOnly = await ev(host, 'friends');
    const ok = await call('post', `/v1/events/${friendsOnly.id}/invites`, close.token).send({ friendId: other.id });
    expect(ok.status).toBe(204);
  });

  it('activeHangout shows a live hangout the caller can see and null for a private one they cannot', async () => {
    const a = await createUser({ verified: true });
    const b = await createUser({ verified: true });
    await befriend(a, b);
    const live = await ev(b, 'friends');
    const seen = await call('get', '/v1/friends', a.token);
    expect(seen.body.friends[0].activeHangout).toEqual({ id: live.id, title: expect.any(String) });

    const c = await createUser({ verified: true });
    const d = await createUser({ verified: true });
    await befriend(c, d);
    await ev(d, 'private');
    expect((await call('get', '/v1/friends', c.token)).body.friends[0].activeHangout).toBeNull();
  });

  it('GET /v1/invites lists an invite created by the seed helper', async () => {
    const host = await createUser({ verified: true });
    const g = await createUser({ verified: true });
    await befriend(host, g);
    const e = await ev(host, 'friends');
    await invite(host, g, e.id);
    expect((await call('get', '/v1/invites', g.token)).body.invites).toHaveLength(1);
  });
});
