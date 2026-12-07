import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { SignJWT } from 'jose';
import { Client } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MeSchema } from '@hangout/shared';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import type { Env } from '../src/config/env';
import { assertLocalDatabase, LOCAL_SUPERUSER_URL, localEnv, localEnvJwks } from './helpers/local-env';
import { closeSeed, createUser, deleteSeededUsers } from './helpers/seed';

/** Verifies real local-Auth sessions (ES256) against the local JWKS. */
const env = localEnvJwks();
/** HS256 with the local secret: lets a hand-signed anon-key token through the guard. */
const hsEnv = localEnv();

let app: NestExpressApplication;
let hsApp: NestExpressApplication;
let admin: Client;

async function makeApp(e: Env): Promise<NestExpressApplication> {
  const mod = await Test.createTestingModule({ imports: [AppModule.register(e)] }).compile();
  const a = mod.createNestApplication<NestExpressApplication>({ bodyParser: false });
  configureApp(a, e);
  await a.init();
  return a;
}

beforeAll(async () => {
  assertLocalDatabase(LOCAL_SUPERUSER_URL);
  admin = new Client({ connectionString: LOCAL_SUPERUSER_URL });
  await admin.connect();
  app = await makeApp(env);
  hsApp = await makeApp(hsEnv);
});

afterAll(async () => {
  await app?.close();
  await hsApp?.close();
  await deleteSeededUsers();
  await closeSeed();
  await admin?.end();
});

/** A token signed like the project's anon key: role anon, no sub. */
function anonKeyToken(): Promise<string> {
  return new SignJWT({ role: 'anon', iss: 'supabase-demo' })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(new TextEncoder().encode(hsEnv.SUPABASE_JWT_SECRET));
}

describe('/v1/me (local Supabase)', () => {
  it("GET /v1/me returns the caller's profile", async () => {
    const user = await createUser({ verified: true });
    const res = await request(app.getHttpServer()).get('/v1/me').set('Authorization', `Bearer ${user.token}`);
    expect(res.status).toBe(200);
    const me = MeSchema.parse(res.body);
    expect(me).toEqual({
      id: user.id,
      handle: user.handle,
      verified: true,
      isAdmin: false,
      avatarUrl: null,
      isAnonymous: false,
      bio: null,
    });
  });

  it('GET /v1/me reports isAdmin for an admin', async () => {
    const user = await createUser({ verified: true, admin: true });
    const res = await request(app.getHttpServer()).get('/v1/me').set('Authorization', `Bearer ${user.token}`);
    expect(res.status).toBe(200);
    expect(MeSchema.parse(res.body).isAdmin).toBe(true);
  });

  it('GET /v1/me for an anonymous session returns isAnonymous true', async () => {
    const user = await createUser({ verified: false });
    const res = await request(app.getHttpServer()).get('/v1/me').set('Authorization', `Bearer ${user.token}`);
    expect(res.status).toBe(200);
    const me = MeSchema.parse(res.body);
    expect(me.id).toBe(user.id);
    expect(me.isAnonymous).toBe(true);
    expect(me.verified).toBe(false);
  });

  it('GET /v1/me without a token is 401', async () => {
    const res = await request(app.getHttpServer()).get('/v1/me');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('unauthorized');
  });

  it('GET and DELETE /v1/me with an anon-key token (no sub) are 401', async () => {
    const token = await anonKeyToken();
    // The token verifies (role anon), but /v1/me does not opt in with @AllowAnon, so the guard refuses it.
    const get = await request(hsApp.getHttpServer()).get('/v1/me').set('Authorization', `Bearer ${token}`);
    expect(get.status).toBe(401);
    expect(get.body.error.code).toBe('unauthorized');
    const del = await request(hsApp.getHttpServer()).delete('/v1/me').set('Authorization', `Bearer ${token}`);
    expect(del.status).toBe(401);
    expect(del.body.error.code).toBe('unauthorized');
  });

  it('DELETE /v1/me removes the account', async () => {
    const user = await createUser({ verified: true });
    const bystander = await createUser({ verified: true });

    const del = await request(app.getHttpServer()).delete('/v1/me').set('Authorization', `Bearer ${user.token}`);
    expect(del.status).toBe(204);
    expect(del.text).toBe('');

    const gone = await admin.query('select 1 from auth.users where id = $1', [user.id]);
    expect(gone.rowCount).toBe(0);
    const profile = await admin.query('select 1 from public.profiles where id = $1', [user.id]);
    expect(profile.rowCount).toBe(0);
    // Only the caller's account went.
    const kept = await admin.query('select 1 from auth.users where id = $1', [bystander.id]);
    expect(kept.rowCount).toBe(1);

    const again = await request(app.getHttpServer()).get('/v1/me').set('Authorization', `Bearer ${user.token}`);
    expect([401, 404]).toContain(again.status);
    expect(['unauthorized', 'not_found']).toContain(again.body.error.code);
  });
});
