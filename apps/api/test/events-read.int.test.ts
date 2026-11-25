import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EventCardSchema, EventDetailSchema, EventListSchema } from '@hangout/shared';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import type { Env } from '../src/config/env';
import { localEnvJwks } from './helpers/local-env';
import { expectFuzzed, nearbyIds, TRUE_POINT } from './helpers/privacy';
import {
  befriend,
  block,
  closeSeed,
  createEvent,
  createUser,
  deleteSeededUsers,
  enableLink,
  join,
  joinByLink,
  setBanned,
} from './helpers/seed';

async function makeApp(e: Env): Promise<NestExpressApplication> {
  const mod = await Test.createTestingModule({ imports: [AppModule.register(e)] }).compile();
  const a = mod.createNestApplication<NestExpressApplication>({ bodyParser: false });
  configureApp(a, e);
  await a.init();
  return a;
}

let app: NestExpressApplication;
beforeAll(async () => {
  app = await makeApp(localEnvJwks());
});
afterAll(async () => {
  await app?.close();
  await deleteSeededUsers();
  await closeSeed();
});

const at = TRUE_POINT;
const box = (d = 0.02) => ({
  minLat: at.lat - d,
  minLng: at.lng - d,
  maxLat: at.lat + d,
  maxLng: at.lng + d,
});
const get = (path: string, token?: string) => {
  const r = request(app.getHttpServer()).get(path);
  return token ? r.set('Authorization', `Bearer ${token}`) : r;
};
const qs = (o: Record<string, string | number>) =>
  '?' + new URLSearchParams(Object.entries(o).map(([k, v]) => [k, String(v)])).toString();
const ids = (body: { events: { id: string }[] }) => body.events.map((e) => e.id);

