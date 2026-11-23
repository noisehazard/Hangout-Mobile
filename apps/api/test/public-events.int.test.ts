import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PublicEventCardStrictSchema, PublicEventDetailStrictSchema, PublicEventListSchema } from '@hangout/shared';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import type { Env } from '../src/config/env';
import { localEnvJwks } from './helpers/local-env';
import { block, closeSeed, createEvent, createUser, deleteSeededUsers, disableLink, enableLink } from './helpers/seed';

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

// A spot of its own so other suites' events don't land in these boxes.
const at = { lat: -33.9, lng: 151.2 };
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

describe('/v1/public/events (local Supabase)', () => {
  it('lists public events in the exact allow-listed shape, without any host identity', async () => {
    const host = await createUser({ verified: true });
    const ev = await createEvent(host, {
      visibility: 'public',
      precision: 'exact',
      ...at,
      theme: 'Coffee',
      locationName: 'Secret Cafe',
    });
    const res = await get('/v1/public/events' + qs(box()));
    expect(res.status).toBe(200);
    expect(PublicEventListSchema.parse(res.body).events.length).toBeGreaterThan(0);
    for (const e of res.body.events) PublicEventCardStrictSchema.parse(e);
    const mine = res.body.events.find((e: { id: string }) => e.id === ev.id);
    expect(mine).toMatchObject({ vibe: 'Coffee', goingCount: 0, business: null });
    expect(typeof mine.latitude).toBe('number');
    expect(res.body.truncated).toBe(false);
    const text = JSON.stringify(res.body);
    expect(text).not.toContain(host.id);
    expect(text).not.toContain(host.handle);
    expect(text).not.toContain('Secret Cafe');
  });

  it('answers antimeridian views (longitudes beyond +-180) with 200', async () => {
    for (const lng of [{ minLng: 170, maxLng: 190 }, { minLng: -200, maxLng: -170 }]) {
      const res = await get('/v1/public/events' + qs({ minLat: 0, maxLat: 10, ...lng }));
      expect(res.status).toBe(200);
      expect(res.body.truncated).toBe(false);
    }
  });

  it('filters by vibe', async () => {
    const host = await createUser({ verified: true });
    const ev = await createEvent(host, { visibility: 'public', precision: 'exact', ...at, theme: 'Sports' });
    const hit = await get('/v1/public/events' + qs({ ...box(), vibe: 'Sports' }));
    expect(hit.body.events.map((e: { id: string }) => e.id)).toContain(ev.id);
    const miss = await get('/v1/public/events' + qs({ ...box(), vibe: 'Nonexistent' }));
    expect(miss.body.events).toEqual([]);
  });

  it('rejects an inverted box, bad numbers and bad dates with 400', async () => {
    const inv = await get('/v1/public/events' + qs({ ...box(), minLat: at.lat + 1 }));
    expect(inv.status).toBe(400);
    expect(inv.body.error).toEqual({ code: 'bad_request', message: 'Invalid area' });
    expect((await get('/v1/public/events' + qs({ ...box(), minLat: 'abc' }))).status).toBe(400);
    expect((await get('/v1/public/events')).status).toBe(400);
    const badDate = await get('/v1/public/events' + qs({ ...box(), from: 'yesterday' }));
    expect(badDate.status).toBe(400);
    expect((await get('/v1/public/events' + qs({ ...box(), from: new Date().toISOString() }))).status).toBe(200);
  });

  it('shows a friends event only through its link token, and not after the link is disabled', async () => {
    const host = await createUser({ verified: true });
    const ev = await createEvent(host, { visibility: 'friends', precision: 'exact', ...at });
    const token = await enableLink(host, ev.id);

    const list = await get('/v1/public/events' + qs(box()));
    expect(list.body.events.map((e: { id: string }) => e.id)).not.toContain(ev.id);
    expect((await get(`/v1/public/events/${ev.id}`)).status).toBe(404);

    const ok = await get(`/v1/public/events/${ev.id}?k=${token}`);
    expect(ok.status).toBe(200);
    PublicEventDetailStrictSchema.parse(ok.body);
    expect(ok.body.visibility).toBe('friends');
    expect(JSON.stringify(ok.body)).not.toContain(host.id);
    expect(JSON.stringify(ok.body)).not.toContain(token);

    await disableLink(host, ev.id);
    expect((await get(`/v1/public/events/${ev.id}?k=${token}`)).status).toBe(404);
  });

  it('returns 404 with the envelope for unknown events and malformed ids or tokens', async () => {
    const missing = await get('/v1/public/events/00000000-0000-4000-8000-000000000000');
    expect(missing.status).toBe(404);
    expect(missing.body.error).toEqual({
      code: 'not_found',
      message: 'This hangout is private or no longer exists',
    });
    expect((await get('/v1/public/events/not-a-uuid')).status).toBe(404);
    expect((await get('/v1/public/events/00000000-0000-4000-8000-000000000000?k=zzz')).status).toBe(404);
  });

  it('runs as the signed-in user when a token is sent, so a host block hides the event', async () => {
    const host = await createUser({ verified: true });
    const viewer = await createUser({ verified: true });
    const ev = await createEvent(host, { visibility: 'public', precision: 'exact', ...at });
    expect((await get(`/v1/public/events/${ev.id}`, viewer.token)).status).toBe(200);
    await block(host, viewer);
    expect((await get(`/v1/public/events/${ev.id}`, viewer.token)).status).toBe(404);
    expect((await get(`/v1/public/events/${ev.id}`)).status).toBe(200);
  });

  it('answers 429 rate_limited once an IP passes 60 requests in a window', async () => {
    const limited = await makeApp(localEnvJwks());
    try {
      const url = '/v1/public/events/not-a-uuid';
      for (let i = 0; i < 60; i++) {
        expect((await request(limited.getHttpServer()).get(url)).status).toBe(404);
      }
      const res = await request(limited.getHttpServer()).get(url);
      expect(res.status).toBe(429);
      expect(res.body.error).toEqual({ code: 'rate_limited', message: 'Too many requests. Try again in a minute.' });
      const retryAfter = Number(res.headers['retry-after']);
      expect(retryAfter).toBeGreaterThanOrEqual(1);
      expect(retryAfter).toBeLessThanOrEqual(60);
    } finally {
      await limited.close();
    }
  });
});

