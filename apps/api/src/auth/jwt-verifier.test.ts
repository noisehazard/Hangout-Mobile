import { SignJWT, generateKeyPair, exportJWK, createLocalJWKSet } from 'jose';
import { describe, expect, it } from 'vitest';
import { InvalidTokenError, JwtVerifier } from './jwt-verifier';

const SECRET = 'test-secret-test-secret-test-secret-123';
const key = new TextEncoder().encode(SECRET);
const SUB = '11111111-1111-4111-8111-111111111111';
const SUPABASE_URL = 'http://127.0.0.1:54321';
const ISS = `${SUPABASE_URL}/auth/v1`;

function sign(
  claims: Record<string, unknown>,
  opts: { exp?: string | number; secret?: Uint8Array } = {},
) {
  return new SignJWT({ iss: ISS, ...claims })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(opts.exp ?? '1h')
    .sign(opts.secret ?? key);
}

const verifier = new JwtVerifier({ secret: SECRET, supabaseUrl: SUPABASE_URL });

describe('JwtVerifier (HS256)', () => {
  it('accepts a valid authenticated token and returns sub', async () => {
    const token = await sign({ aud: 'authenticated', role: 'authenticated', sub: SUB, is_anonymous: false });
    const claims = await verifier.verify(token);
    expect(claims.sub).toBe(SUB);
    expect(claims.role).toBe('authenticated');
    expect(claims.isAnonymous).toBe(false);
    expect(claims.raw.sub).toBe(SUB);
  });

  it('maps is_anonymous to isAnonymous', async () => {
    const token = await sign({ aud: 'authenticated', role: 'authenticated', sub: SUB, is_anonymous: true });
    expect((await verifier.verify(token)).isAnonymous).toBe(true);
  });

  it('accepts an anon token', async () => {
    const token = await sign({ role: 'anon' });
    const claims = await verifier.verify(token);
    expect(claims.role).toBe('anon');
    expect(claims.sub).toBeNull();
  });

  it('rejects an expired token', async () => {
    const token = await sign(
      { aud: 'authenticated', role: 'authenticated', sub: SUB },
      { exp: Math.floor(Date.now() / 1000) - 3600 },
    );
    await expect(verifier.verify(token)).rejects.toThrow();
  });

  it('rejects a token without exp', async () => {
    const token = await new SignJWT({ aud: 'authenticated', role: 'authenticated', sub: SUB, iss: ISS })
      .setProtectedHeader({ alg: 'HS256' })
      .sign(key);
    await expect(verifier.verify(token)).rejects.toThrow();
  });

  it('rejects a bad signature', async () => {
    const token = await sign(
      { aud: 'authenticated', role: 'authenticated', sub: SUB },
      { secret: new TextEncoder().encode('another-secret-another-secret-1234') },
    );
    await expect(verifier.verify(token)).rejects.toThrow();
  });

  it('rejects alg none', async () => {
    const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const token = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({
      aud: 'authenticated',
      role: 'authenticated',
      sub: SUB,
      exp: Math.floor(Date.now() / 1000) + 3600,
    })}.`;
    await expect(verifier.verify(token)).rejects.toThrow();
  });

  it('rejects role service_role', async () => {
    const token = await sign({ aud: 'authenticated', role: 'service_role', sub: SUB });
    await expect(verifier.verify(token)).rejects.toThrow();
  });

  it('rejects authenticated token with wrong aud', async () => {
    const token = await sign({ aud: 'something-else', role: 'authenticated', sub: SUB });
    await expect(verifier.verify(token)).rejects.toThrow();
  });

  it('rejects an authenticated token from another issuer', async () => {
    for (const iss of ['http://evil.test/auth/v1', `${SUPABASE_URL}/auth/v2`, 'supabase', undefined]) {
      const token = await sign({ aud: 'authenticated', role: 'authenticated', sub: SUB, iss });
      await expect(verifier.verify(token), String(iss)).rejects.toBeInstanceOf(InvalidTokenError);
    }
  });

  it('accepts the issuer when SUPABASE_URL has a trailing slash', async () => {
    const v = new JwtVerifier({ secret: SECRET, supabaseUrl: `${SUPABASE_URL}/` });
    const token = await sign({ aud: 'authenticated', role: 'authenticated', sub: SUB });
    expect((await v.verify(token)).sub).toBe(SUB);
  });

  it('accepts an anon API key, whose iss is not the Auth server', async () => {
    for (const iss of ['supabase', 'supabase-demo']) {
      expect((await verifier.verify(await sign({ role: 'anon', iss }))).role).toBe('anon');
    }
  });

  it('never returns a sub for an anon token, even if it carries one', async () => {
    const claims = await verifier.verify(await sign({ role: 'anon', sub: SUB }));
    expect(claims.sub).toBeNull();
    expect(claims.raw.sub).toBeUndefined();
    expect(claims.role).toBe('anon');
  });

  it('rejects authenticated token without sub', async () => {
    const token = await sign({ aud: 'authenticated', role: 'authenticated' });
    await expect(verifier.verify(token)).rejects.toThrow();
  });
});

describe('JwtVerifier (JWKS, no secret)', () => {
  async function setup() {
    const { publicKey, privateKey } = await generateKeyPair('ES256');
    const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'ES256', use: 'sig' };
    const v = new JwtVerifier({
      supabaseUrl: SUPABASE_URL,
      jwks: createLocalJWKSet({ keys: [jwk] }),
    });
    return { v, privateKey };
  }

  it('accepts an ES256 token signed by a key in the JWKS', async () => {
    const { v, privateKey } = await setup();
    const token = await new SignJWT({ aud: 'authenticated', role: 'authenticated', sub: SUB, iss: ISS })
      .setProtectedHeader({ alg: 'ES256', kid: 'k1' })
      .setExpirationTime('1h')
      .sign(privateKey);
    expect((await v.verify(token)).sub).toBe(SUB);
  });

  it('rejects an ES256 token signed by an unknown key', async () => {
    const { v } = await setup();
    const other = await generateKeyPair('ES256');
    const token = await new SignJWT({ aud: 'authenticated', role: 'authenticated', sub: SUB, iss: ISS })
      .setProtectedHeader({ alg: 'ES256', kid: 'k1' })
      .setExpirationTime('1h')
      .sign(other.privateKey);
    await expect(v.verify(token)).rejects.toThrow();
  });

  it('rejects an HS256 token when no secret is configured', async () => {
    const { v } = await setup();
    const token = await sign({ aud: 'authenticated', role: 'authenticated', sub: SUB });
    await expect(v.verify(token)).rejects.toThrow();
  });
});
