import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { RequestWithClaims } from './claims.decorator';
import { IS_PUBLIC_KEY } from './public.decorator';
import { JwtVerifier } from './jwt-verifier';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(JwtVerifier) private readonly verifier: JwtVerifier,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<RequestWithClaims>();
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const header = req.headers.authorization;

    if (header === undefined) {
      if (!isPublic) throw new UnauthorizedException('Missing bearer token');
      req.claims = { sub: null, role: 'anon', isAnonymous: false, raw: {} };
      return true;
    }

    const match = /^Bearer (\S+)$/i.exec(header);
    if (!match) throw new UnauthorizedException('Invalid authorization header');
    try {
      req.claims = await this.verifier.verify(match[1]);
    } catch {
      throw new UnauthorizedException('Invalid or expired token');
    }
    return true;
  }
}
