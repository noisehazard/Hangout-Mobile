import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import type { Claims } from './jwt-verifier';

export type RequestWithClaims = Request & { claims?: Claims };

export const CurrentClaims = createParamDecorator((_data: unknown, ctx: ExecutionContext): Claims => {
  const req = ctx.switchToHttp().getRequest<RequestWithClaims>();
  if (!req.claims) throw new Error('CurrentClaims used on a route the AuthGuard did not run for');
  return req.claims;
});
