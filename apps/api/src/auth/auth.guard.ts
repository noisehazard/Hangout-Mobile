import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ALLOW_ANON_KEY } from './allow-anon.decorator';
import type { RequestWithClaims } from './claims.decorator';
import { IS_PUBLIC_KEY } from './public.decorator';
import { type Claims, JwtVerifier } from './jwt-verifier';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(JwtVerifier) private readonly verifier: JwtVerifier,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<RequestWithClaims>();
    const targets = [context.getHandler(), context.getClass()];
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets) === true;
    const header = req.headers.authorization;

    if (header === undefined) {
      if (!isPublic) throw new UnauthorizedException('Missing bearer token');
      req.claims = { sub: null, role: 'anon', isAnonymous: false, raw: {} };
      return true;
    }

    const match = /^Bearer (\S+)$/i.exec(header);
    if (!match) throw new UnauthorizedException('Invalid authorization header');
    let claims: Claims;
    try {
      claims = await this.verifier.verify(match[1]);
    } catch {
      throw new UnauthorizedException('Invalid or expired token');
    }
    // Default-deny: a token without a user (the anon API key) only reaches routes that opt in.
    if (claims.sub == null && !isPublic) {
      const allowAnon = this.reflector.getAllAndOverride<boolean>(ALLOW_ANON_KEY, targets) === true;
      if (!allowAnon) throw new UnauthorizedException('Sign in first');
    }
    req.claims = claims;
    return true;
  }
}
