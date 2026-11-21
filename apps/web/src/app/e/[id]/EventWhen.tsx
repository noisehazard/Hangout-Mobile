'use client';

import { useSyncExternalStore } from 'react';

import { absoluteWhen, whenLabel, whenRange } from '@/lib/event-time';

const noopSubscribe = () => () => {};

/**
 * False on the server and during hydration, true afterwards. Relative times ("Tonight 19:00") depend on the
 * visitor's clock and zone, so the server paints a fixed date and the browser swaps in the relative one.
 */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
}

export function EventWhen({ startsAt, endsAt, range = false }: { startsAt: string; endsAt: string; range?: boolean }) {
  const hydrated = useHydrated();
  if (!hydrated) return <>{absoluteWhen(startsAt)}</>;
  return <>{range ? whenRange(startsAt, endsAt) : whenLabel(startsAt, endsAt)}</>;
}