describe('/v1/public/listings (local Supabase)', () => {
  it('lists imported events not on the map for a signed-out visitor, with only https links', async () => {
    const { Pool } = await import('pg');
    const { LOCAL_SUPERUSER_URL } = await import('./helpers/local-env');
    const su = new Pool({ connectionString: LOCAL_SUPERUSER_URL, max: 1 });
    const tag = `listing-test-${Date.now()}`;
    const starts = new Date(Date.now() + 2 * 86_400_000);
    const ends = new Date(starts.getTime() + 2 * 3_600_000);
    try {
      await su.query(
        `insert into public.import_listings (source_id, external_id, title, url, theme, location_name, starts_at, ends_at)
         values ('afisha', $1, 'Organ night', 'https://afisha.md/ro/events/x/1', 'Music', 'Sala cu Orgă', $3, $4),
                ('afisha', $2, 'Bad link', 'https://user:pw@afisha.md/x', 'Music', null, $3, $4)`,
        [`${tag}-a`, `${tag}-b`, starts, ends],
      );
      const res = await get('/v1/public/listings');
      expect(res.status).toBe(200);
      const mine = res.body.listings.filter((l: { id: string }) => l.id.includes(tag));
      expect(mine).toEqual([
        {
          id: `afisha.md:${tag}-a`,
          source: 'afisha.md',
          title: 'Organ night',
          url: 'https://afisha.md/ro/events/x/1',
          vibe: 'Music',
          locationName: 'Sala cu Orgă',
          startsAt: starts.toISOString(),
          endsAt: ends.toISOString(),
        },
      ]);
    } finally {
      await su.query('delete from public.import_listings where external_id like $1', [`${tag}-%`]);
      await su.end();
    }
  });
});
