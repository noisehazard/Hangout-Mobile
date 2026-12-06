import { Controller, Get, Module, Post } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { SignJWT } from 'jose';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ApiErrorBody } from '@hangout/shared';
import { AppModule } from '../src/app.module';
import { AllowAnon } from '../src/auth/allow-anon.decorator';
import { CurrentClaims } from '../src/auth/claims.decorator';
import type { Claims } from '../src/auth/jwt-verifier';
import { Public } from '../src/auth/public.decorator';
import { configureApp } from '../src/bootstrap';
import { loadEnv } from '../src/config/env';

const SECRET = 'test-secret-test-secret-test-secret-123';
const SUB = '22222222-2222-4222-8222-222222222222';
const env = loadEnv({
  DATABASE_URL: 'postgresql://x:y@127.0.0.1:1/db',
  SUPABASE_URL: 'http://127.0.0.1:54321',
  SUPABASE_JWT_SECRET: SECRET,
  CORS_ORIGINS: 'http://allowed.test',
  NODE_ENV: 'test',
});

@Controller('test')
class TestController {
  @Get('protected')
  protectedRoute(@CurrentClaims() claims: Claims) {
    return { sub: claims.sub };
  }

  @Post('protected')
  protectedPost(@CurrentClaims() claims: Claims) {
    return { sub: claims.sub };
  }

  @Get('boom')
  boom(): never {
    throw new Error('boom secret detail');
  }

  @AllowAnon()
  @Get('allow-anon')
  allowAnonRoute(@CurrentClaims() claims: Claims) {
    return { role: claims.role, sub: claims.sub };
  }

  @Public()
  @Get('public')
  publicRoute(@CurrentClaims() claims: Claims) {
    return { role: claims.role, sub: claims.sub };
  }
}

@Module({ controllers: [TestController] })
class TestModule {}

let app: NestExpressApplication;

beforeAll(async () => {
  const mod = await Test.createTestingModule({
    imports: [AppModule.register(env), TestModule],
  }).compile();
  app = mod.createNestApplication<NestExpressApplication>({ bodyParser: false });
  configureApp(app, env);
  await app.init();
});

afterAll(async () => {
  await app.close();
});

const ISS = 'http://127.0.0.1:54321/auth/v1';

function token(claims: Record<string, unknown>) {
  return new SignJWT({ iss: ISS, ...claims })
    .setProtectedHeader({ alg: 'HS256' })
    .setExpirationTime('1h')
    .sign(new TextEncoder().encode(SECRET));
}

function expectEnvelope(body: unknown, code: string) {
  const parsed = ApiErrorBody.parse(body);
  expect(parsed.error.code).toBe(code);
  const text = JSON.stringify(body);
  expect(text).not.toContain('stack');
  expect(text).not.toContain('at ');
}

