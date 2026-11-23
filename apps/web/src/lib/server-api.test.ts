import type { PublicEventDetail } from '@hangout/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { clientIpFrom, fetchPublicEvent, SSR_TIMEOUT_MS } from './server-api';

const ID = '11111111-1111-4111-8111-111111111111';

const detail: PublicEventDetail = {
  id: ID,
  title: 'Board games night',
  vibe: 'Chill',
  photoUrl: null,
  latitude: 47.0105,
  longitude: 28.8638,
  startsAt: '2030-01-01T17:00:00.000Z',
  endsAt: '2030-01-01T20:00:00.000Z',
  goingCount: 5,
  business: null,
  source: null,
  description: 'Bring a game',
  visibility: 'public',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const sentHeaders = () => new Headers(fetchMock.mock.calls[0][1]?.headers);

describe('fetchPublicEvent', () => {
  it("gives up after 3 s when the API never answers, returning 'unavailable' (Review Focus 3)", async () => {
    vi.useFakeTimers();
    fetchMock.mockReturnValue(new Promise<Response>(() => {})); // asleep: never resolves, ignores the signal
    let settled: unknown = 'pending';
    const p = fetchPublicEvent(ID, undefined, null).then((r) => (settled = r));

    await vi.advanceTimersByTimeAsync(SSR_TIMEOUT_MS - 1);
    expect(settled).toBe('pending');
    await vi.advanceTimersByTimeAsync(500); // still within 3.5 s
    await p;
    expect(settled).toBe('unavailable');
    expect(SSR_TIMEOUT_MS).toBe(3000);
  });

  it('aborts the request when it times out', async () => {
    vi.useFakeTimers();
    fetchMock.mockReturnValue(new Promise<Response>(() => {}));
    const p = fetchPublicEvent(ID, undefined, null);
    await vi.advanceTimersByTimeAsync(SSR_TIMEOUT_MS);
    await p;
    expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(true);
  });

  it('returns the event on 200', async () => {
    fetchMock.mockResolvedValue(json(detail));
    await expect(fetchPublicEvent(ID, 'tok', null)).resolves.toEqual(detail);
    expect(String(fetchMock.mock.calls[0][0])).toBe(`http://localhost:4000/v1/public/events/${ID}?k=tok`);
  });

  it('returns null on 404', async () => {
    fetchMock.mockResolvedValue(
      json({ error: { code: 'not_found', message: 'This hangout is private or no longer exists' } }, 404),
    );
    await expect(fetchPublicEvent(ID, undefined, null)).resolves.toBeNull();
  });

  it("returns 'unavailable' on a 5xx, a network error or an unexpected body", async () => {
    fetchMock.mockResolvedValueOnce(json({ error: { code: 'internal', message: 'x' } }, 503));
    await expect(fetchPublicEvent(ID, undefined, null)).resolves.toBe('unavailable');
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'));
    await expect(fetchPublicEvent(ID, undefined, null)).resolves.toBe('unavailable');
    fetchMock.mockResolvedValueOnce(json({ nope: true }));
    await expect(fetchPublicEvent(ID, undefined, null)).resolves.toBe('unavailable');
  });

  it('sends the SSR secret and client IP only when HANGOUT_SSR_SECRET is set', async () => {
    vi.stubEnv('HANGOUT_SSR_SECRET', '');
    fetchMock.mockResolvedValue(json(detail));
    await fetchPublicEvent(ID, undefined, '203.0.113.7');
    expect(sentHeaders().has('x-hangout-ssr-secret')).toBe(false);
    expect(sentHeaders().has('x-hangout-client-ip')).toBe(false);

    fetchMock.mockClear();
    vi.stubEnv('HANGOUT_SSR_SECRET', 's3cret');
    await fetchPublicEvent(ID, undefined, '203.0.113.7');
    expect(sentHeaders().get('x-hangout-ssr-secret')).toBe('s3cret');
    expect(sentHeaders().get('x-hangout-client-ip')).toBe('203.0.113.7');
  });

  it('sends the secret without an IP header when the IP is unknown', async () => {
    vi.stubEnv('HANGOUT_SSR_SECRET', 's3cret');
    fetchMock.mockResolvedValue(json(detail));
    await fetchPublicEvent(ID, undefined, null);
    expect(sentHeaders().get('x-hangout-ssr-secret')).toBe('s3cret');
    expect(sentHeaders().has('x-hangout-client-ip')).toBe(false);
  });
});

describe('clientIpFrom', () => {
  it('prefers x-vercel-forwarded-for, then x-real-ip, then the first X-Forwarded-For entry', () => {
    const xff = { 'x-forwarded-for': '198.51.100.9, 203.0.113.7' };
    expect(
      clientIpFrom(new Headers({ ...xff, 'x-real-ip': '192.0.2.4', 'x-vercel-forwarded-for': ' 203.0.113.50 , 10.0.0.1' })),
    ).toBe('203.0.113.50');
    expect(clientIpFrom(new Headers({ ...xff, 'x-real-ip': ' 192.0.2.4 ' }))).toBe('192.0.2.4');
    expect(clientIpFrom(new Headers({ ...xff, 'x-vercel-forwarded-for': ' ', 'x-real-ip': '' }))).toBe('198.51.100.9');
  });

  it('takes the first X-Forwarded-For entry', () => {
    expect(clientIpFrom(new Headers({ 'x-forwarded-for': ' 203.0.113.7 , 10.0.0.1' }))).toBe('203.0.113.7');
    expect(clientIpFrom(new Headers())).toBeNull();
    expect(clientIpFrom(new Headers({ 'x-forwarded-for': ' ' }))).toBeNull();
  });
});
