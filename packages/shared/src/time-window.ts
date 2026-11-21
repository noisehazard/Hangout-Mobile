export type TimeWindow = 'any' | 'now' | 'today' | 'weekend';

/** Local-time range for a Discover time filter, as ISO strings (null = unbounded). */
export function timeWindowRange(
  w: TimeWindow,
  now: Date,
): { from: string | null; to: string | null } {
  const midnight = (daysAhead: number) =>
    new Date(now.getFullYear(), now.getMonth(), now.getDate() + daysAhead);

  switch (w) {
    case 'any':
      return { from: null, to: null };
    case 'now':
      return { from: now.toISOString(), to: now.toISOString() };
    case 'today':
      return { from: now.toISOString(), to: midnight(1).toISOString() };
    case 'weekend': {
      const day = now.getDay(); // 0 Sun ... 6 Sat
      if (day === 6) return { from: now.toISOString(), to: midnight(2).toISOString() };
      if (day === 0) return { from: now.toISOString(), to: midnight(1).toISOString() };
      return { from: midnight(6 - day).toISOString(), to: midnight(8 - day).toISOString() };
    }
  }
}
