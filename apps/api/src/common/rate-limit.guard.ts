import { type CanActivate, type ExecutionContext, HttpException, Inject, Injectable, Optional } from '@nestjs/common';
import type { Request, Response } from 'express';
import { ENV, type Env } from '../config/env';
import { clientIp } from './client-ip';

/** Test hook: replaces `Date.now`. */
export const RATE_LIMIT_CLOCK = Symbol('RATE_LIMIT_CLOCK');

/** In-memory fixed window per client IP. Expired windows are swept on every call. */
@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly windows = new Map<string, { count: number; resetAt: number }>();

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Optional() @Inject(RATE_LIMIT_CLOCK) private readonly now: () => number = Date.now,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    const now = this.now();
    for (const [ip, w] of this.windows) if (w.resetAt <= now) this.windows.delete(ip);

    const ip = clientIp(req, this.env);
    let w = this.windows.get(ip);
    if (!w) {
      w = { count: 0, resetAt: now + this.env.PUBLIC_RATE_WINDOW_S * 1000 };
      this.windows.set(ip, w);
    }
    w.count += 1;
    if (w.count > this.env.PUBLIC_RATE_LIMIT) {
      const retryAfterS = Math.max(1, Math.ceil((w.resetAt - now) / 1000));
      context.switchToHttp().getResponse<Response>().setHeader('Retry-After', String(retryAfterS));
      throw new HttpException('Too many requests. Try again in a minute.', 429);
    }
    return true;
  }
}
