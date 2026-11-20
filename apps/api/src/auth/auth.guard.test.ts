import { type ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { SignJWT } from 'jose';
import { describe, expect, it } from 'vitest';
import { AllowAnon } from './allow-anon.decorator';
import { AuthGuard } from './auth.guard';
import type { RequestWithClaims } from './claims.decorator';
import { JwtVerifier } from './jwt-verifier';
import { Public } from './public.decorator';

const SECRET = 'test-secret-test-secret-test-secret-123';
const SUPABASE_URL = 'http://127.0.0.1:54321';
const SUB = '33333333-3333-4333-8333-333333333333';
const guard = new AuthGuard(new Reflector(), new JwtVerifier({ secret: SECRET, supabaseUrl: SUPABASE_URL }));

class Handlers {
  plain() {}
  @AllowAnon()
  allowsAnon() {}
  @Public()
  isPublic() {}
}

@AllowAnon()
class AnonClass {
  plain() {}
}

function context(cls: object, handler: (...args: never[]) => unknown, authorization?: string) {
  const req = { headers: authorization ? { authorization } : {} } as RequestWithClaims;
  const ctx = {
    switchToHttp: () => ({ getRequest: () => req }),
    getHandler: () => handler,
    getClass: () => cls,
  } as unknown as ExecutionContext;
  return { ctx, req };
}

const sign = (claims: Record<string, unknown>) =>
  new SignJWT(claims).setProtectedHeader({ alg: 'HS256' }).setExpirationTime('1h').sign(new TextEncoder().encode(SECRET));
const anonKey = () => sign({ role: 'anon', iss: 'supabase' });
const userToken = () => sign({ role: 'authenticated', aud: 'authenticated', sub: SUB, iss: `${SUPABASE_URL}/auth/v1` });

describe('AuthGuard', () => {
  it('rejects an anon-key token on a route without @AllowAnon', async () => {
    const { ctx, req } = context(Handlers, Handlers.prototype.plain, `Bearer ${await anonKey()}`);
    await expect(guard.canActivate(ctx)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(req.claims).toBeUndefined();
  });

  it('accepts an anon-key token on a @AllowAnon handler', async () => {
    const { ctx, req } = context(Handlers, Handlers.prototype.allowsAnon, `Bearer ${await anonKey()}`);
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(req.claims).toMatchObject({ sub: null, role: 'anon' });
  });

  it('accepts an anon-key token on a @AllowAnon class', async () => {
    const { ctx } = context(AnonClass, AnonClass.prototype.plain, `Bearer ${await anonKey()}`);
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
  });

  it('accepts an anon-key token on a @Public route', async () => {
    const { ctx } = context(Handlers, Handlers.prototype.isPublic, `Bearer ${await anonKey()}`);
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
  });

  it('@AllowAnon does not make a route public: no token is still 401', async () => {
    const { ctx } = context(Handlers, Handlers.prototype.allowsAnon);
    await expect(guard.canActivate(ctx)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('accepts a user token on a plain route', async () => {
    const { ctx, req } = context(Handlers, Handlers.prototype.plain, `Bearer ${await userToken()}`);
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(req.claims?.sub).toBe(SUB);
  });
});
