import type { ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import { describe, expect, it } from 'vitest';
import type { Env } from '../config/env';
import { clientIp } from './client-ip';
import { RateLimitGuard } from './rate-limit.guard';

const SECRET = 's'.repeat(32);
const env = (over: Partial<Env> = {}) =>
  ({ PUBLIC_RATE_LIMIT: 60, PUBLIC_RATE_WINDOW_S: 60, SSR_FORWARD_SECRET: undefined, ...over }) as Env;

const req = (ip: string, headers: Record<string, string> = {}) => ({ ip, headers }) as unknown as Request;
const ctx = (r: Request, res: { setHeader: (k: string, v: string) => void } = { setHeader: () => {} }) =>
  ({ switchToHttp: () => ({ getRequest: () => r, getResponse: () => res }) }) as unknown as ExecutionContext;

describe('RateLimitGuard', () => {
  it('rejects the 61st call in a window with 429 and lets the next window through', () => {
    let t = 1_000_000;
    const guard = new RateLimitGuard(env(), () => t);
    const c = ctx(req('1.2.3.4'));
    for (let i = 0; i < 60; i++) expect(guard.canActivate(c)).toBe(true);
    expect(() => guard.canActivate(c)).toThrowError(
      expect.objectContaining({ status: 429, message: 'Too many requests. Try again in a minute.' }),
    );
    t += 60_000;
    expect(guard.canActivate(c)).toBe(true);
  });

  it('sets Retry-After to the seconds left in the window on a 429', () => {
    let t = 1_000_000;
    const guard = new RateLimitGuard(env({ PUBLIC_RATE_LIMIT: 1 }), () => t);
    const headers: Record<string, string> = {};
    const c = ctx(req('5.5.5.5'), { setHeader: (k, v) => (headers[k] = v) });
    expect(guard.canActivate(c)).toBe(true);
    t += 15_500;
    expect(() => guard.canActivate(c)).toThrow();
    expect(headers['Retry-After']).toBe('45');
    t += 44_000;
    expect(() => guard.canActivate(c)).toThrow();
    expect(headers['Retry-After']).toBe('1');
  });

  it('counts each IP separately', () => {
    const guard = new RateLimitGuard(env({ PUBLIC_RATE_LIMIT: 1 }), () => 0);
    expect(guard.canActivate(ctx(req('1.1.1.1')))).toBe(true);
    expect(guard.canActivate(ctx(req('2.2.2.2')))).toBe(true);
    expect(() => guard.canActivate(ctx(req('1.1.1.1')))).toThrow();
  });

  it('sweeps expired windows so memory stays bounded', () => {
    let t = 0;
    const guard = new RateLimitGuard(env(), () => t);
    for (let i = 0; i < 50; i++) guard.canActivate(ctx(req(`10.0.0.${i}`)));
    t += 61_000;
    guard.canActivate(ctx(req('9.9.9.9')));
    expect((guard as unknown as { windows: Map<string, unknown> }).windows.size).toBe(1);
  });
});

describe('clientIp', () => {
  const e = env({ SSR_FORWARD_SECRET: SECRET });
  it('uses req.ip by default', () => {
    expect(clientIp(req('1.2.3.4'), e)).toBe('1.2.3.4');
  });
  it('honours the forwarded IP only with the right secret and a valid IP', () => {
    const h = { 'x-hangout-ssr-secret': SECRET, 'x-hangout-client-ip': '203.0.113.7' };
    expect(clientIp(req('1.2.3.4', h), e)).toBe('203.0.113.7');
    expect(clientIp(req('1.2.3.4', { 'x-hangout-client-ip': '203.0.113.7' }), e)).toBe('1.2.3.4');
    expect(clientIp(req('1.2.3.4', { ...h, 'x-hangout-ssr-secret': 'x'.repeat(32) }), e)).toBe('1.2.3.4');
    expect(clientIp(req('1.2.3.4', { ...h, 'x-hangout-ssr-secret': 'short' }), e)).toBe('1.2.3.4');
    expect(clientIp(req('1.2.3.4', { ...h, 'x-hangout-client-ip': 'not-an-ip' }), e)).toBe('1.2.3.4');
  });
  it('ignores the headers when no secret is configured', () => {
    const h = { 'x-hangout-ssr-secret': SECRET, 'x-hangout-client-ip': '203.0.113.7' };
    expect(clientIp(req('1.2.3.4', h), env())).toBe('1.2.3.4');
  });
});
