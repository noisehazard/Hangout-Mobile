import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { localEnvJwks } from './helpers/local-env';
import { query } from './helpers/privacy';
import {
  closeSeed,
  createEvent,
  createUser,
  deleteSeededUsers,
  join,
  setAvatar,
  setEventPhoto,
} from './helpers/seed';

/*
 * I4: photo_url and avatar_url are rendered as images by every client, so the API never emits
 * one that isn't this project's storage URL, whatever is in the row.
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

// A spot of its own so other suites' events don't land in these boxes.
const at = { lat: -12.05, lng: -77.04 };
const area = new URLSearchParams({
  minLat: String(at.lat - 0.02),
  minLng: String(at.lng - 0.02),
  maxLat: String(at.lat + 0.02),
  maxLng: String(at.lng + 0.02),
}).toString();
const get = (path: string, token?: string) => {
  const r = request(app.getHttpServer()).get(path);
  return token ? r.set('Authorization', `Bearer ${token}`) : r;
};
const storage = env.SUPABASE_URL.replace(/\/+$/, '') + '/storage/v1/object/public';
const GOOD_PHOTO = `${storage}/event-photos/ok.jpg`;
const BAD = ['https://evil.example/x.jpg', 'not a url'];

describe('photo URLs on read', () => {
  for (const bad of BAD) {
    it(`a hangout whose photo_url is ${JSON.stringify(bad)} comes out with photoUrl null`, async () => {
      const host = await createUser({ verified: true });
      const viewer = await createUser({ verified: true });
      const { id } = await createEvent(host, { visibility: 'public', precision: 'exact', ...at });
      const { id: okId } = await createEvent(host, { visibility: 'public', precision: 'exact', ...at });
      await setEventPhoto(id, bad);
      await setEventPhoto(okId, GOOD_PHOTO);

      const pub = await get(`/v1/public/events?${area}`);
      expect(pub.status).toBe(200);
      const pubCards = new Map(pub.body.events.map((e: { id: string; photoUrl: unknown }) => [e.id, e.photoUrl]));
      expect(pubCards.get(id)).toBeNull();
      expect(pubCards.get(okId)).toBe(GOOD_PHOTO);

      const signed = await get(`/v1/events?${area}`, viewer.token);
      expect(signed.status).toBe(200);
      const cards = new Map(signed.body.events.map((e: { id: string; photoUrl: unknown }) => [e.id, e.photoUrl]));
      expect(cards.get(id)).toBeNull();
      expect(cards.get(okId)).toBe(GOOD_PHOTO);

      const pubDetail = await get(`/v1/public/events/${id}`);
      expect(pubDetail.status).toBe(200);
      expect(pubDetail.body.photoUrl).toBeNull();
      const detail = await get(`/v1/events/${id}`, viewer.token);
      expect(detail.status).toBe(200);
      expect(detail.body.photoUrl).toBeNull();
    });
  }
});

describe('avatar URLs on read', () => {
  it('host, attendee, chat author and /v1/me avatars outside the avatars bucket come out null', async () => {
    const host = await createUser({ verified: true });
    const guest = await createUser({ verified: true });
    const goodAvatar = `${storage}/avatars/${guest.id}/avatar.jpg?v=1732200000000`;
    await setAvatar(host, 'https://evil.example/pixel.gif');
    await setAvatar(guest, goodAvatar);
    const { id } = await createEvent(host, { visibility: 'public', precision: 'exact', ...at });
    await join(host, id);
    await join(guest, id);
    await query(host, sql`insert into public.messages (event_id, profile_id, body) values (${id}::uuid, auth.uid(), 'hi')`);

    const detail = await get(`/v1/events/${id}`, guest.token);
    expect(detail.body.host.avatarUrl).toBeNull();
    const avatars = new Map(detail.body.attendees.map((a: { id: string; avatarUrl: unknown }) => [a.id, a.avatarUrl]));
    expect(avatars.get(host.id)).toBeNull();
    expect(avatars.get(guest.id)).toBe(goodAvatar);

    const msgs = await get(`/v1/events/${id}/messages`, guest.token);
    expect(msgs.body.messages[0].author.avatarUrl).toBeNull();

    expect((await get('/v1/me', host.token)).body.avatarUrl).toBeNull();
    expect((await get('/v1/me', guest.token)).body.avatarUrl).toBe(goodAvatar);
  });
});
