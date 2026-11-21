import { timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import type { Request } from 'express';
import type { Env } from '../config/env';

function header(req: Request, name: string): string | undefined {
  const v = req.headers[name];
  return typeof v === 'string' ? v : undefined;
}

function secretMatches(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * The address to rate-limit. Server-side renders reach the API from one host, so the Next.js
 * server forwards the real visitor IP; it is honoured only with the shared secret.
 */
export function clientIp(req: Request, env: Pick<Env, 'SSR_FORWARD_SECRET'>): string {
  const secret = env.SSR_FORWARD_SECRET;
  if (secret) {
    const given = header(req, 'x-hangout-ssr-secret');
    const forwarded = header(req, 'x-hangout-client-ip');
    if (given !== undefined && forwarded !== undefined && secretMatches(given, secret) && isIP(forwarded) !== 0) {
      return forwarded;
    }
  }
  return req.ip ?? 'unknown';
}