describe('app', () => {
  it('GET /health returns ok without a token', async () => {
    const res = await request(app.getHttpServer()).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
  });

  it('GET /health/ip echoes the caller address the rate limiter uses, ignoring a spoofed X-Forwarded-For', async () => {
    const res = await request(app.getHttpServer()).get('/health/ip').set('X-Forwarded-For', '203.0.113.9');
    expect(res.status).toBe(200);
    expect(typeof res.body.ip).toBe('string');
    expect(res.body.ip).not.toBe('203.0.113.9');
    expect(res.body.ip).toMatch(/127\.0\.0\.1|::1/);
  });

  it('protected route returns 401 envelope without a token', async () => {
    const res = await request(app.getHttpServer()).get('/test/protected');
    expect(res.status).toBe(401);
    expectEnvelope(res.body, 'unauthorized');
  });

  it('protected route returns 401 for an invalid token', async () => {
    const res = await request(app.getHttpServer())
      .get('/test/protected')
      .set('Authorization', 'Bearer not-a-jwt');
    expect(res.status).toBe(401);
    expectEnvelope(res.body, 'unauthorized');
  });

  it('protected route accepts a valid token', async () => {
    const t = await token({ aud: 'authenticated', role: 'authenticated', sub: SUB });
    const res = await request(app.getHttpServer())
      .get('/test/protected')
      .set('Authorization', `Bearer ${t}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ sub: SUB });
  });

  it('protected route returns 401 for an anon-key token (no user)', async () => {
    const t = await token({ role: 'anon', iss: 'supabase' });
    const res = await request(app.getHttpServer()).get('/test/protected').set('Authorization', `Bearer ${t}`);
    expect(res.status).toBe(401);
    expectEnvelope(res.body, 'unauthorized');
  });

  it('@AllowAnon route accepts an anon-key token but still needs a token', async () => {
    const t = await token({ role: 'anon', iss: 'supabase' });
    const ok = await request(app.getHttpServer()).get('/test/allow-anon').set('Authorization', `Bearer ${t}`);
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({ role: 'anon', sub: null });
    const none = await request(app.getHttpServer()).get('/test/allow-anon');
    expect(none.status).toBe(401);
    expectEnvelope(none.body, 'unauthorized');
  });

  it('public route gives anon claims without a token, but 401 for a bad token', async () => {
    const ok = await request(app.getHttpServer()).get('/test/public');
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({ role: 'anon', sub: null });
    const bad = await request(app.getHttpServer())
      .get('/test/public')
      .set('Authorization', 'Bearer garbage');
    expect(bad.status).toBe(401);
    expectEnvelope(bad.body, 'unauthorized');
  });

  it('unexpected errors return a generic 500 envelope without leaking details', async () => {
    const t = await token({ aud: 'authenticated', role: 'authenticated', sub: SUB });
    const res = await request(app.getHttpServer()).get('/test/boom').set('Authorization', `Bearer ${t}`);
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: { code: 'internal', message: 'Something went wrong.' } });
    expect(JSON.stringify(res.body)).not.toContain('boom');
  });

  it('rejects a service_role token with a 401 envelope', async () => {
    const t = await token({ aud: 'authenticated', role: 'service_role', sub: SUB });
    const res = await request(app.getHttpServer()).get('/test/protected').set('Authorization', `Bearer ${t}`);
    expect(res.status).toBe(401);
    expectEnvelope(res.body, 'unauthorized');
  });

  it('rejects an expired token with a 401 envelope', async () => {
    const t = await new SignJWT({ aud: 'authenticated', role: 'authenticated', sub: SUB, iss: ISS })
      .setProtectedHeader({ alg: 'HS256' })
      .setExpirationTime(Math.floor(Date.now() / 1000) - 3600)
      .sign(new TextEncoder().encode(SECRET));
    const res = await request(app.getHttpServer()).get('/test/protected').set('Authorization', `Bearer ${t}`);
    expect(res.status).toBe(401);
    expectEnvelope(res.body, 'unauthorized');
  });

  it('unknown route returns 404 envelope', async () => {
    const res = await request(app.getHttpServer()).get('/nope');
    expect(res.status).toBe(404);
    expectEnvelope(res.body, 'not_found');
  });

  it('rejects malformed and oversized bodies', async () => {
    const t = await token({ aud: 'authenticated', role: 'authenticated', sub: SUB });
    const bad = await request(app.getHttpServer())
      .post('/test/protected')
      .set('Authorization', `Bearer ${t}`)
      .set('Content-Type', 'application/json')
      .send('{"a":');
    expect(bad.status).toBe(400);
    expectEnvelope(bad.body, 'bad_request');

    const big = await request(app.getHttpServer())
      .post('/test/protected')
      .set('Authorization', `Bearer ${t}`)
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ blob: 'x'.repeat(150 * 1024) }));
    expect(big.status).toBe(413);
    expectEnvelope(big.body, 'payload_too_large');
  });

  it('allows CORS only for configured origins', async () => {
    const ok = await request(app.getHttpServer()).get('/health').set('Origin', 'http://allowed.test');
    expect(ok.headers['access-control-allow-origin']).toBe('http://allowed.test');
    const no = await request(app.getHttpServer()).get('/health').set('Origin', 'http://evil.test');
    expect(no.headers['access-control-allow-origin']).toBeUndefined();
  });
});
