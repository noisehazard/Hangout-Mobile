import type { BBox } from '@hangout/shared';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const browsePublic = vi.fn();
const browse = vi.fn();
const sessionState: { session: unknown; loading: boolean } = { session: null, loading: false };

vi.mock('@/lib/api', () => ({
  api: { browsePublic: (q: unknown) => browsePublic(q), browse: (q: unknown) => browse(q) },
}));
vi.mock('@/components/SessionProvider', () => ({ useSession: () => sessionState }));

import { RETRY_DELAYS_MS, useDiscover } from './useDiscover';

const A: BBox = { minLat: 46.9, minLng: 28.7, maxLat: 47.1, maxLng: 28.9 };
const B: BBox = { minLat: 46.95, minLng: 28.75, maxLat: 47.05, maxLng: 28.85 };
const C: BBox = { minLat: 47.0, minLng: 28.8, maxLat: 47.02, maxLng: 28.82 };

const card = (id: string) => ({
  id,
  title: id,
  vibe: null,
  photoUrl: null,
  latitude: 47,
  longitude: 28.8,
  startsAt: '2026-11-21T18:00:00.000Z',
  endsAt: '2026-11-21T20:00:00.000Z',
  goingCount: 1,
  business: null,
});

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

type Props = { bbox: BBox | null; followMap: boolean };
const setup = (initial: Props) =>
  renderHook((p: Props) => useDiscover({ bbox: p.bbox, window: 'any', vibe: null, followMap: p.followMap }), {
    initialProps: initial,
  });

const flush = async (ms = 400) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
};

beforeEach(() => {
  vi.useFakeTimers();
  sessionState.session = null;
  sessionState.loading = false;
  browsePublic.mockResolvedValue({ events: [card('p1')], truncated: false });
  browse.mockResolvedValue({ events: [], truncated: false });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('useDiscover', () => {
  it('uses the public route when signed out and never the signed-in one', async () => {
    const { result } = setup({ bbox: A, followMap: true });
    await flush();
    expect(browsePublic).toHaveBeenCalledTimes(1);
    expect(browsePublic).toHaveBeenCalledWith({ bbox: A, window: 'any', vibe: undefined });
    expect(browse).not.toHaveBeenCalled();
    expect(result.current.events.map((e) => e.id)).toEqual(['p1']);
    expect(result.current.loading).toBe(false);
  });

  it('uses the signed-in route with a real session', async () => {
    sessionState.session = { user: { id: 'u1', is_anonymous: false } };
    setup({ bbox: A, followMap: true });
    await flush();
    expect(browse).toHaveBeenCalledTimes(1);
    expect(browsePublic).not.toHaveBeenCalled();
  });

  it('makes one call after the debounce when the bbox changes twice quickly', async () => {
    const { rerender } = setup({ bbox: A, followMap: true });
    await flush();
    browsePublic.mockClear();

    rerender({ bbox: B, followMap: true });
    await flush(100);
    rerender({ bbox: C, followMap: true });
    await flush(399);
    expect(browsePublic).not.toHaveBeenCalled();
    await flush(1);
    expect(browsePublic).toHaveBeenCalledTimes(1);
    expect(browsePublic.mock.calls[0][0].bbox).toEqual(C);
  });

  it('does not let a slow older response replace newer results', async () => {
    const { result, rerender } = setup({ bbox: A, followMap: true });
    await flush();

    const slow = deferred<unknown>();
    browsePublic.mockReturnValueOnce(slow.promise);
    rerender({ bbox: B, followMap: true });
    await flush();

    browsePublic.mockResolvedValueOnce({ events: [card('new')], truncated: true });
    rerender({ bbox: C, followMap: true });
    await flush();
    expect(result.current.events.map((e) => e.id)).toEqual(['new']);

    await act(async () => {
      slow.resolve({ events: [card('old')], truncated: false });
    });
    expect(result.current.events.map((e) => e.id)).toEqual(['new']);
    expect(result.current.truncated).toBe(true);
  });

  it('does not refetch on map moves while follow-the-map is off', async () => {
    const { rerender } = setup({ bbox: A, followMap: false });
    await flush();
    expect(browsePublic).toHaveBeenCalledTimes(1); // the first area still loads
    rerender({ bbox: B, followMap: false });
    await flush(1000);
    expect(browsePublic).toHaveBeenCalledTimes(1);
  });

  it('loads the new area after a place change even while follow-the-map is off', async () => {
    const { rerender } = renderHook(
      (p: { bbox: BBox; place: number }) =>
        useDiscover({ bbox: p.bbox, window: 'any', vibe: null, followMap: false, placeKey: p.place }),
      { initialProps: { bbox: A, place: 0 } },
    );
    await flush();
    rerender({ bbox: B, place: 1 });
    await flush();
    expect(browsePublic).toHaveBeenCalledTimes(2);
    expect(browsePublic.mock.calls[1][0].bbox).toEqual(B);
    rerender({ bbox: C, place: 1 });
    await flush(1000);
    expect(browsePublic).toHaveBeenCalledTimes(2);
  });

  it('keeps retrying quietly while the API wakes up, without the visitor refreshing', async () => {
    browsePublic.mockRejectedValueOnce(new Error('Failed to fetch')).mockRejectedValueOnce({ status: 502 });
    const { result } = setup({ bbox: A, followMap: true });
    await flush();
    expect(result.current.error).toBe(false);
    expect(result.current.loading).toBe(true);
    await flush(RETRY_DELAYS_MS[0] + RETRY_DELAYS_MS[1]);
    expect(browsePublic).toHaveBeenCalledTimes(3);
    expect(result.current.error).toBe(false);
    expect(result.current.events.map((e) => e.id)).toEqual(['p1']);
  });

  it('shows a client error at once, without retrying', async () => {
    browsePublic.mockRejectedValueOnce({ status: 400 });
    const { result } = setup({ bbox: A, followMap: true });
    await flush();
    expect(result.current.error).toBe(true);
    expect(browsePublic).toHaveBeenCalledTimes(1);
  });

  it('reports an error once the retries run out, and retries on request', async () => {
    browsePublic.mockRejectedValue(new Error('down'));
    const { result } = setup({ bbox: A, followMap: true });
    await flush();
    await flush(RETRY_DELAYS_MS.reduce((a, b) => a + b, 0));
    expect(result.current.error).toBe(true);
    expect(browsePublic).toHaveBeenCalledTimes(RETRY_DELAYS_MS.length + 1);
    browsePublic.mockResolvedValue({ events: [card('p1')], truncated: false });
    await act(async () => result.current.retry());
    await flush(0);
    expect(result.current.error).toBe(false);
    expect(result.current.events.map((e) => e.id)).toEqual(['p1']);
  });
});
