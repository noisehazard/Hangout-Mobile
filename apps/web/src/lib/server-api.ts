// Server-only: the public hangout fetch behind /e/[id]'s server render. HANGOUT_SSR_SECRET has no NEXT_PUBLIC_
// prefix, so it is never inlined into a browser bundle, and `server-only` fails the build if a client imports this.
import 'server-only';

import { type PublicEventDetail, PublicEventDetailSchema } from '@hangout/shared';

/** The render must not wait on a sleeping or down API longer than this (Review Focus 3). */
export const SSR_TIMEOUT_MS = 3000;

const TIMED_OUT = Symbol('timed out');

/**
 * The visitor's IP, as seen by the platform in front of Next.
 *
 * Assumes the web app runs on Vercel: Vercel's edge sets `x-vercel-forwarded-for` and `x-real-ip` itself and
 * overwrites any value the client sent, while the first X-Forwarded-For entry is whatever the client claimed.
 * So the Vercel headers win, and XFF is only a fallback (local dev, other hosts). If the web app moves off
 * Vercel, re-check which header that platform guarantees, or the API's per-IP limit becomes spoofable.
 */
export function clientIpFrom(headers: Headers): string | null {
  const firstOf = (name: string) => headers.get(name)?.split(',')[0]?.trim() || null;
  return firstOf('x-vercel-forwarded-for') ?? firstOf('x-real-ip') ?? firstOf('x-forwarded-for');
}

/**
 * GET /v1/public/events/:id from the server. Returns the event, `null` when the API says it is private or gone
 * (404, or 400 for an id that is not a uuid), or `'unavailable'` when the API is slow (over 3 s), down, rate
 * limited or answers with something unexpected, so the page can fall back to loading in the browser.
 *
 * When HANGOUT_SSR_SECRET is set (it must equal the API's SSR_FORWARD_SECRET), the call carries it with the
 * visitor's IP so the API's per-IP limit counts the visitor rather than this server.
 */
export async function fetchPublicEvent(
  id: string,
  k: string | undefined,
  clientIp: string | null,
): Promise<PublicEventDetail | null | 'unavailable'> {
  const origin = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000').replace(/\/+$/, '');
  const url = `${origin}/v1/public/events/${encodeURIComponent(id)}${k ? `?k=${encodeURIComponent(k)}` : ''}`;

  const headers: Record<string, string> = { Accept: 'application/json' };
  const secret = process.env.HANGOUT_SSR_SECRET;
  if (secret) {
    headers['x-hangout-ssr-secret'] = secret;
    if (clientIp) headers['x-hangout-client-ip'] = clientIp;
  }

  // A timer of our own rather than AbortSignal.timeout: it also ends the wait when a fetch ignores the signal,
  // and fake timers can drive it in tests. The abort still cancels the real request.
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<typeof TIMED_OUT>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve(TIMED_OUT);
    }, SSR_TIMEOUT_MS);
  });

  try {
    const work = (async () => {
      const res = await fetch(url, { headers, cache: 'no-store', signal: controller.signal });
      if (res.status === 404 || res.status === 400) return null;
      if (!res.ok) return 'unavailable' as const;
      const parsed = PublicEventDetailSchema.safeParse(await res.json());
      return parsed.success ? parsed.data : ('unavailable' as const);
    })();
    work.catch(() => {}); // a late rejection after the timeout won is not an unhandled one
    const result = await Promise.race([work, timeout]);
    return result === TIMED_OUT ? 'unavailable' : result;
  } catch {
    return 'unavailable';
  } finally {
    clearTimeout(timer);
  }
}
