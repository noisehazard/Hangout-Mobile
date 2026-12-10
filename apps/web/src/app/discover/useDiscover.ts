'use client';

import type { BBox, EventCard, PublicEventCard, TimeWindow, Vibe } from '@hangout/shared';
import { useCallback, useEffect, useState } from 'react';

import { useSession } from '@/components/SessionProvider';
import { api } from '@/lib/api';

export const MAP_DEBOUNCE_MS = 400;

/**
 * Waits before each automatic retry: about a minute in all, the time the API takes to wake up on
 * Render's free plan. Only network failures and server errors are retried; a 4xx is shown at once.
 */
export const RETRY_DELAYS_MS = [2_000, 4_000, 8_000, 15_000, 30_000];

const worthRetrying = (err: unknown) => {
  const status = (err as { status?: unknown } | null)?.status;
  return typeof status !== 'number' || status >= 500;
};

export type DiscoverEvent = PublicEventCard | EventCard;

type Options = {
  bbox: BBox | null;
  window: TimeWindow;
  vibe: Vibe | null;
  followMap: boolean;
  /** Change it (e.g. on picking a new place) to load the next area even while follow-the-map is off. */
  placeKey?: unknown;
};

type Result = { key: string | null; events: DiscoverEvent[]; truncated: boolean; error: boolean };

const bboxKey = (b: BBox | null) => (b ? `${b.minLat},${b.minLng},${b.maxLat},${b.maxLng}` : '');

/**
 * Hangouts for the Discover page. Signed out it uses the public route, signed in the full one. Map moves are
 * followed (debounced 400 ms) only while `followMap` is on; the first area always loads. A newer request makes
 * any older one stale, so a slow old response never replaces newer results.
 */
export function useDiscover({ bbox, window, vibe, followMap, placeKey }: Options) {
  const { session, loading: sessionLoading } = useSession();
  const signedIn = !!session && !session.user.is_anonymous;
  // Wait for the session check so a signed-in visitor doesn't fire a public request first.
  const sessionKnown = !!session || !sessionLoading;

  // The area the list actually shows; it trails the map's `bbox`.
  const [committed, setCommitted] = useState<BBox | null>(null);
  const [nonce, setNonce] = useState(0);
  const [result, setResult] = useState<Result>({ key: null, events: [], truncated: false, error: false });

  const [appliedPlace, setAppliedPlace] = useState(placeKey);

  const liveKey = bboxKey(bbox);
  const hasCommitted = committed !== null;
  const newPlace = placeKey !== appliedPlace;
  useEffect(() => {
    if (!bbox) return;
    if (hasCommitted && !followMap && !newPlace) return;
    const t = setTimeout(() => {
      setCommitted(bbox);
      setAppliedPlace(placeKey);
    }, hasCommitted ? MAP_DEBOUNCE_MS : 0);
    return () => clearTimeout(t);
    // `liveKey` stands in for `bbox` so a new object with the same bounds doesn't restart the debounce.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveKey, followMap, hasCommitted, newPlace, placeKey]);

  const requestKey =
    committed && sessionKnown ? JSON.stringify([signedIn, bboxKey(committed), window, vibe, nonce]) : null;

  useEffect(() => {
    if (!requestKey || !committed) return;
    const ctrl = new AbortController();
    const q = { bbox: committed, window, vibe: vibe ?? undefined };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const attempt = (n: number) => {
      const request: Promise<{ events: DiscoverEvent[]; truncated: boolean }> = signedIn
        ? api.browse(q)
        : api.browsePublic(q);
      request.then(
        (r) => {
          if (!ctrl.signal.aborted) setResult({ key: requestKey, events: r.events, truncated: r.truncated, error: false });
        },
        (err: unknown) => {
          if (ctrl.signal.aborted) return;
          // A sleeping API fails for a while as it wakes; keep loading quietly instead of showing an error.
          if (n < RETRY_DELAYS_MS.length && worthRetrying(err)) {
            timer = setTimeout(() => attempt(n + 1), RETRY_DELAYS_MS[n]);
            return;
          }
          setResult((s) => ({ ...s, key: requestKey, error: true }));
        },
      );
    };
    attempt(0);
    return () => {
      ctrl.abort();
      clearTimeout(timer);
    };
  }, [requestKey, committed, signedIn, window, vibe]);

  const current = requestKey !== null && result.key === requestKey;
  const retry = useCallback(() => setNonce((n) => n + 1), []);
  /** Shows the map's current area now (the "Search this area" button when follow-the-map is off). */
  const searchArea = useCallback(() => {
    if (bbox) setCommitted(bbox);
  }, [bbox]);

  return {
    events: result.events,
    truncated: result.truncated,
    loading: !current,
    error: current && result.error,
    retry,
    searchArea,
    /** True when the map shows a different area than the list. */
    stale: hasCommitted && liveKey !== bboxKey(committed),
  };
}
