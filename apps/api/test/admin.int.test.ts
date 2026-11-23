import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AdminReportListSchema, AdminMetricsSchema, PendingImportListSchema } from '@hangout/shared';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { LOCAL_SUPERUSER_URL, localEnvJwks } from './helpers/local-env';
import { closeSeed, createEvent, createUser, deleteSeededUsers } from './helpers/seed';

const env = localEnvJwks();
const su = new Pool({ connectionString: LOCAL_SUPERUSER_URL, max: 1 });
const TAG = `admin-test-${Date.now()}`;
let app: NestExpressApplication;

beforeAll(async () => {
  const mod = await Test.createTestingModule({ imports: [AppModule.register(env)] }).compile();
  app = mod.createNestApplication<NestExpressApplication>({ bodyParser: false });
  configureApp(app, env);
  await app.init();
});
afterAll(async () => {
  const { rows } = await su.query<{ event_id: string | null }>(
    `delete from public.imported_events where external_id like $1 returning event_id`,
    [`${TAG}%`],
  );
  const ids = rows.map((r) => r.event_id).filter(Boolean);
  if (ids.length) await su.query('delete from public.events where id = any($1::uuid[])', [ids]);
  await su.end();
  await app?.close();
  await deleteSeededUsers();
  await closeSeed();
});

type Method = 'get' | 'post' | 'delete';
const call = (method: Method, path: string, token?: string) => {
  const r = request(app.getHttpServer())[method](path);
  return token ? r.set('Authorization', `Bearer ${token}`) : r;
};
const ZERO = '00000000-0000-4000-8000-000000000000';
const ROUTES: [Method, string][] = [
  ['get', '/v1/admin/reports'],
  ['post', `/v1/admin/reports/${ZERO}/resolve`],
  ['delete', `/v1/admin/events/${ZERO}`],
  ['post', `/v1/admin/users/${ZERO}/ban`],
  ['get', '/v1/admin/metrics'],
  ['get', '/v1/admin/imports'],
  ['post', '/v1/admin/imports/approve'],
  ['post', '/v1/admin/imports/reject'],
];

/** A pending afisha row with a point, starting in two days. */
async function pendingImport(suffix: string, title: string): Promise<{ sourceId: string; externalId: string }> {
  const externalId = `${TAG}-${suffix}`;
  await su.query(
    `insert into public.imported_events (source_id, external_id, status, title, description, theme, lat, lng,
                                         location_name, starts_at, ends_at, url, last_seen_at)
     values ('afisha', $1, 'pending', $2, 'A test listing', 'Chill', 47.0105, 28.8638, 'Teatrul Test',
             now() + interval '2 days', now() + interval '2 days 2 hours', 'https://afisha.md/test', now())`,
    [externalId, title],
  );
  return { sourceId: 'afisha', externalId };
}

async function importStatus(externalId: string) {
  const { rows } = await su.query<{ status: string; event_id: string | null }>(
    `select status, event_id from public.imported_events where source_id = 'afisha' and external_id = $1`,
    [externalId],
  );
  return rows[0];
}

describe('/v1/admin (local Supabase)', () => {
  it('401 without a token and 403 for a signed-in non-admin, on every route', async () => {
    const user = await createUser({ verified: true });
    for (const [m, p] of ROUTES) {
      expect([m, p, (await call(m, p)).status]).toEqual([m, p, 401]);
      const res = await call(m, p, user.token).send({ sourceId: 'afisha', externalId: 'x' });
      expect([m, p, res.status, res.body.error?.code]).toEqual([m, p, 403, 'forbidden']);
    }
  });

  it('lists pending imports, approves one onto the map and rejects another', async () => {
    const admin = await createUser({ verified: true, admin: true });
    const a = await pendingImport('a', 'Admin test approve');
    const b = await pendingImport('b', 'Admin test reject');

    const list = await call('get', '/v1/admin/imports', admin.token);
    expect(list.status).toBe(200);
    const { imports } = PendingImportListSchema.parse(list.body);
    const mine = imports.filter((i) => i.externalId.startsWith(TAG));
    expect(mine.map((i) => i.title)).toEqual(['Admin test approve', 'Admin test reject']);
    expect(mine[0]).toMatchObject({ sourceId: 'afisha', source: 'afisha.md', url: 'https://afisha.md/test' });

    const approved = await call('post', '/v1/admin/imports/approve', admin.token).send(a);
    expect(approved.status).toBe(201);
    const row = await importStatus(a.externalId);
    expect(row).toEqual({ status: 'published', event_id: approved.body.id });

    expect((await call('post', '/v1/admin/imports/reject', admin.token).send(b)).status).toBe(204);
    expect((await importStatus(b.externalId))?.status).toBe('rejected');

    const after = PendingImportListSchema.parse((await call('get', '/v1/admin/imports', admin.token)).body);
    expect(after.imports.filter((i) => i.externalId.startsWith(TAG))).toEqual([]);

    // Approving again is a user error, not a crash.
    const again = await call('post', '/v1/admin/imports/approve', admin.token).send(a);
    expect([again.status, again.body.error.code]).toEqual([400, 'user_error']);
  });

  it('a malformed import key is a 400', async () => {
    const admin = await createUser({ verified: true, admin: true });
    for (const body of [{}, { sourceId: 'afisha' }, { sourceId: '', externalId: 'x' }]) {
      expect((await call('post', '/v1/admin/imports/approve', admin.token).send(body)).status).toBe(400);
    }
  });

  it('reports: list, dismiss, remove the event, ban the user', async () => {
    const admin = await createUser({ verified: true, admin: true });
    const reporter = await createUser({ verified: true });
    const host = await createUser({ verified: true });
    const { id: eventId } = await createEvent(host, { visibility: 'public', precision: 'exact', lat: 47.0105, lng: 28.8638 });
    const report = (targetType: 'event' | 'user', targetId: string, reason: string) =>
      call('post', '/v1/reports', reporter.token).send({ targetType, targetId, reason });
    expect((await report('event', eventId, 'Spam or scam')).status).toBe(204);
    expect((await report('user', host.id, 'Inappropriate')).status).toBe(204);
    expect((await report('user', host.id, 'Safety concern')).status).toBe(204);

    const open = async () =>
      AdminReportListSchema.parse((await call('get', '/v1/admin/reports', admin.token)).body).reports.filter(
        (r) => r.reporterHandle === reporter.handle,
      );
    const reports = await open();
    expect(reports).toHaveLength(3);

    const safety = reports.find((r) => r.reason === 'Safety concern')!;
    expect((await call('post', `/v1/admin/reports/${safety.id}/resolve`, admin.token)).status).toBe(204);
    expect(await open()).toHaveLength(2);

    expect((await call('delete', `/v1/admin/events/${eventId}`, admin.token)).status).toBe(204);
    const { rowCount } = await su.query('select 1 from public.events where id = $1', [eventId]);
    expect(rowCount).toBe(0);

    expect((await call('post', `/v1/admin/users/${host.id}/ban`, admin.token)).status).toBe(204);
    const { rows } = await su.query<{ banned: boolean }>('select banned from public.profiles where id = $1', [host.id]);
    expect(rows[0]?.banned).toBe(true);
    expect(await open()).toEqual([]);
  });

  it('metrics: the soft-launch numbers', async () => {
    const admin = await createUser({ verified: true, admin: true });
    const res = await call('get', '/v1/admin/metrics', admin.token);
    expect(res.status).toBe(200);
    const { metrics } = AdminMetricsSchema.parse(res.body);
    expect(metrics).not.toBeNull();
    expect(typeof metrics?.events14d).toBe('number');
  });
});