describe('GET /v1/events (signed-in Discover)', () => {
  it('returns the ids nearby_events returns for the same area, as full cards', async () => {
    const host = await createUser({ verified: true });
    const viewer = await createUser({ verified: true });
    const a = await createEvent(host, { visibility: 'public', precision: 'exact', ...at, theme: 'Coffee' });
    const b = await createEvent(host, { visibility: 'public', precision: 'approximate', ...at, theme: 'Music' });

    const res = await get('/v1/events' + qs(box()), viewer.token);
    expect(res.status).toBe(200);
    const list = EventListSchema.parse(res.body);
    for (const e of list.events) EventCardSchema.parse(e);
    expect(res.body.truncated).toBe(false);

    const direct = await nearbyIds(viewer);
    expect(direct).toEqual(expect.arrayContaining([a.id, b.id]));
    expect(ids(res.body)).toEqual(expect.arrayContaining([a.id, b.id]));
    for (const id of ids(res.body)) expect(direct).toContain(id);

    const card = res.body.events.find((e: { id: string }) => e.id === a.id);
    expect(card.host).toMatchObject({ id: host.id, handle: host.handle });
    expect(card.host).toHaveProperty('avatarUrl');
    expect(card).toMatchObject({ vibe: 'Coffee', approximate: false });
  });

  it('filters by vibe and by time window', async () => {
    const host = await createUser({ verified: true });
    const viewer = await createUser({ verified: true });
    const now = Date.now();
    const soon = await createEvent(host, {
      visibility: 'public',
      precision: 'exact',
      ...at,
      theme: 'Sports',
      startsAt: new Date(now + 5 * 3600_000),
      endsAt: new Date(now + 6 * 3600_000),
    });
    const live = await createEvent(host, { visibility: 'public', precision: 'exact', ...at, theme: 'Drinks' });

    const sports = await get('/v1/events' + qs({ ...box(), vibe: 'Sports' }), viewer.token);
    expect(ids(sports.body)).toContain(soon.id);
    expect(ids(sports.body)).not.toContain(live.id);

    const nowIso = new Date(now).toISOString();
    const spanningNow = await get('/v1/events' + qs({ ...box(), from: nowIso, to: nowIso }), viewer.token);
    expect(ids(spanningNow.body)).toContain(live.id);
    expect(ids(spanningNow.body)).not.toContain(soon.id);

    // Live events sort before upcoming ones.
    const all = ids((await get('/v1/events' + qs(box()), viewer.token)).body);
    expect(all.indexOf(live.id)).toBeLessThan(all.indexOf(soon.id));
  });

  it('hides a blocking host from Discover and from the detail route', async () => {
    const host = await createUser({ verified: true });
    const viewer = await createUser({ verified: true });
    const ev = await createEvent(host, { visibility: 'public', precision: 'exact', ...at });
    expect(ids((await get('/v1/events' + qs(box()), viewer.token)).body)).toContain(ev.id);
    expect((await get(`/v1/events/${ev.id}`, viewer.token)).status).toBe(200);
    await block(host, viewer);
    expect(ids((await get('/v1/events' + qs(box()), viewer.token)).body)).not.toContain(ev.id);
    const res = await get(`/v1/events/${ev.id}`, viewer.token);
    expect(res.status).toBe(404);
    expect(res.body.error).toEqual({ code: 'not_found', message: 'This hangout is private or no longer exists' });
  });

  it('fuzzes an approximate event until the caller joins', async () => {
    const host = await createUser({ verified: true });
    const viewer = await createUser({ verified: true });
    const ev = await createEvent(host, { visibility: 'public', precision: 'approximate', ...at });
    const before = (await get('/v1/events' + qs(box()), viewer.token)).body.events.find(
      (e: { id: string }) => e.id === ev.id,
    );
    expect(before.approximate).toBe(true);
    expectFuzzed({ ...before, approximate: before.approximate });

    await join(viewer, ev.id);
    const after = (await get('/v1/events' + qs(box()), viewer.token)).body.events.find(
      (e: { id: string }) => e.id === ev.id,
    );
    expect(after.approximate).toBe(false);
    expect(after.latitude).toBeCloseTo(at.lat, 6);
    expect(after.longitude).toBeCloseTo(at.lng, 6);
  });

  it('answers a very wide box with 200 and truncated: true', async () => {
    const viewer = await createUser({ verified: true });
    const res = await get('/v1/events' + qs({ minLat: 30, minLng: -10, maxLat: 60, maxLng: 40 }), viewer.token);
    expect(res.status).toBe(200);
    expect(res.body.truncated).toBe(true);
    EventListSchema.parse(res.body);
  });

  it('rejects an inverted box, bad numbers and bad dates with 400', async () => {
    const viewer = await createUser({ verified: true });
    const inv = await get('/v1/events' + qs({ ...box(), minLat: at.lat + 1 }), viewer.token);
    expect(inv.status).toBe(400);
    expect(inv.body.error).toEqual({ code: 'bad_request', message: 'Invalid area' });
    expect((await get('/v1/events' + qs({ ...box(), maxLng: 'abc' }), viewer.token)).status).toBe(400);
    expect((await get('/v1/events', viewer.token)).status).toBe(400);
    expect((await get('/v1/events' + qs({ ...box(), from: 'yesterday' }), viewer.token)).status).toBe(400);
  });

  it('answers antimeridian views (longitudes beyond +-180) with 200 and truncated: true', async () => {
    const viewer = await createUser({ verified: true });
    for (const lng of [{ minLng: 170, maxLng: 190 }, { minLng: -200, maxLng: -170 }]) {
      const res = await get('/v1/events' + qs({ minLat: 0, maxLat: 10, ...lng }), viewer.token);
      expect(res.status).toBe(200);
      expect(res.body.truncated).toBe(true);
    }
  });

  it('requires a token', async () => {
    expect((await get('/v1/events' + qs(box()))).status).toBe(401);
    expect((await get('/v1/events/00000000-0000-4000-8000-000000000000')).status).toBe(401);
    expect((await get('/v1/me/events')).status).toBe(401);
  });
});

