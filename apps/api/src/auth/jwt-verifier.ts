import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';

export type Claims = {
  sub: string | null;
  role: 'anon' | 'authenticated';
  isAnonymous: boolean;
  raw: Record<string, unknown>;
};

export type JwtVerifierOptions = {
  /** HS256 secret. When set, only HS256 is accepted. */
  secret?: string;
  supabaseUrl: string;
  /** Injectable key resolver for the asymmetric path (defaults to the project's remote JWKS). */
  jwks?: JWTVerifyGetKey;
};

export class InvalidTokenError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidTokenError';
  }
}

export class JwtVerifier {
  private readonly secretKey?: Uint8Array;
  private jwks?: JWTVerifyGetKey;
  /** What Supabase Auth puts in `iss` of every session token it issues. */
  private readonly issuer: string;

  constructor(private readonly options: JwtVerifierOptions) {
    if (options.secret) this.secretKey = new TextEncoder().encode(options.secret);
    this.jwks = options.jwks;
    this.issuer = `${options.supabaseUrl.replace(/\/+$/, '')}/auth/v1`;
  }

  async verify(token: string): Promise<Claims> {
    const verifyOptions = { requiredClaims: ['exp'] };
    const { payload } = this.secretKey
      ? await jwtVerify(token, this.secretKey, { ...verifyOptions, algorithms: ['HS256'] })
      : await jwtVerify(token, this.getJwks(), { ...verifyOptions, algorithms: ['ES256', 'RS256'] });

    const role = payload.role;
    if (role !== 'anon' && role !== 'authenticated') {
      throw new InvalidTokenError('Unsupported role');
    }
    if (role === 'authenticated') {
      // Only Auth-issued sessions carry an identity, so only they must come from this project's
      // Auth server. The anon API key is signed with the same key but has its own `iss`
      // ("supabase", or "supabase-demo" locally) and no identity: its sub is discarded below.
      if (payload.iss !== this.issuer) throw new InvalidTokenError('Unexpected issuer');
      const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
      if (!aud.includes('authenticated')) throw new InvalidTokenError('Unexpected audience');
      if (typeof payload.sub !== 'string' || payload.sub.length === 0) {
        throw new InvalidTokenError('Missing subject');
      }
    }
    // An anon token never identifies anyone, even if it carries a sub. Strip it from the raw
    // claims too: they become request.jwt.claims, and auth.uid() falls back to their sub.
    const raw = { ...(payload as Record<string, unknown>) };
    if (role !== 'authenticated') delete raw.sub;
    return {
      sub: role === 'authenticated' ? (payload.sub as string) : null,
      role,
      isAnonymous: payload.is_anonymous === true,
      raw,
    };
  }

  private getJwks(): JWTVerifyGetKey {
    this.jwks ??= createRemoteJWKSet(new URL('/auth/v1/.well-known/jwks.json', this.options.supabaseUrl));
    return this.jwks;
  }
}
