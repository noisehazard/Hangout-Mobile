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

  constructor(private readonly options: JwtVerifierOptions) {
    if (options.secret) this.secretKey = new TextEncoder().encode(options.secret);
    this.jwks = options.jwks;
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
      const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
      if (!aud.includes('authenticated')) throw new InvalidTokenError('Unexpected audience');
      if (typeof payload.sub !== 'string' || payload.sub.length === 0) {
        throw new InvalidTokenError('Missing subject');
      }
    }
    return {
      sub: typeof payload.sub === 'string' && payload.sub ? payload.sub : null,
      role,
      isAnonymous: payload.is_anonymous === true,
      raw: payload as Record<string, unknown>,
    };
  }

  private getJwks(): JWTVerifyGetKey {
    this.jwks ??= createRemoteJWKSet(new URL('/auth/v1/.well-known/jwks.json', this.options.supabaseUrl));
    return this.jwks;
  }
}