describe('GET /v1/events/:id', () => {
  it('shows a friends event to a non-friend only with the share token', async () => {
    const host = await createUser({ verified: true });
    const stranger = await createUser({ verified: true });
    const ev = await createEvent(host, { visibility: 'friends', precision: 'exact', ...at });
    const token = await enableLink(host, ev.id);

    expect((await get(`/v1/events/${ev.id}`, stranger.token)).status).toBe(404);
    expect((await get(`/v1/events/${ev.id}?k=${token}`, stranger.token)).status).toBe(200);
    expect((await get(`/v1/events/${ev.id}?k=00000000-0000-4000-8000-000000000000`, stranger.token)).status).toBe(404);
    expect((await get(`/v1/events/not-a-uuid`, stranger.token)).status).toBe(404);
    expect((await get(`/v1/events/${ev.id}?k=zzz`, stranger.token)).status).toBe(404);
  });

  it('gives the link token to the host only, and reports isHost / isGoing and attendees', async () => {
    const host = await createUser({ verified: true });
    const friend = await createUser({ verified: true });
    await befriend(host, friend);
    const ev = await createEvent(host, { visibility: 'friends', precision: 'exact', ...at });
    const token = await enableLink(host, ev.id);

    const asHost = await get(`/v1/events/${ev.id}`, host.token);
    expect(asHost.status).toBe(200);
    const hostView = EventDetailSchema.parse(asHost.body);
    expect(hostView).toMatchObject({ isHost: true, linkToken: token, attendees: [], precision: 'exact' });

    const before = EventDetailSchema.parse((await get(`/v1/events/${ev.id}`, friend.token)).body);
    expect(before).toMatchObject({ isHost: false, isGoing: false, linkToken: null });
    expect(JSON.stringify(before)).not.toContain(token);

    await join(friend, ev.id);
    const after = EventDetailSchema.parse((await get(`/v1/events/${ev.id}`, friend.token)).body);
    expect(after.isGoing).toBe(true);
    expect(after.linkToken).toBeNull();
    expect(after.attendees.map((p) => p.id)).toContain(friend.id);
    expect(after.host.id).toBe(host.id);
  });
});

describe('link joiners', () => {
  it('keep access to the hangout and its attendees after joining through a share link', async () => {
    const host = await createUser({ verified: true });
    const joiner = await createUser({ verified: true });
    const stranger = await createUser({ verified: true });
    const ev = await createEvent(host, { visibility: 'private', precision: 'exact', ...at });
    const token = await enableLink(host, ev.id);

    expect((await get(`/v1/events/${ev.id}`, joiner.token)).status).toBe(404);
    await joinByLink(joiner, ev.id, token);

    const res = await get(`/v1/events/${ev.id}`, joiner.token);
    expect(res.status).toBe(200);
    const d = EventDetailSchema.parse(res.body);
    expect(d.isGoing).toBe(true);
    expect(d.attendees.map((p) => p.id)).toContain(joiner.id);
    expect(d.linkToken).toBeNull();
    // Someone who has not joined still gets nothing without the token.
    expect((await get(`/v1/events/${ev.id}`, stranger.token)).status).toBe(404);
  });
});

describe('GET /v1/me/events', () => {
  it("hides a banned host's hangouts from signed-in readers, but not from the host", async () => {
    const host = await createUser({ verified: true });
    const guest = await createUser({ verified: true });
    const ev = await createEvent(host, { visibility: 'public', precision: 'exact', ...at });
    await join(guest, ev.id);
    expect(ids((await get('/v1/me/events', guest.token)).body)).toContain(ev.id);
    await setBanned(host, true);
    expect(ids((await get('/v1/events' + qs(box()), guest.token)).body)).not.toContain(ev.id);
    expect((await get(`/v1/events/${ev.id}`, guest.token)).status).toBe(404);
    expect(ids((await get('/v1/me/events', guest.token)).body)).not.toContain(ev.id);
    expect(ids((await get('/v1/me/events', host.token)).body)).toContain(ev.id);
    expect((await get(`/v1/events/${ev.id}`, host.token)).status).toBe(200);
  });

  it('a viewer the host blocked cannot join a public hangout by its id', async () => {
    const host = await createUser({ verified: true });
    const viewer = await createUser({ verified: true });
    const ev = await createEvent(host, { visibility: 'public', precision: 'exact', ...at });
    await block(host, viewer);
    const res = await request(app.getHttpServer())
      .post(`/v1/events/${ev.id}/join`)
      .set('Authorization', `Bearer ${viewer.token}`);
    expect(res.status).not.toBe(204);
    expect(ids((await get('/v1/me/events', viewer.token)).body)).not.toContain(ev.id);
  });

  it('lists the events the caller hosts or joined', async () => {
    const host = await createUser({ verified: true });
    const guest = await createUser({ verified: true });
    const mine = await createEvent(host, { visibility: 'public', precision: 'exact', ...at });
    const other = await createEvent(host, { visibility: 'public', precision: 'exact', ...at });
    await join(guest, other.id);

    const h = await get('/v1/me/events', host.token);
    expect(h.status).toBe(200);
    expect(EventListSchema.parse(h.body).truncated).toBe(false);
    expect(ids(h.body)).toEqual(expect.arrayContaining([mine.id, other.id]));
    const g = await get('/v1/me/events', guest.token);
    expect(ids(g.body)).toContain(other.id);
    expect(ids(g.body)).not.toContain(mine.id);
  });
});
