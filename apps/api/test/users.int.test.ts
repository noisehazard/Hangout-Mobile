import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { LOCAL_SUPABASE_URL, localEnvJwks } from './helpers/local-env';
import { befriend, block, closeSeed, createEvent, createUser, deleteSeededUsers, setAvatar } from './helpers/seed';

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

type Method = 'get' | 'post' | 'put' | 'delete' | 'patch';
const call = (method: Method, path: string, token?: string) => {
  const r = request(app.getHttpServer())[method](path);
  return token ? r.set('Authorization', `Bearer ${token}`) : r;
};
const ZERO = '00000000-0000-4000-8000-000000000000';
const avatarUrl = (id: string, v = '123') =>
  `${LOCAL_SUPABASE_URL}/storage/v1/object/public/avatars/${id}/avatar.jpg?v=${v}`;

describe('users, reports and me (profiles)', () => {
  it('401 without a token on every new route', async () => {
    const routes: [Method, string][] = [
      ['get', `/v1/users/${ZERO}`],
      ['put', `/v1/users/${ZERO}/block`],
      ['delete', `/v1/users/${ZERO}/block`],
      ['post', '/v1/reports'],
      ['get', '/v1/me/blocked'],
      ['patch', '/v1/me'],
    ];
    for (const [m, p] of routes) expect([m, p, (await call(m, p)).status]).toEqual([m, p, 401]);
  });

  it('non-UUID id is 404 Not found', async () => {
    const u = await createUser({ verified: true });
    for (const [m, p] of [
      ['get', '/v1/users/nope'],
      ['put', '/v1/users/nope/block'],
      ['delete', '/v1/users/nope/block'],
    ] as [Method, string][]) {
      const res = await call(m, p, u.token);
      expect([p, res.status, res.body.error.message]).toEqual([p, 404, 'Not found']);
    }
  });

  it('profile of a stranger: relationship none, mutualFriends counts', async () => {
    const a = await createUser({ verified: true });
    const b = await createUser({ verified: true });
    const m = await createUser({ verified: true });
    await befriend(a, m);
    await befriend(b, m);
    const res = await call('get', `/v1/users/${b.id}`, a.token);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      id: b.id,
      handle: b.handle,
      verified: true,
      mutualFriends: 1,
      relationship: 'none',
      requestId: null,
    });
    expect(typeof res.body.memberSince).toBe('string');
  });

  it('self, friends, outgoing and incoming relationships with requestId', async () => {
    const a = await createUser({ verified: true });
    const f = await createUser({ verified: true });
    const o = await createUser({ verified: true });
    const i = await createUser({ verified: true });
    await befriend(a, f);
    await call('post', '/v1/friends/requests', a.token).send({ handle: o.handle });
    await call('post', '/v1/friends/requests', i.token).send({ handle: a.handle });
    expect((await call('get', `/v1/users/${a.id}`, a.token)).body.relationship).toBe('self');
    const fr = await call('get', `/v1/users/${f.id}`, a.token);
    expect(fr.body.relationship).toBe('friends');
    expect(fr.body.requestId).toBeNull();
    const out = await call('get', `/v1/users/${o.id}`, a.token);
    expect(out.body.relationship).toBe('outgoing');
    expect(out.body.requestId).toEqual(expect.any(String));
    const inc = await call('get', `/v1/users/${i.id}`, a.token);
    expect(inc.body.relationship).toBe('incoming');
    const reqs = await call('get', '/v1/friends/requests', a.token);
    expect(inc.body.requestId).toBe(reqs.body.requests[0].id);
  });

  it('blocked by them is a 404 with no handle or avatar', async () => {
    const a = await createUser({ verified: true });
    const b = await createUser({ verified: true });
    await setAvatar(b, avatarUrl(b.id));
    await block(b, a);
    const res = await call('get', `/v1/users/${b.id}`, a.token);
    expect(res.status).toBe(404);
    expect(res.body.error.message).toBe("This profile isn't available.");
    expect(JSON.stringify(res.body)).not.toContain(b.handle);
    expect(JSON.stringify(res.body)).not.toContain('avatars');
  });

  it('an unknown user is a 404', async () => {
    const a = await createUser({ verified: true });
    const res = await call('get', `/v1/users/${ZERO}`, a.token);
    expect(res.status).toBe(404);
    expect(res.body.error.message).toBe("This profile isn't available.");
  });

  it('blocking a UUID with no profile is a 404, not a 500', async () => {
    const a = await createUser({ verified: true });
    const res = await call('put', `/v1/users/${ZERO}/block`, a.token);
    expect(res.status).toBe(404);
    expect(res.body.error.message).toBe("This profile isn't available.");
  });

  it('i_blocked: stripped fields, handle kept', async () => {
    const a = await createUser({ verified: true });
    const b = await createUser({ verified: true });
    await setAvatar(b, avatarUrl(b.id));
    await block(a, b);
    const res = await call('get', `/v1/users/${b.id}`, a.token);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      id: b.id,
      handle: b.handle,
      avatarUrl: null,
      verified: false,
      memberSince: null,
      mutualFriends: 0,
      relationship: 'i_blocked',
      requestId: null,
      bio: null,
      hangouts: [],
    });
  });

  it('block then unblock round-trip, listed in /v1/me/blocked', async () => {
    const a = await createUser({ verified: true });
    const b = await createUser({ verified: true });
    expect((await call('put', `/v1/users/${b.id}/block`, a.token)).status).toBe(204);
    expect((await call('get', `/v1/users/${b.id}`, a.token)).body.relationship).toBe('i_blocked');
    const list = await call('get', '/v1/me/blocked', a.token);
    expect(list.status).toBe(200);
    expect(list.body.blocked).toEqual([{ id: b.id, handle: b.handle, avatarUrl: null }]);
    expect((await call('delete', `/v1/users/${b.id}/block`, a.token)).status).toBe(204);
    expect((await call('get', `/v1/users/${b.id}`, a.token)).body.relationship).toBe('none');
    expect((await call('get', '/v1/me/blocked', a.token)).body.blocked).toEqual([]);
  });

  it('report with a bad reason is 400, a good one is 204', async () => {
    const a = await createUser({ verified: true });
    const b = await createUser({ verified: true });
    const bad = await call('post', '/v1/reports', a.token).send({ targetType: 'user', targetId: b.id, reason: 'Rude' });
    expect(bad.status).toBe(400);
    for (const reason of ['Inappropriate', 'Spam or scam', 'Safety concern']) {
      const ok = await call('post', '/v1/reports', a.token).send({ targetType: 'user', targetId: b.id, reason });
      expect([reason, ok.status]).toEqual([reason, 204]);
    }
  });

  it('PATCH handle: saved and returned in Me; taken is a 400 with the verbatim text', async () => {
    const a = await createUser({ verified: true });
    const b = await createUser({ verified: true });
    const name = `n_${Math.random().toString(36).slice(2, 10)}`;
    const ok = await call('patch', '/v1/me', a.token).send({ handle: `  ${name} ` });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ id: a.id, handle: name });
    const taken = await call('patch', '/v1/me', b.token).send({ handle: name });
    expect(taken.status).toBe(400);
    expect(taken.body.error.message).toBe('That handle is already taken');
    const bad = await call('patch', '/v1/me', b.token).send({ handle: 'ab' });
    expect(bad.status).toBe(400);
    expect(bad.body.error.message).toBe('Handle must be 3-20 letters, numbers, or underscores');
    expect((await call('patch', '/v1/me', b.token).send({ handle: '  ' })).body.error.message).toBe('Enter a handle');
    expect((await call('patch', '/v1/me', b.token).send({})).status).toBe(400);
  });

  it('PATCH avatarUrl: own valid URL saved, null clears', async () => {
    const a = await createUser({ verified: true });
    const url = avatarUrl(a.id, '1700000000000');
    const ok = await call('patch', '/v1/me', a.token).send({ avatarUrl: url });
    expect(ok.status).toBe(200);
    expect(ok.body.avatarUrl).toBe(url);
    expect((await call('get', '/v1/me', a.token)).body.avatarUrl).toBe(url);
    const cleared = await call('patch', '/v1/me', a.token).send({ avatarUrl: null });
    expect(cleared.status).toBe(200);
    expect(cleared.body.avatarUrl).toBeNull();
  });

  it('PATCH avatarUrl: anything but the callers exact avatar URL is 400', async () => {
    const a = await createUser({ verified: true });
    const b = await createUser({ verified: true });
    const base = `${LOCAL_SUPABASE_URL}/storage/v1/object/public`;
    const bad = [
      avatarUrl(b.id),
      `${base}/event-photos/${a.id}/avatar.jpg?v=1`,
      `https://evil.example/storage/v1/object/public/avatars/${a.id}/avatar.jpg?v=1`,
      `${base}/avatars/${a.id}/avatar.jpg/extra?v=1`,
      `${base}/avatars/${a.id}/other.jpg?v=1`,
      `${base}/avatars/${a.id}/avatar.jpg`,
      `${base}/avatars/${a.id}/avatar.jpg?v=`,
      avatarUrl(a.id, 'abc'),
      avatarUrl(a.id, '1234567890123456'),
      `${avatarUrl(a.id)}&x=1`,
      `${avatarUrl(a.id)}#frag`,
      ` ${avatarUrl(a.id)}`,
      `${base}/avatars/../avatars/${a.id}/avatar.jpg?v=1`,
      'not a url',
      '',
    ];
    for (const u of bad) {
      const res = await call('patch', '/v1/me', a.token).send({ avatarUrl: u });
      expect([u, res.status, res.body.error?.message]).toEqual([u, 400, "That isn't a valid avatar"]);
    }
    expect((await call('get', '/v1/me', a.token)).body.avatarUrl).toBeNull();
  });

  it('a bio is set through PATCH /v1/me, trimmed, shown on the profile, and cleared with null', async () => {
    const ana = await createUser({ verified: true });
    const viewer = await createUser({ verified: true });

    const set = await call('patch', '/v1/me', ana.token).send({ bio: '  Board games and long walks.  ' });
    expect([set.status, set.body.bio]).toEqual([200, 'Board games and long walks.']);
    expect((await call('get', `/v1/users/${ana.id}`, viewer.token)).body.bio).toBe('Board games and long walks.');

    const long = await call('patch', '/v1/me', ana.token).send({ bio: 'x'.repeat(161) });
    expect([long.status, long.body.error?.message]).toEqual([400, 'Bios are at most 160 characters']);

    const blank = await call('patch', '/v1/me', ana.token).send({ bio: '   ' });
    expect([blank.status, blank.body.bio]).toEqual([200, null]);
    await call('patch', '/v1/me', ana.token).send({ bio: 'Back again' });
    const cleared = await call('patch', '/v1/me', ana.token).send({ bio: null });
    expect([cleared.status, cleared.body.bio]).toEqual([200, null]);
  });

  it('someone you blocked shows no bio and no hangouts', async () => {
    const ana = await createUser({ verified: true });
    const viewer = await createUser({ verified: true });
    await call('patch', '/v1/me', ana.token).send({ bio: 'Hello' });
    await createEvent(ana, { visibility: 'public', precision: 'exact', lat: 47.02, lng: 28.83 });
    await block(viewer, ana);
    const res = await call('get', `/v1/users/${ana.id}`, viewer.token);
    expect([res.status, res.body.relationship, res.body.bio, res.body.hangouts]).toEqual([200, 'i_blocked', null, []]);
  });

  it("lists the hangouts someone hosts that you may see: upcoming ones, friends-only only for friends", async () => {
    const host = await createUser({ verified: true });
    const friend = await createUser({ verified: true });
    const stranger = await createUser({ verified: true });
    await befriend(host, friend);

    const soon = new Date(Date.now() + 3600_000);
    const later = new Date(Date.now() + 2 * 3600_000);
    const pub = await createEvent(host, { visibility: 'public', precision: 'exact', lat: 47.02, lng: 28.83, theme: 'games', startsAt: later, endsAt: new Date(later.getTime() + 3600_000) });
    const friendsOnly = await createEvent(host, { visibility: 'friends', precision: 'exact', lat: 47.02, lng: 28.83, startsAt: soon, endsAt: new Date(soon.getTime() + 3600_000) });

    const asStranger = await call('get', `/v1/users/${host.id}`, stranger.token);
    expect(asStranger.status).toBe(200);
    expect(asStranger.body.hangouts.map((h: { id: string }) => h.id)).toEqual([pub.id]);
    expect(asStranger.body.hangouts[0]).toMatchObject({ vibe: 'games', goingCount: expect.any(Number) });
    expect(asStranger.body.hangouts[0]).not.toHaveProperty('latitude');

    const asFriend = await call('get', `/v1/users/${host.id}`, friend.token);
    expect(asFriend.body.hangouts.map((h: { id: string }) => h.id)).toEqual([friendsOnly.id, pub.id]);
  });
});
